package org.assimbly.gateway.config.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.assimbly.gateway.security.SecurityUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Enforces {@link OutboundEgressPolicy} on connection-testing and domain certificate-fetching endpoints
 * (covering both Gateway and mounted runtime controllers) before requests reach controller handlers.
 */
public class OutboundEgressFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(OutboundEgressFilter.class);

    private static final int MAX_JSON_BODY_BYTES = 64 * 1024;
    private static final String CONNECTION_PREFIX = "/api/validation/connection/";
    private static final String DOMAIN_CERT_PREFIX = "/api/certificates/domain/";

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    private final OutboundEgressPolicy egressPolicy;

    public OutboundEgressFilter(OutboundEgressPolicy egressPolicy) {
        this.egressPolicy = egressPolicy;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = pathWithoutContext(request);
        String method = request.getMethod();
        if (HttpMethod.GET.matches(method)) {
            return (
                !path.equals("/api/validation/jdbc") &&
                !path.equals("/api/validation/url") &&
                !path.equals("/api/validation/certificate") &&
                !path.startsWith(CONNECTION_PREFIX)
            );
        }
        if (HttpMethod.POST.matches(method)) {
            return !path.equals("/api/validation/ftp") && !path.equals("/api/validation/sql2") && !path.startsWith(DOMAIN_CERT_PREFIX);
        }
        if (HttpMethod.PUT.matches(method)) {
            return !path.startsWith(DOMAIN_CERT_PREFIX);
        }
        return true;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
        throws ServletException, IOException
    {
        String path = pathWithoutContext(request);
        String method = request.getMethod();
        String actor = SecurityUtils.getCurrentUserLogin().orElse("anonymous");

        try {
            HttpServletRequest requestToPass = request;
            OutboundEgressPolicy.ResolvedTarget target;

            if (HttpMethod.GET.matches(method) && path.equals("/api/validation/jdbc")) {
                target = validateJdbcQuery(request);
            } else if (HttpMethod.GET.matches(method) && path.equals("/api/validation/url")) {
                target = egressPolicy.validateUri(
                    request.getParameter("httpUrl"),
                    Set.of("http", "https"),
                    OutboundEgressPolicy.HTTP_PORTS
                );
            } else if (HttpMethod.GET.matches(method) && path.equals("/api/validation/certificate")) {
                target = egressPolicy.validateUri(request.getParameter("httpsUrl"), Set.of("https"), OutboundEgressPolicy.HTTPS_PORTS);
            } else if (HttpMethod.GET.matches(method) && path.startsWith(CONNECTION_PREFIX)) {
                target = validateConnectionPath(path);
            } else if (HttpMethod.POST.matches(method) && path.equals("/api/validation/ftp")) {
                CachedBodyHttpServletRequest wrapped = new CachedBodyHttpServletRequest(request, MAX_JSON_BODY_BYTES);
                target = validateFtpBody(wrapped.getCachedBody());
                requestToPass = wrapped;
            } else if (HttpMethod.POST.matches(method) && path.equals("/api/validation/sql2")) {
                CachedBodyHttpServletRequest wrapped = new CachedBodyHttpServletRequest(request, MAX_JSON_BODY_BYTES);
                target = validateSql2Body(wrapped.getCachedBody());
                requestToPass = wrapped;
            } else if ((HttpMethod.POST.matches(method) || HttpMethod.PUT.matches(method)) && path.startsWith(DOMAIN_CERT_PREFIX)) {
                String encodedDomain = path.substring(DOMAIN_CERT_PREFIX.length());
                String domain = URLDecoder.decode(encodedDomain, StandardCharsets.UTF_8);
                target = egressPolicy.validateDomainSpec(domain, OutboundEgressPolicy.HTTPS_PORTS);
            } else {
                filterChain.doFilter(request, response);
                return;
            }

            log.info("Outbound check allowed: actor={} path={} target={}:{}", actor, path, target.host(), target.port());
            filterChain.doFilter(requestToPass, response);
        } catch (IllegalArgumentException e) {
            log.warn("Blocked outbound check: actor={} path={} reason={}", actor, path, e.getMessage());
            writeBadRequest(response, e.getMessage());
        }
    }

    private OutboundEgressPolicy.ResolvedTarget validateJdbcQuery(HttpServletRequest request) {
        String host = request.getParameter("host");
        int port = parseRequiredPort(request.getParameter("port"));
        OutboundEgressPolicy.ResolvedTarget target = egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.JDBC_PORTS);
        OutboundEgressPolicy.validateJdbcDatabase(request.getParameter("database"));
        OutboundEgressPolicy.validateJdbcInstance(request.getParameter("instance"));
        OutboundEgressPolicy.validateTlsProtocols(request.getParameter("enabledTLSProtocols"));
        return target;
    }

    private OutboundEgressPolicy.ResolvedTarget validateConnectionPath(String path) {
        String remainder = path.substring(CONNECTION_PREFIX.length());
        String[] segments = remainder.split("/");
        if (segments.length < 2) {
            throw new IllegalArgumentException("Connection test path must include host and port");
        }
        String host = URLDecoder.decode(segments[0], StandardCharsets.UTF_8);
        int port = parseRequiredPort(URLDecoder.decode(segments[1], StandardCharsets.UTF_8));
        return egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.CONNECTION_TEST_PORTS);
    }

    private OutboundEgressPolicy.ResolvedTarget validateFtpBody(byte[] body) {
        JsonNode root = parseJsonObject(body);
        String host = textField(root, "host");
        String protocol = textField(root, "protocol");
        boolean implicit = root.path("implicit").asBoolean(false);
        int port = intField(root, "port", defaultFtpPort(protocol, implicit));
        return egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.FTP_PORTS);
    }

    private OutboundEgressPolicy.ResolvedTarget validateSql2Body(byte[] body) {
        JsonNode root = parseJsonObject(body);
        String host = textField(root, "host");
        String dbType = textField(root, "dbtype");
        int port = intField(root, "port", defaultJdbcPort(dbType));
        OutboundEgressPolicy.ResolvedTarget target = egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.JDBC_PORTS);

        String dbName = textField(root, "dbname");
        if (dbName != null && !dbName.isBlank()) {
            OutboundEgressPolicy.validateJdbcDatabase(dbName);
        }

        String kdcHost = textField(root, "kdcHost");
        if (kdcHost != null && !kdcHost.isBlank()) {
            egressPolicy.validateHostPort(kdcHost, 88, OutboundEgressPolicy.KERBEROS_PORTS);
        }
        return target;
    }

    private static JsonNode parseJsonObject(byte[] body) {
        if (body.length == 0) {
            throw new IllegalArgumentException("Request body is required");
        }
        try {
            JsonNode node = OBJECT_MAPPER.readTree(body);
            if (node == null || !node.isObject()) {
                throw new IllegalArgumentException("Request body must be a JSON object");
            }
            return node;
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException("Request body is not valid JSON", e);
        }
    }

    private static String textField(JsonNode root, String name) {
        JsonNode node = root.get(name);
        return node == null || node.isNull() ? null : node.asString();
    }

    private static int intField(JsonNode root, String name, int defaultValue) {
        JsonNode node = root.get(name);
        if (node == null || node.isNull()) {
            return defaultValue;
        }
        if (node.isInt() || node.isLong()) {
            int val = node.asInt();
            return val > 0 ? val : defaultValue;
        }
        String text = node.asString();
        if (text == null || text.isBlank()) {
            return defaultValue;
        }
        return parseRequiredPort(text);
    }

    private static int parseRequiredPort(String rawPort) {
        if (rawPort == null || rawPort.isBlank()) {
            throw new IllegalArgumentException("Target port is missing");
        }
        try {
            return Integer.parseInt(rawPort.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Target port is invalid", e);
        }
    }

    private static int defaultFtpPort(String protocol, boolean implicit) {
        if (protocol != null) {
            String normalized = protocol.trim().toLowerCase(Locale.ROOT);
            if (normalized.equals("sftp")) {
                return 22;
            }
            if (normalized.equals("ftps") && implicit) {
                return 990;
            }
        }
        return 21;
    }

    private static int defaultJdbcPort(String dbType) {
        if (dbType == null || dbType.isBlank()) {
            return -1;
        }
        return switch (dbType.trim().toLowerCase(Locale.ROOT)) {
            case "mysql", "mysql8", "mariadb" -> 3306;
            case "postgres", "postgresql" -> 5432;
            case "sqlserver", "mssql" -> 1433;
            case "oracle" -> 1521;
            case "db2" -> 50000;
            case "informix" -> 9088;
            default -> -1;
        };
    }

    private static void writeBadRequest(HttpServletResponse response, String detail) throws IOException {
        response.setStatus(HttpStatus.BAD_REQUEST.value());
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        Map<String, Object> problem = Map.of("title", "Bad Request", "status", HttpStatus.BAD_REQUEST.value(), "detail", detail);
        response.getWriter().write(OBJECT_MAPPER.writeValueAsString(problem));
    }

    private static String pathWithoutContext(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath == null || contextPath.isEmpty() || !uri.startsWith(contextPath)) {
            return uri;
        }
        return uri.substring(contextPath.length());
    }

    private static final class CachedBodyHttpServletRequest extends HttpServletRequestWrapper {

        private final byte[] cachedBody;

        CachedBodyHttpServletRequest(HttpServletRequest request, int maxBytes) throws IOException {
            super(request);
            this.cachedBody = readBounded(request.getInputStream(), maxBytes);
        }

        byte[] getCachedBody() {
            return cachedBody;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream bais = new ByteArrayInputStream(cachedBody);
            return new ServletInputStream() {
                @Override
                public int read() {
                    return bais.read();
                }

                @Override
                public boolean isFinished() {
                    return bais.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener readListener) {
                    // Synchronous buffered stream
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }

        private static byte[] readBounded(InputStream input, int maxBytes) throws IOException {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int total = 0;
            int read;
            while ((read = input.read(buffer)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalArgumentException("Request body exceeds maximum allowed size");
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }
}
