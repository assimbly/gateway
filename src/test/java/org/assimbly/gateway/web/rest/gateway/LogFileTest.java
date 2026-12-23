package org.assimbly.gateway.web.rest.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.assimbly.gateway.web.rest.util.LogUtil;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/** The log of a Gateway is the file its configuration names, so that Gateways on one computer don't show each other's. */
class LogFileTest {

    private static final String STARTED =
        "2026-10-18T21:43:51.052+02:00  INFO 1 --- [gateway] [main] o.a.i.impl.manager.FlowManager : Started flow successfully | flowid=%d\n";

    @TempDir
    Path folder;

    @Test
    void bothEndpointsReadTheConfiguredLogFile() throws Exception {
        MockEnvironment environment = new MockEnvironment().withProperty("logging.file.name", ownLog().toString());
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(
            new IntegrationResource(null, null, environment),
            new LogsResource(environment)
        ).build();
        String log = Files.readString(ownLog());

        for (String endpoint : new String[] { "/api/logs/1/log/2", "/management/logs/1/log/2" }) {
            mockMvc.perform(get(endpoint).accept(MediaType.TEXT_PLAIN)).andExpect(status().isOk()).andExpect(content().string(log));
        }
        mockMvc
            .perform(get("/api/logs/1/log/10").param("flowId", "7").accept(MediaType.TEXT_PLAIN))
            .andExpect(status().isOk())
            .andExpect(content().string(STARTED.formatted(7).strip()));
    }

    @Test
    void aFolderForTheLogWorksToo() {
        MockEnvironment environment = new MockEnvironment().withProperty("logging.file.path", folder.toString());

        assertThat(LogUtil.logFile(environment)).isEqualTo(folder.resolve("spring.log").toFile());
    }

    @Test
    void withoutConfigurationItIsTheFileSpringBootWritesTo() {
        assertThat(LogUtil.logFile(new MockEnvironment()).toPath()).isEqualTo(Path.of(System.getProperty("java.io.tmpdir"), "spring.log"));
    }

    // The test configuration hides the one of the application, so this reads the file itself
    @Test
    void aGatewayLogsInItsOwnHomeFolder() throws IOException {
        StandardEnvironment environment = new StandardEnvironment();
        new YamlPropertySourceLoader()
            .load("application", new FileSystemResource("src/main/resources/config/application.yml"))
            .forEach(environment.getPropertySources()::addLast);

        assertThat(LogUtil.logFile(environment).toPath()).isEqualTo(
            Path.of(System.getProperty("user.home"), ".assimbly", "logs", "gateway.log")
        );
    }

    private Path ownLog() throws IOException {
        return Files.writeString(folder.resolve("own.log"), STARTED.formatted(7) + STARTED.formatted(8));
    }
}
