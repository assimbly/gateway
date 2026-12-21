package org.assimbly.gateway.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.config.ConfigDataEnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import tech.jhipster.config.JHipsterConstants;

/**
 * Verifies SpringDoc/Swagger configuration across production, headless, dev, and opt-in api-docs profiles
 * using the real main {@code application*.yml} files.
 */
class SpringDocConfigTest {

    private static final String MAIN_CONFIG_DIR =
        "file:" + Path.of("src/main/resources/config").toAbsolutePath().toString().replace('\\', '/') + "/";

    @Test
    void prodProfileDisablesSpringDocByDefault() {
        ConfigurableEnvironment env = loadMainConfig("prod");

        assertThat(env.getActiveProfiles()).doesNotContain(JHipsterConstants.SPRING_PROFILE_API_DOCS);
        assertThat(env.getProperty("springdoc.api-docs.enabled", Boolean.class)).isFalse();
        assertThat(env.getProperty("springdoc.swagger-ui.enabled", Boolean.class)).isFalse();
        assertThat(env.getProperty("springdoc.show-actuator", Boolean.class)).isFalse();
        assertThat(env.getProperty("management.endpoints.web.base-path")).isEqualTo("/management");
    }

    @Test
    void headlessProfileDisablesSpringDocByDefault() {
        ConfigurableEnvironment env = loadMainConfig("headless", "no-liquibase");

        assertThat(env.getActiveProfiles()).doesNotContain(JHipsterConstants.SPRING_PROFILE_API_DOCS);
        assertThat(env.getProperty("springdoc.api-docs.enabled", Boolean.class)).isFalse();
        assertThat(env.getProperty("springdoc.swagger-ui.enabled", Boolean.class)).isFalse();
        assertThat(env.getProperty("springdoc.show-actuator", Boolean.class)).isFalse();
    }

    @Test
    void prodWithApiDocsProfileOptInEnablesSpringDoc() {
        ConfigurableEnvironment env = loadMainConfig("prod", JHipsterConstants.SPRING_PROFILE_API_DOCS);

        assertThat(env.getActiveProfiles()).contains(JHipsterConstants.SPRING_PROFILE_API_DOCS);
        assertThat(env.getProperty("springdoc.api-docs.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.swagger-ui.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.show-actuator", Boolean.class)).isTrue();
    }

    @Test
    void headlessWithApiDocsProfileOptInEnablesSpringDoc() {
        ConfigurableEnvironment env = loadMainConfig("headless", "no-liquibase", JHipsterConstants.SPRING_PROFILE_API_DOCS);

        assertThat(env.getActiveProfiles()).contains(JHipsterConstants.SPRING_PROFILE_API_DOCS);
        assertThat(env.getProperty("springdoc.api-docs.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.swagger-ui.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.show-actuator", Boolean.class)).isTrue();
    }

    @Test
    void devProfileActivatesApiDocsAndEnablesSpringDoc() {
        ConfigurableEnvironment env = loadMainConfig("dev");

        assertThat(env.getActiveProfiles()).contains("dev", JHipsterConstants.SPRING_PROFILE_API_DOCS);
        assertThat(env.getProperty("springdoc.api-docs.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.swagger-ui.enabled", Boolean.class, true)).isTrue();
        assertThat(env.getProperty("springdoc.show-actuator", Boolean.class)).isTrue();
    }

    private static ConfigurableEnvironment loadMainConfig(String... activeProfiles) {
        StandardEnvironment env = new StandardEnvironment();
        env.setActiveProfiles(activeProfiles);
        // Point ConfigData directly at src/main/resources/config so src/test/resources/config does not shadow it.
        env.getPropertySources().addFirst(new MapPropertySource("test-config-location", Map.of("spring.config.location", MAIN_CONFIG_DIR)));
        ConfigDataEnvironmentPostProcessor.applyTo(env);
        return env;
    }
}
