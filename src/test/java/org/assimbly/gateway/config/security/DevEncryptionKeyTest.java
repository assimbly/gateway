package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;

/** On dev the Gateway encrypts with the key the runtime decrypts with: ASSIMBLY_ENCRYPTION_SECRET when it is set. */
class DevEncryptionKeyTest {

    private static final String DEV_KEY = "Pl34s3_Ch4ng3!_Th1s_1s_N0t_V3ry_S3c4r3!";

    @Test
    void withoutTheVariableTheDevKeyIsUsed() throws IOException {
        MockEnvironment env = devEnvironment();

        assertThat(env.getProperty(GeneratedSecrets.ENCRYPTION_SECRET)).isEqualTo(DEV_KEY);
    }

    @Test
    void theVariableWinsOverTheDevKey() throws IOException {
        MockEnvironment env = devEnvironment().withProperty(GeneratedSecrets.RUNTIME_ENCRYPTION_SECRET, "server-secret");

        assertThat(env.getProperty(GeneratedSecrets.ENCRYPTION_SECRET)).isEqualTo("server-secret");
    }

    /** Only application-dev.yml, so a variable set where the tests run can't leak in. */
    private static MockEnvironment devEnvironment() throws IOException {
        MockEnvironment env = new MockEnvironment();
        new YamlPropertySourceLoader()
            .load("application-dev.yml", new ClassPathResource("config/application-dev.yml"))
            .forEach(source -> env.getPropertySources().addLast(source));
        return env;
    }
}
