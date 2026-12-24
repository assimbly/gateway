package org.assimbly.gateway.config;

import static org.springframework.security.config.Customizer.withDefaults;

import java.util.List;
import java.util.Set;
import org.assimbly.gateway.config.security.McpOriginValidationFilter;
import org.assimbly.gateway.config.security.OutboundEgressFilter;
import org.assimbly.gateway.config.security.OutboundEgressPolicy;
import org.assimbly.gateway.config.security.PasswordChangeFilter;
import org.assimbly.gateway.config.security.PasswordChangeGate;
import org.assimbly.gateway.security.AuthoritiesConstants;
import org.assimbly.gateway.web.filter.SpaWebFilter;
import org.springframework.boot.LazyInitializationExcludeFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.annotation.web.configurers.AuthorizeHttpRequestsConfigurer;
import org.springframework.security.config.annotation.web.configurers.HeadersConfigurer;
import org.springframework.security.config.annotation.web.configurers.HeadersConfigurer.FrameOptionsConfig;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.BearerTokenAuthenticationEntryPoint;
import org.springframework.security.oauth2.server.resource.web.access.BearerTokenAccessDeniedHandler;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.context.AbstractSecurityWebApplicationInitializer;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;
import tech.jhipster.config.JHipsterConstants;
import tech.jhipster.config.JHipsterProperties;

@Configuration
@EnableMethodSecurity(securedEnabled = true)
public class SecurityConfiguration {

    private static final String[] STATIC_RESOURCES = {
        "/css/**",
        "/js/**",
        "/images/**",
        "/webjars/**",
        "/favicon.ico",
        "/static/**",
        "/public/**",
        "/resources/**",
        "/*.js",
        "/*.txt",
        "/*.json",
        "/*.map",
        "/*.css",
        "/*.ico",
        "/*.png",
        "/*.svg",
        "/*.webapp",
        "/index.html",
        "/app/**",
        "/content/**",
        "/media/**",
    };

    // Only whether the Gateway is up and what it is
    private static final String[] PUBLIC_ACTUATOR_ENDPOINTS = {
        "/health/**",
        "/management/health",
        "/management/health/**",
        "/management/info",
    };

    private static final String[] OPEN_MODE_ENDPOINTS = {
        "/v3/api-docs/**",
        "/swagger-ui/**",
        "/management/prometheus",
        "/management/jhiopenapigroups",
        "/management/jolokia",
        "/management/jolokia/**",
        "/management/hawtio",
        "/management/metrics",
    };

    private static final String[] ADMIN_API = {
        // User administration
        "/api/admin/**",
        // Trying a script, stylesheet or mapper runs it in the Gateway
        "/api/validation/script",
        "/api/validation/xslt",
        "/api/mapper/preview",
        // Loading a Flow or route from the request; every user can load a saved Flow with /api/flows/{id}/configure
        "/api/integration/flow/*/configure",
        "/api/integration/flow/*/install",
        "/api/integration/flow/*/test",
        "/api/integration/route/*/install",
        // Sending a message to any address, or into a Flow or API
        "/api/integration/send/**",
        "/api/integration/sendrequest",
        "/api/flows/*/test-runs",
        "/api/apis/*/operations/*/try",
        // Testing a connection or fetching a domain's certificates connects to the given host
        "/api/validation/jdbc",
        "/api/validation/url",
        "/api/validation/certificate",
        "/api/validation/ftp",
        "/api/validation/sql2",
        "/api/validation/connection/**",
        "/api/certificates/domain/**",
        // Sending a mail connects to the given mail server (headless)
        "/api/email/**",
        // So do listing the models of an LLM provider and the actions of a WSDL
        "/api/integration/llm/models",
        "/api/integration/llm/validate",
        "/api/integration/list/soap/action",
        // Every Flow depends on the Brokers and the Integration, so starting and stopping those isn't for every user
        "/api/brokers/*/start",
        "/api/brokers/*/stop",
        "/api/brokers/*/restart",
        "/api/integration/start",
        "/api/integration/stop",
        "/api/integration/collector/**",
        "/api/integration/collectors/**",
    };

    // An administrator makes Flows and what belongs to them; every user can read, export, start and stop them
    private static final String[] FLOW_API = {
        // Not everything below it: a user loads a saved Flow, and adds and clears its Alerts
        "/api/flows",
        "/api/flows/*",
        "/api/step/**",
        "/api/steps/**",
        "/api/link/**",
        "/api/routes/**",
        "/api/messages/**",
        "/api/header/**",
        "/api/connections/**",
        "/api/connection-keys/**",
        "/api/environment-variables/**",
        "/api/integrations/**",
        "/api/mappers/**",
        "/api/apis/**",
        "/api/import/**",
        // Importing a configuration; the exports are POSTs below it
        "/api/environment/*",
        "/api/environment/*/flow/*",
    };

    // An administrator manages the Brokers with their Queues, Topics and messages, and the certificates; every user can read them
    private static final String[] BROKER_AND_CERTIFICATE_API = {
        "/api/brokers/**",
        "/api/queues/**",
        "/api/topics/**",
        "/api/certificates/**",
        "/api/certificate-resources/**",
        "/api/integration/basedirectory",
    };

    private static final List<HttpMethod> WRITE_METHODS = List.of(HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE);

    private static final String API = "/api/**";
    private static final String MANAGEMENT = "/management/**";

    private final JHipsterProperties jHipsterProperties;
    private final ApplicationProperties.Security security;
    private final JwtAuthenticationConverter jwtAuthenticationConverter;
    private final PasswordChangeGate passwordChangeGate;
    private final OutboundEgressPolicy outboundEgressPolicy;
    private final Set<String> mcpPrefixes;
    private final String[] mcpPatterns;

    private final boolean development;
    // Outside dev, the Gateway is locked down unless its configuration opens something up. Headless too: its API
    // answers whoever logged in at /api/authenticate.
    private final boolean secured;
    private final boolean apiDocsEnabled;

    public SecurityConfiguration(
        Environment env,
        JHipsterProperties jHipsterProperties,
        ApplicationProperties applicationProperties,
        JwtAuthenticationConverter jwtAuthenticationConverter,
        PasswordChangeGate passwordChangeGate,
        OutboundEgressPolicy outboundEgressPolicy
    ) {
        this.jHipsterProperties = jHipsterProperties;
        this.security = applicationProperties.getSecurity();
        this.jwtAuthenticationConverter = jwtAuthenticationConverter;
        this.passwordChangeGate = passwordChangeGate;
        this.outboundEgressPolicy = outboundEgressPolicy;
        this.mcpPrefixes = McpConfiguration.endpointPrefixes(env);
        this.mcpPatterns = McpConfiguration.requestMatcherPatterns(env);
        this.development = env.acceptsProfiles(Profiles.of(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT));
        this.secured = !development;
        this.apiDocsEnabled = env.acceptsProfiles(Profiles.of(JHipsterConstants.SPRING_PROFILE_API_DOCS));
    }

    /**
     * Creates the security filter at startup, not on the first request. With lazy initialization a request that arrives
     * while startup still runs otherwise creates it, and the two threads can deadlock (#934).
     */
    @Bean
    static LazyInitializationExcludeFilter eagerSecurityFilter() {
        return (beanName, beanDefinition, beanType) -> AbstractSecurityWebApplicationInitializer.DEFAULT_FILTER_NAME.equals(beanName);
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    // CSRF protection is off on purpose: the Gateway is stateless and only accepts a token in the Authorization
    // header, which a browser never sends by itself. There is no cookie or session for a forged request to ride on,
    // and a CSRF token would lock out headless clients.
    @SuppressWarnings("java:S4502")
    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) {
        http.cors(withDefaults())
            .csrf(AbstractHttpConfigurer::disable)
            .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .headers(this::securityHeaders)
            .authorizeHttpRequests(this::authorizeRequests)
            .oauth2ResourceServer(oauth2 -> oauth2.jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthenticationConverter)))
            .exceptionHandling(exceptions ->
                exceptions
                    .authenticationEntryPoint(new BearerTokenAuthenticationEntryPoint())
                    .accessDeniedHandler(new BearerTokenAccessDeniedHandler())
            )
            .addFilterBefore(
                new McpOriginValidationFilter(mcpPrefixes, jHipsterProperties.getCors(), development),
                BearerTokenAuthenticationFilter.class
            )
            .addFilterAfter(new OutboundEgressFilter(outboundEgressPolicy), AuthorizationFilter.class)
            .addFilterAfter(new SpaWebFilter(mcpPrefixes), BasicAuthenticationFilter.class);

        if (secured) {
            // A user with a default password can only choose a new one
            http.addFilterAfter(new PasswordChangeFilter(passwordChangeGate, mcpPrefixes), BearerTokenAuthenticationFilter.class);
        }

        return http.build();
    }

    private void securityHeaders(HeadersConfigurer<HttpSecurity> headers) {
        headers
            .contentSecurityPolicy(csp -> csp.policyDirectives(jHipsterProperties.getSecurity().getContentSecurityPolicy()))
            .frameOptions(FrameOptionsConfig::sameOrigin)
            .referrerPolicy(referrer -> referrer.policy(ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
            .permissionsPolicyHeader(withDefaults());
    }

    // The first matching rule wins, so the order of these rules matters
    private void authorizeRequests(AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry authz) {
        authz
            .requestMatchers(STATIC_RESOURCES)
            .permitAll()
            .requestMatchers(HttpMethod.POST, "/api/authenticate")
            .permitAll()
            .requestMatchers(HttpMethod.GET, "/api/account/first-sign-in")
            .permitAll()
            .requestMatchers("/api/account/reset-password/init", "/api/account/reset-password/finish")
            .permitAll()
            .requestMatchers(PUBLIC_ACTUATOR_ENDPOINTS)
            .permitAll();

        if (!secured || security.isRegistration()) {
            authz.requestMatchers("/api/register", "/api/activate").permitAll();
        }

        if (secured) {
            securedAccess(authz);
        } else {
            openAccess(authz);
        }

        authz.anyRequest().authenticated();
    }

    private void securedAccess(AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry authz) {
        if (security.isPublicPrometheus()) {
            authz.requestMatchers("/management/prometheus").permitAll();
        }
        // Administrators only, so before the rule for the rest of the API
        authz.requestMatchers(ADMIN_API).hasAuthority(AuthoritiesConstants.ADMIN);
        // Counting messages only reads them; it is a POST to pass the names of the Queues
        authz.requestMatchers(HttpMethod.POST, "/api/brokers/*/messages/count").authenticated();
        for (HttpMethod method : WRITE_METHODS) {
            authz.requestMatchers(method, FLOW_API).hasAuthority(AuthoritiesConstants.ADMIN);
            authz.requestMatchers(method, BROKER_AND_CERTIFICATE_API).hasAuthority(AuthoritiesConstants.ADMIN);
        }
        authz.requestMatchers(API).authenticated();
        if (apiDocsEnabled) {
            // Swagger UI itself is static, and the API Explorer frames it; the API description is for administrators
            authz.requestMatchers("/swagger-ui/**").permitAll().requestMatchers("/v3/api-docs/**").hasAuthority(AuthoritiesConstants.ADMIN);
        }
        authz
            // Configuration, environment, threads, JMX (Jolokia): administrators only
            .requestMatchers(MANAGEMENT)
            .hasAuthority(AuthoritiesConstants.ADMIN)
            // MCP endpoints control live integrations and message brokers: administrators only
            .requestMatchers(mcpPatterns)
            .hasAuthority(AuthoritiesConstants.ADMIN);
    }

    // On dev the API is open, so Swagger UI and curl work without logging in
    private void openAccess(AuthorizeHttpRequestsConfigurer<HttpSecurity>.AuthorizationManagerRequestMatcherRegistry authz) {
        if (development) {
            authz
                .requestMatchers("/h2-console/**")
                .permitAll()
                // The UI still logs in: it asks the account to know who is logged in
                .requestMatchers("/api/account", "/api/account/**")
                .authenticated();
        }
        authz
            .requestMatchers(API)
            .permitAll()
            .requestMatchers(mcpPatterns)
            .permitAll()
            .requestMatchers(OPEN_MODE_ENDPOINTS)
            .permitAll()
            .requestMatchers(MANAGEMENT)
            .authenticated();
    }
}
