package org.assimbly.gateway.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URISyntaxException;
import java.nio.file.Files;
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

    private static final String MAIN_CONFIG_DIR = mainConfigDir().toUri().toString();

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

    // Found from the compiled test classes rather than the working directory, which differs between Gradle and an IDE
    private static Path mainConfigDir() {
        try {
            Path dir = Path.of(SpringDocConfigTest.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            for (; dir != null; dir = dir.getParent()) {
                Path config = dir.resolve("src/main/resources/config");
                if (Files.isRegularFile(config.resolve("application.yml"))) {
                    return config;
                }
            }
        } catch (URISyntaxException e) {
            throw new IllegalStateException("The location of the test classes is not a valid URI", e);
        }
        throw new IllegalStateException("No src/main/resources/config above the test classes");
    }
}
