package org.assimbly.gateway.config;

import jakarta.servlet.ServletContext;
import jakarta.servlet.ServletException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.web.server.WebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.boot.web.servlet.ServletContextInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.util.CollectionUtils;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import tech.jhipster.config.JHipsterConstants;
import tech.jhipster.config.JHipsterProperties;
import tech.jhipster.config.h2.H2ConfigurationHelper;

/**
 * Configuration of web application with Servlet 3.0 APIs.
 */
@Configuration
public class WebConfigurer implements ServletContextInitializer, WebServerFactoryCustomizer<WebServerFactory> {

    private final Logger log = LoggerFactory.getLogger(WebConfigurer.class);

    private final Environment env;

    private final JHipsterProperties jHipsterProperties;

    public WebConfigurer(Environment env, JHipsterProperties jHipsterProperties) {
        this.env = env;
        this.jHipsterProperties = jHipsterProperties;
    }

    @Override
    public void onStartup(ServletContext servletContext) throws ServletException {
        if (env.getActiveProfiles().length != 0) {
            log.info("Web application configuration, using profiles: {}", (Object[]) env.getActiveProfiles());
        }

        if (
            env.acceptsProfiles(Profiles.of(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT)) &&
            Boolean.TRUE.equals(env.getProperty("spring.h2.console.enabled", Boolean.class, false))
        ) {
            initH2Console(servletContext);
        }
        log.info("Web application fully configured");
    }

    /**
     * Customize the Servlet engine: Mime types, the document root, the cache.
     */
    @Override
    public void customize(WebServerFactory server) {
        // When running in an IDE or with ./mvnw spring-boot:run, set location of the static web assets.
    }

    private static final List<String> MCP_CORS_METHODS = List.of("POST", "GET", "DELETE", "OPTIONS");
    private static final List<String> MCP_CORS_HEADERS = List.of(
        "Authorization",
        "Content-Type",
        "Accept",
        "Mcp-Session-Id",
        "MCP-Protocol-Version",
        "Last-Event-ID"
    );
    private static final List<String> MCP_EXPOSED_HEADERS = List.of("Mcp-Session-Id");
    private static final List<String> DEV_LOCALHOST_ORIGIN_PATTERNS = List.of(
        "http://localhost:*",
        "https://localhost:*",
        "http://127.0.0.1:*",
        "https://127.0.0.1:*",
        "http://[::1]:*",
        "https://[::1]:*"
    );

    @Bean
    public CorsFilter corsFilter() {
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        CorsConfiguration config = jHipsterProperties.getCors();
        boolean corsConfigured =
            !CollectionUtils.isEmpty(config.getAllowedOrigins()) || !CollectionUtils.isEmpty(config.getAllowedOriginPatterns());
        if (corsConfigured) {
            log.debug("Registering CORS filter");
            source.registerCorsConfiguration("/api/**", config);
            source.registerCorsConfiguration("/health/**", config);
            source.registerCorsConfiguration("/management/**", config);
            if (env.acceptsProfiles(Profiles.of(JHipsterConstants.SPRING_PROFILE_API_DOCS))) {
                source.registerCorsConfiguration("/v3/api-docs", config);
                source.registerCorsConfiguration("/swagger-ui/**", config);
            }
        }

        boolean development = env.acceptsProfiles(Profiles.of(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT));
        if (corsConfigured || development) {
            CorsConfiguration mcpConfig = buildMcpCorsConfiguration(config, development);
            for (String pattern : McpConfiguration.requestMatcherPatterns(env)) {
                source.registerCorsConfiguration(pattern, mcpConfig);
            }
        }
        return new CorsFilter(source);
    }

    private static CorsConfiguration buildMcpCorsConfiguration(CorsConfiguration base, boolean development) {
        CorsConfiguration mcp = new CorsConfiguration();
        if (!CollectionUtils.isEmpty(base.getAllowedOrigins())) {
            mcp.setAllowedOrigins(new ArrayList<>(base.getAllowedOrigins()));
        }
        Set<String> originPatterns = new LinkedHashSet<>();
        if (!CollectionUtils.isEmpty(base.getAllowedOriginPatterns())) {
            originPatterns.addAll(base.getAllowedOriginPatterns());
        }
        if (development) {
            originPatterns.addAll(DEV_LOCALHOST_ORIGIN_PATTERNS);
        }
        if (!originPatterns.isEmpty()) {
            mcp.setAllowedOriginPatterns(new ArrayList<>(originPatterns));
        }

        mcp.setAllowedMethods(mergeCorsValues(base.getAllowedMethods(), MCP_CORS_METHODS));
        mcp.setAllowedHeaders(mergeCorsValues(base.getAllowedHeaders(), MCP_CORS_HEADERS));
        mcp.setExposedHeaders(mergeCorsValues(base.getExposedHeaders(), MCP_EXPOSED_HEADERS));
        mcp.setAllowCredentials(base.getAllowCredentials());
        mcp.setMaxAge(base.getMaxAge());
        return mcp;
    }

    private static List<String> mergeCorsValues(List<String> existing, List<String> required) {
        if (existing != null && existing.contains(CorsConfiguration.ALL)) {
            return new ArrayList<>(existing);
        }
        Set<String> merged = new LinkedHashSet<>();
        if (existing != null) {
            merged.addAll(existing);
        }
        merged.addAll(required);
        return new ArrayList<>(merged);
    }

    /**
     * Initializes H2 console.
     */
    private void initH2Console(ServletContext servletContext) {
        log.debug("Initialize H2 console");
        H2ConfigurationHelper.initH2Console(servletContext);
    }
}
