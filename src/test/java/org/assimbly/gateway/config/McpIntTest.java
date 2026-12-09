package org.assimbly.gateway.config;

import static org.assertj.core.api.Assertions.assertThat;

import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpSchema;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.assimbly.broker.BrokerManager;
import org.assimbly.brokerrest.ManagedBrokerRuntime;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.security.PasswordChangeFilter;
import org.assimbly.gateway.config.security.PasswordChangeGate;
import org.assimbly.gateway.security.jwt.TokenProvider;
import org.assimbly.integration.Integration;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/**
 * End-to-end verification of embedded {@code /mcp/integration} and {@code /mcp/broker} servers:
 * security enforcement, Origin validation, isolated MCP tool surfaces, and shared singleton state with Gateway REST.
 */
@SpringBootTest(
    classes = GatewayApp.class,
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = { "assimbly.mcp.integration.enabled=true", "assimbly.mcp.broker.enabled=true" }
)
class McpIntTest {

    private static final String INITIALIZE_JSON =
        "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{" +
        "\"protocolVersion\":\"2025-03-26\",\"capabilities\":{}," +
        "\"clientInfo\":{\"name\":\"gateway-test\",\"version\":\"1.0.0\"}}}";

    @LocalServerPort
    private int port;

    @Autowired
    private ApplicationContext context;

    @Autowired
    private TokenProvider tokenProvider;

    @Autowired
    private PasswordChangeGate passwordChangeGate;

    @Autowired
    private Integration integration;

    @Autowired
    private IntegrationRuntime integrationRuntime;

    @Autowired
    private BrokerManager brokerManager;

    @Autowired
    private ManagedBrokerRuntime managedBrokerRuntime;

    private final HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    @AfterEach
    void tearDown() throws Exception {
        passwordChangeGate.clear("mcp-locked-admin");
        if (!integration.isStarted()) {
            integration.start();
        }
    }

    @Test
    void unauthenticatedRequestsAreRejectedWithUnauthorized() throws Exception {
        for (String endpoint : List.of("/mcp/integration", "/mcp/broker")) {
            HttpResponse<String> response = postMcp(endpoint, null, null);
            assertThat(response.statusCode()).as("endpoint=%s", endpoint).isEqualTo(401);
        }
    }

    @Test
    void nonAdminTokenIsRejectedWithForbidden() throws Exception {
        String userToken = token("mcp-user", "ROLE_USER");
        for (String endpoint : List.of("/mcp/integration", "/mcp/broker")) {
            HttpResponse<String> response = postMcp(endpoint, userToken, null);
            assertThat(response.statusCode()).as("endpoint=%s", endpoint).isEqualTo(403);
        }
    }

    @Test
    void defaultPasswordAdminIsBlockedByPasswordChangeFilter() throws Exception {
        passwordChangeGate.require("mcp-locked-admin");
        String adminToken = token("mcp-locked-admin", "ROLE_ADMIN");

        HttpResponse<String> response = postMcp("/mcp/integration", adminToken, null);
        assertThat(response.statusCode()).isEqualTo(403);
        assertThat(response.body()).contains(PasswordChangeFilter.PROBLEM_TYPE);
    }

    @Test
    void untrustedOriginIsRejectedWithForbidden() throws Exception {
        String adminToken = token("mcp-admin", "ROLE_ADMIN");
        for (String endpoint : List.of("/mcp/integration", "/mcp/broker")) {
            HttpResponse<String> response = postMcp(endpoint, adminToken, "https://evil.example");
            assertThat(response.statusCode()).as("endpoint=%s", endpoint).isEqualTo(403);
        }
    }

    @Test
    void mcpClientsExposeIsolatedIntegrationAndBrokerToolSurfaces() {
        String adminToken = token("mcp-admin", "ROLE_ADMIN");

        try (McpSyncClient integrationClient = newMcpClient("/mcp/integration", adminToken)) {
            McpSchema.InitializeResult init = integrationClient.initialize();
            assertThat(init.serverInfo().name()).isEqualTo("assimbly-integration-mcp");

            List<String> toolNames = integrationClient.listTools().tools().stream().map(McpSchema.Tool::name).toList();
            assertThat(toolNames).contains("list_flows", "is_integration_started", "get_integration_info");
            assertThat(toolNames).doesNotContain("list_queues", "get_broker_status");
        }

        try (McpSyncClient brokerClient = newMcpClient("/mcp/broker", adminToken)) {
            McpSchema.InitializeResult init = brokerClient.initialize();
            assertThat(init.serverInfo().name()).isEqualTo("assimbly-broker-mcp");

            List<String> toolNames = brokerClient.listTools().tools().stream().map(McpSchema.Tool::name).toList();
            assertThat(toolNames).contains("list_queues", "get_broker_status");
            assertThat(toolNames).doesNotContain("list_flows", "is_integration_started");

            McpSchema.CallToolResult statusResult = brokerClient.callTool(new McpSchema.CallToolRequest("get_broker_status", Map.of()));
            assertThat(statusResult.isError()).isNotEqualTo(Boolean.TRUE);
            assertThat(firstText(statusResult)).isNotBlank();
        }
    }

    @Test
    void restAndMcpShareLiveIntegrationAndBrokerSingletons() throws Exception {
        assertThat(integrationRuntime.getIntegration()).isSameAs(integration);
        assertThat(context.getBeansOfType(Integration.class)).hasSize(1);
        assertThat(context.getBeansOfType(BrokerManager.class)).hasSize(1);
        assertThat(managedBrokerRuntime).isNotNull();

        String adminToken = token("mcp-admin", "ROLE_ADMIN");
        try (McpSyncClient integrationClient = newMcpClient("/mcp/integration", adminToken)) {
            integrationClient.initialize();

            // Initially started in both REST and MCP
            assertThat(getRest("/api/integration/isstarted", adminToken).body()).contains("true");
            assertThat(firstText(integrationClient.callTool(new McpSchema.CallToolRequest("is_integration_started", Map.of())))).contains(
                "true"
            );

            // Stop via REST -> immediately visible via MCP
            HttpResponse<String> stopResponse = getRest("/api/integration/stop", adminToken);
            assertThat(stopResponse.statusCode()).isEqualTo(200);
            assertThat(firstText(integrationClient.callTool(new McpSchema.CallToolRequest("is_integration_started", Map.of())))).contains(
                "false"
            );

            // Start via MCP -> immediately visible via REST
            McpSchema.CallToolResult startResult = integrationClient.callTool(new McpSchema.CallToolRequest("start_integration", Map.of()));
            assertThat(startResult.isError()).isNotEqualTo(Boolean.TRUE);
            assertThat(getRest("/api/integration/isstarted", adminToken).body()).contains("true");
        }
    }

    private McpSyncClient newMcpClient(String endpoint, String bearerToken) {
        HttpClientStreamableHttpTransport transport = HttpClientStreamableHttpTransport.builder(baseUrl())
            .endpoint(endpoint)
            .httpRequestCustomizer((builder, method, uri, body, ctx) -> builder.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken))
            .build();
        return McpClient.sync(transport).requestTimeout(Duration.ofSeconds(15)).build();
    }

    private HttpResponse<String> postMcp(String endpoint, String bearerToken, String origin) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl() + endpoint))
            .timeout(Duration.ofSeconds(10))
            .header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
            .header(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE + ", " + MediaType.TEXT_EVENT_STREAM_VALUE)
            .POST(HttpRequest.BodyPublishers.ofString(INITIALIZE_JSON));
        if (bearerToken != null) {
            builder.header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken);
        }
        if (origin != null) {
            builder.header(HttpHeaders.ORIGIN, origin);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> getRest(String path, String bearerToken) throws Exception {
        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create(baseUrl() + path))
            .timeout(Duration.ofSeconds(10))
            .header(HttpHeaders.ACCEPT, MediaType.TEXT_PLAIN_VALUE)
            .header(HttpHeaders.AUTHORIZATION, "Bearer " + bearerToken)
            .GET()
            .build();
        return httpClient.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private String baseUrl() {
        return "http://localhost:" + port;
    }

    private String token(String login, String... authorities) {
        List<SimpleGrantedAuthority> granted = java.util.Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList();
        return tokenProvider.createToken(new UsernamePasswordAuthenticationToken(login, null, granted), false);
    }

    private static String firstText(McpSchema.CallToolResult result) {
        return result
            .content()
            .stream()
            .filter(McpSchema.TextContent.class::isInstance)
            .map(McpSchema.TextContent.class::cast)
            .map(McpSchema.TextContent::text)
            .findFirst()
            .orElse("");
    }
}
