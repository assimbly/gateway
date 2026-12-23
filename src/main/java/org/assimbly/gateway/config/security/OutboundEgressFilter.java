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
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.assimbly.gateway.security.SecurityUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UriUtils;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Enforces {@link OutboundEgressPolicy} on connection-testing, domain certificate-fetching and mail-sending endpoints
 * (covering both Gateway and mounted runtime controllers) before requests reach controller handlers.
 */
public class OutboundEgressFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(OutboundEgressFilter.class);

    private static final int MAX_JSON_BODY_BYTES = 64 * 1024;
    // The body of the request holds the whole mail
    private static final int MAX_MAIL_BODY_BYTES = 10 * 1024 * 1024;
    private static final String EMAIL_PATH = "/api/email/send";
    // Where the Google library requests a token when the service account has no address for it
    private static final String DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
    private static final Pattern MAIL_CONTENT_TYPE = Pattern.compile("[A-Za-z0-9/.+;=_ \"-]*");
    // These end a RAW() value in a Camel URI, or are evaluated in it: )& ${ $simple{ $init{ {{
    private static final Pattern CAMEL_URI_SYNTAX = Pattern.compile("\\)&|\\$(simple|init)?\\{|\\{\\{");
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
        if (isRead(method)) {
            return (
                !path.equals("/api/validation/jdbc") &&
                !path.equals("/api/validation/url") &&
                !path.equals("/api/validation/certificate") &&
                !path.startsWith(CONNECTION_PREFIX)
            );
        }
        if (HttpMethod.POST.matches(method)) {
            return (
                !path.equals("/api/validation/ftp") &&
                !path.equals("/api/validation/sql2") &&
                !path.equals(EMAIL_PATH) &&
                !path.startsWith(DOMAIN_CERT_PREFIX)
            );
        }
        if (HttpMethod.PUT.matches(method)) {
            return !path.startsWith(DOMAIN_CERT_PREFIX);
        }
        return true;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
        throws ServletException, IOException {
        String path = pathWithoutContext(request);
        String method = request.getMethod();
        String actor = SecurityUtils.getCurrentUserLogin().orElse("anonymous");

        try {
            HttpServletRequest requestToPass = request;
            OutboundEgressPolicy.ResolvedTarget target;

            if (isRead(method) && path.equals("/api/validation/jdbc")) {
                target = validateJdbcQuery(request);
            } else if (isRead(method) && path.equals("/api/validation/url")) {
                target = egressPolicy.validateUri(
                    singleParameter(request, "httpUrl"),
                    Set.of("http", "https"),
                    OutboundEgressPolicy.HTTP_PORTS
                );
            } else if (isRead(method) && path.equals("/api/validation/certificate")) {
                target = egressPolicy.validateUri(singleParameter(request, "httpsUrl"), Set.of("https"), OutboundEgressPolicy.HTTPS_PORTS);
            } else if (isRead(method) && path.startsWith(CONNECTION_PREFIX)) {
                target = validateConnectionPath(path);
            } else if (HttpMethod.POST.matches(method) && path.equals("/api/validation/ftp")) {
                CachedBodyHttpServletRequest wrapped = new CachedBodyHttpServletRequest(request, MAX_JSON_BODY_BYTES);
                target = validateFtpBody(wrapped.getCachedBody());
                requestToPass = wrapped;
            } else if (HttpMethod.POST.matches(method) && path.equals("/api/validation/sql2")) {
                CachedBodyHttpServletRequest wrapped = new CachedBodyHttpServletRequest(request, MAX_JSON_BODY_BYTES);
                target = validateSql2Body(wrapped.getCachedBody());
                requestToPass = wrapped;
            } else if (HttpMethod.POST.matches(method) && path.equals(EMAIL_PATH)) {
                CachedBodyHttpServletRequest wrapped = new CachedBodyHttpServletRequest(request, MAX_MAIL_BODY_BYTES);
                target = validateEmailBody(wrapped.getCachedBody());
                requestToPass = wrapped;
            } else if ((HttpMethod.POST.matches(method) || HttpMethod.PUT.matches(method)) && path.startsWith(DOMAIN_CERT_PREFIX)) {
                String domain = path.substring(DOMAIN_CERT_PREFIX.length());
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
        String host = singleParameter(request, "host");
        int port = parseRequiredPort(singleParameter(request, "port"));
        OutboundEgressPolicy.ResolvedTarget target = egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.JDBC_PORTS);
        OutboundEgressPolicy.validateJdbcDatabase(singleParameter(request, "database"));
        OutboundEgressPolicy.validateJdbcInstance(singleParameter(request, "instance"));
        OutboundEgressPolicy.validateTlsProtocols(singleParameter(request, "enabledTLSProtocols"));
        return target;
    }

    /** Spring MVC joins repeated values with a comma, so the handler would get another value than the one checked here. */
    private static String singleParameter(HttpServletRequest request, String name) {
        String[] values = request.getParameterValues(name);
        if (values != null && values.length > 1) {
            throw new IllegalArgumentException("Parameter " + name + " must be given only once");
        }
        return request.getParameter(name);
    }

    private OutboundEgressPolicy.ResolvedTarget validateConnectionPath(String path) {
        String remainder = path.substring(CONNECTION_PREFIX.length());
        String[] segments = remainder.split("/");
        if (segments.length < 2) {
            throw new IllegalArgumentException("Connection test path must include host and port");
        }
        return egressPolicy.validateHostPort(segments[0], parseRequiredPort(segments[1]), OutboundEgressPolicy.CONNECTION_TEST_PORTS);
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

        OutboundEgressPolicy.validateJdbcDatabase(textField(root, "dbname"));

        String kdcHost = textField(root, "kdcHost");
        if (kdcHost != null && !kdcHost.isBlank()) {
            egressPolicy.validateHostPort(kdcHost, 88, OutboundEgressPolicy.KERBEROS_PORTS);
        }
        return target;
    }

    private OutboundEgressPolicy.ResolvedTarget validateEmailBody(byte[] body) {
        JsonNode root = parseJsonObject(body);
        String protocol = textField(root, "protocol");
        // Exact, because the protocol becomes the name of the Camel component
        if (!"smtp".equals(protocol) && !"smtps".equals(protocol)) {
            throw new IllegalArgumentException("Mail protocol must be smtp or smtps");
        }
        String rawPort = textField(root, "port");
        int port = rawPort == null ? 0 : parseRequiredPort(rawPort);
        if (port == 0) {
            port = "smtps".equals(protocol) ? 465 : 25; // what Camel uses without a port
        }
        OutboundEgressPolicy.ResolvedTarget target = egressPolicy.validateHostPort(
            textField(root, "host"),
            port,
            OutboundEgressPolicy.MAIL_PORTS
        );

        validateMailOptions(root);

        // Without basic authentication, the Gateway first requests an access token
        if (!"basic".equalsIgnoreCase(textField(root, "typeAuth"))) {
            String tokenUri = textField(root.path("serviceAccount"), "token_uri");
            egressPolicy.validateTokenUri(tokenUri == null || tokenUri.isBlank() ? DEFAULT_TOKEN_URI : tokenUri);
        }
        return target;
    }

    /** These fields become options in the URI of the mail endpoint; none of them may add another option, such as a proxy. */
    private static void validateMailOptions(JsonNode root) {
        String contentType = textField(root, "contentType");
        if (contentType != null && !MAIL_CONTENT_TYPE.matcher(contentType).matches()) {
            throw new IllegalArgumentException("Mail field contentType contains disallowed characters");
        }
        for (String field : List.of("username", "password", "from", "to", "subject")) {
            String value = textField(root, field);
            if (value != null && CAMEL_URI_SYNTAX.matcher(value).find()) {
                throw new IllegalArgumentException("Mail field " + field + " contains disallowed characters");
            }
        }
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

    /** Spring MVC answers HEAD with the GET handler, so both open the connection. */
    private static boolean isRead(String method) {
        return HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method);
    }

    /** Decoded, because Spring Security and Spring MVC match the decoded path too. */
    private static String pathWithoutContext(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && uri.startsWith(contextPath)) {
            uri = uri.substring(contextPath.length());
        }
        return UriUtils.decode(uri, StandardCharsets.UTF_8);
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
