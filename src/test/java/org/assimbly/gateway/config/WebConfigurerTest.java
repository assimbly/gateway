package org.assimbly.gateway.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.servlet.Servlet;
import jakarta.servlet.ServletContext;
import jakarta.servlet.ServletRegistration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.filter.CorsFilter;
import tech.jhipster.config.JHipsterConstants;
import tech.jhipster.config.JHipsterProperties;

/** On dev, the sidebar's Database link opens the H2 console, which WebConfigurer serves. */
class WebConfigurerTest {

    private static MockEnvironment devConfiguration(String profile) throws Exception {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles(profile);
        new YamlPropertySourceLoader()
            .load("application-dev.yml", new ClassPathResource("config/application-dev.yml"))
            .forEach(environment.getPropertySources()::addFirst);
        return environment;
    }

    @Test
    void devServesTheH2Console() throws Exception {
        ServletContext servletContext = mock(ServletContext.class);
        ServletRegistration.Dynamic console = mock(ServletRegistration.Dynamic.class);
        when(servletContext.addServlet(eq("H2Console"), any(Servlet.class))).thenReturn(console);

        new WebConfigurer(devConfiguration(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT), new JHipsterProperties()).onStartup(
            servletContext
        );

        verify(console).addMapping("/h2-console/*");
    }

    @Test
    void outsideDevThereIsNoH2Console() throws Exception {
        ServletContext servletContext = mock(ServletContext.class);

        new WebConfigurer(devConfiguration(JHipsterConstants.SPRING_PROFILE_PRODUCTION), new JHipsterProperties()).onStartup(
            servletContext
        );

        verify(servletContext, never()).addServlet(anyString(), any(Servlet.class));
    }

    @Test
    void mcpCorsAllowsMcpHeadersAndExposesSessionId() throws Exception {
        JHipsterProperties props = new JHipsterProperties();
        props.getCors().setAllowedOrigins(List.of("https://agent.example.com"));
        props.getCors().setAllowedMethods(List.of("GET", "POST"));
        props.getCors().setAllowedHeaders(List.of("Authorization", "Content-Type"));
        props.getCors().setExposedHeaders(List.of("Link"));

        CorsFilter corsFilter = new WebConfigurer(devConfiguration(JHipsterConstants.SPRING_PROFILE_PRODUCTION), props).corsFilter();

        MockHttpServletRequest preflight = new MockHttpServletRequest("OPTIONS", "/mcp/integration");
        preflight.addHeader(HttpHeaders.ORIGIN, "https://agent.example.com");
        preflight.addHeader(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "DELETE");
        preflight.addHeader(
            HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS,
            "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Last-Event-ID"
        );
        MockHttpServletResponse preflightResponse = new MockHttpServletResponse();
        corsFilter.doFilter(preflight, preflightResponse, new MockFilterChain());

        assertThat(preflightResponse.getStatus()).isEqualTo(200);
        assertThat(preflightResponse.getHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN)).isEqualTo("https://agent.example.com");
        assertThat(preflightResponse.getHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_METHODS)).contains("DELETE");
        assertThat(preflightResponse.getHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_HEADERS)).contains(
            "Mcp-Session-Id",
            "MCP-Protocol-Version",
            "Last-Event-ID"
        );

        MockHttpServletRequest actual = new MockHttpServletRequest("POST", "/mcp/integration");
        actual.addHeader(HttpHeaders.ORIGIN, "https://agent.example.com");
        MockHttpServletResponse actualResponse = new MockHttpServletResponse();
        corsFilter.doFilter(actual, actualResponse, new MockFilterChain());

        assertThat(actualResponse.getHeader(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS)).contains("Mcp-Session-Id");
    }

    @Test
    void devMcpCorsAllowsLocalhostInspectorOrigin() throws Exception {
        CorsFilter corsFilter = new WebConfigurer(
            devConfiguration(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT),
            new JHipsterProperties()
        ).corsFilter();

        MockHttpServletRequest actual = new MockHttpServletRequest("POST", "/mcp/broker");
        actual.addHeader(HttpHeaders.ORIGIN, "http://localhost:6274");
        MockHttpServletResponse response = new MockHttpServletResponse();
        corsFilter.doFilter(actual, response, new MockFilterChain());

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getHeader(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN)).isEqualTo("http://localhost:6274");
        assertThat(response.getHeader(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS)).contains("Mcp-Session-Id");
    }
}
