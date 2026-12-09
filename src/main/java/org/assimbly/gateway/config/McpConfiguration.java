package org.assimbly.gateway.config;

import io.modelcontextprotocol.server.McpStatelessSyncServer;
import io.modelcontextprotocol.server.McpSyncServer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.boot.LazyInitializationExcludeFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

/**
 * Spring configuration supporting the embedded Assimbly runtime MCP servers ({@code /mcp/integration} and {@code /mcp/broker}).
 */
@Configuration
public class McpConfiguration {

    public static final String DEFAULT_MCP_PREFIX = "/mcp";
    public static final String INTEGRATION_ENDPOINT_PROPERTY = "assimbly.mcp.integration.endpoint";
    public static final String BROKER_ENDPOINT_PROPERTY = "assimbly.mcp.broker.endpoint";

    /**
     * Gateway enables {@code spring.main.lazy-initialization=true}. Spring MVC's {@code RouterFunctionMapping} triggers
     * the MCP {@code RouterFunction} and transport beans, but nothing injects {@link McpSyncServer} or
     * {@link McpStatelessSyncServer}, which register the MCP handlers onto those transports when constructed.
     * Exclude them from lazy initialization so enabled MCP endpoints are wired at startup.
     */
    @Bean
    public static LazyInitializationExcludeFilter mcpServerLazyInitExcludeFilter() {
        return LazyInitializationExcludeFilter.forBeanTypes(McpSyncServer.class, McpStatelessSyncServer.class);
    }

    /**
     * Returns the normalized path prefixes that belong to MCP endpoints: always {@code /mcp}, plus any custom
     * {@code assimbly.mcp.integration.endpoint} or {@code assimbly.mcp.broker.endpoint} configured outside {@code /mcp}.
     */
    public static Set<String> endpointPrefixes(Environment env) {
        Set<String> prefixes = new LinkedHashSet<>();
        prefixes.add(DEFAULT_MCP_PREFIX);
        if (env != null) {
            addEndpointPrefix(prefixes, env.getProperty(INTEGRATION_ENDPOINT_PROPERTY));
            addEndpointPrefix(prefixes, env.getProperty(BROKER_ENDPOINT_PROPERTY));
        }
        return Set.copyOf(prefixes);
    }

    /**
     * Returns Spring Security / CORS path patterns covering {@code /mcp/**} and any custom configured MCP endpoints.
     */
    public static String[] requestMatcherPatterns(Environment env) {
        List<String> patterns = new ArrayList<>();
        for (String prefix : endpointPrefixes(env)) {
            patterns.add(prefix);
            patterns.add(prefix + "/**");
        }
        return patterns.toArray(String[]::new);
    }

    /**
     * Returns {@code true} if {@code path} (without servlet context path) equals one of the MCP prefixes or is under it.
     */
    public static boolean matchesMcpPath(String path, Collection<String> prefixes) {
        if (path == null || path.isEmpty()) {
            return false;
        }
        for (String prefix : prefixes) {
            if (path.equals(prefix) || path.startsWith(prefix + "/")) {
                return true;
            }
        }
        return false;
    }

    private static void addEndpointPrefix(Set<String> prefixes, String configuredEndpoint) {
        if (configuredEndpoint == null || configuredEndpoint.isBlank()) {
            return;
        }
        String normalized = configuredEndpoint.trim();
        if (!normalized.startsWith("/")) {
            normalized = "/" + normalized;
        }
        while (normalized.length() > 1 && normalized.endsWith("/")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        if ("/".equals(normalized)) {
            return;
        }
        if (!normalized.equals(DEFAULT_MCP_PREFIX) && !normalized.startsWith(DEFAULT_MCP_PREFIX + "/")) {
            prefixes.add(normalized);
        }
    }
}
