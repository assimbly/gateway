package org.assimbly.gateway.config;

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
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;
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
}
