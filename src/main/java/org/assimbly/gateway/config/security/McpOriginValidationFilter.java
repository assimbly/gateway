package org.assimbly.gateway.config.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.Set;
import org.assimbly.gateway.config.McpConfiguration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Validates the {@code Origin} header on MCP endpoints to protect against DNS rebinding attacks, as required by
 * the MCP Streamable HTTP specification.
 * <p>
 * Requests without an {@code Origin} header (standard non-browser MCP clients) are permitted. When an {@code Origin}
 * header is present, it is allowed only if it matches the request's own origin, matches Gateway's configured
 * {@code jhipster.cors} allowed origins/patterns, or (in the {@code dev} profile) targets loopback ({@code localhost},
 * {@code 127.0.0.1}, or {@code [::1]}) for local tools such as MCP Inspector.
 */
public class McpOriginValidationFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(McpOriginValidationFilter.class);

    private final Set<String> mcpPrefixes;
    private final CorsConfiguration corsConfiguration;
    private final boolean allowLocalhostOrigins;

    public McpOriginValidationFilter(Environment env, CorsConfiguration corsConfiguration, boolean allowLocalhostOrigins) {
        this(McpConfiguration.endpointPrefixes(env), corsConfiguration, allowLocalhostOrigins);
    }

    public McpOriginValidationFilter(Set<String> mcpPrefixes, CorsConfiguration corsConfiguration, boolean allowLocalhostOrigins) {
        this.mcpPrefixes = Set.copyOf(mcpPrefixes);
        this.corsConfiguration = corsConfiguration;
        this.allowLocalhostOrigins = allowLocalhostOrigins;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !McpConfiguration.matchesMcpPath(pathWithoutContext(request), mcpPrefixes);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
        throws ServletException, IOException
    {
        String origin = request.getHeader(HttpHeaders.ORIGIN);
        if (origin == null || origin.isBlank()) {
            filterChain.doFilter(request, response);
            return;
        }

        if (isAllowedOrigin(origin.trim(), request)) {
            filterChain.doFilter(request, response);
            return;
        }

        log.warn("Rejected MCP request to {} with untrusted Origin header: {}", request.getRequestURI(), origin);
        response.setStatus(HttpStatus.FORBIDDEN.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.getWriter().write("{\"error\":\"Forbidden\",\"message\":\"Untrusted Origin header\"}");
    }

    private boolean isAllowedOrigin(String origin, HttpServletRequest request) {
        URI originUri;
        try {
            originUri = new URI(origin);
        } catch (URISyntaxException e) {
            return false;
        }

        String scheme = originUri.getScheme();
        String host = originUri.getHost();
        if (scheme == null || host == null || host.isBlank()) {
            return false;
        }
        if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
            return false;
        }

        if (isSameOrigin(scheme, host, originUri.getPort(), request)) {
            return true;
        }

        if (corsConfiguration != null && corsConfiguration.checkOrigin(origin) != null) {
            return true;
        }

        return allowLocalhostOrigins && isLoopbackHost(host);
    }

    private static boolean isSameOrigin(String originScheme, String originHost, int originPort, HttpServletRequest request) {
        String requestScheme = request.getScheme();
        String requestHost = request.getServerName();
        if (requestScheme == null || requestHost == null) {
            return false;
        }
        return (
            originScheme.equalsIgnoreCase(requestScheme) &&
            originHost.equalsIgnoreCase(requestHost) &&
            effectivePort(originScheme, originPort) == effectivePort(requestScheme, request.getServerPort())
        );
    }

    private static int effectivePort(String scheme, int port) {
        if (port > 0) {
            return port;
        }
        return "https".equalsIgnoreCase(scheme) ? 443 : 80;
    }

    private static boolean isLoopbackHost(String host) {
        return "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "[::1]".equals(host) || "::1".equals(host);
    }

    private static String pathWithoutContext(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath == null || contextPath.isEmpty() || !uri.startsWith(contextPath)) {
            return uri;
        }
        return uri.substring(contextPath.length());
    }
}
