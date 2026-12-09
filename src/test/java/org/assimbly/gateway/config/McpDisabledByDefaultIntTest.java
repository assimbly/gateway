package org.assimbly.gateway.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import io.modelcontextprotocol.server.McpStatelessSyncServer;
import io.modelcontextprotocol.server.McpSyncServer;
import jakarta.servlet.Filter;
import java.util.List;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.security.jwt.TokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/**
 * Verifies that booting Gateway without MCP properties registers no MCP server or router beans.
 */
@SpringBootTest(classes = GatewayApp.class)
class McpDisabledByDefaultIntTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private TokenProvider tokenProvider;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        Filter securityFilterChain = context.getBean("springSecurityFilterChain", Filter.class);
        mockMvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
    }

    @Test
    void noMcpServerOrRouterBeansAreRegisteredByDefault() {
        assertThat(context.getBeansOfType(McpSyncServer.class)).isEmpty();
        assertThat(context.getBeansOfType(McpStatelessSyncServer.class)).isEmpty();
        assertThat(context.containsBean("integrationMcpRouterFunction")).isFalse();
        assertThat(context.containsBean("integrationMcpStatelessRouterFunction")).isFalse();
        assertThat(context.containsBean("brokerMcpRouterFunction")).isFalse();
        assertThat(context.containsBean("brokerMcpStatelessRouterFunction")).isFalse();
    }

    @Test
    void disabledMcpEndpointsStayAuthenticatedAndReturnNotFoundForAdmin() throws Exception {
        mockMvc
            .perform(post("/mcp/integration").contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/mcp/broker").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isUnauthorized());

        String adminToken = tokenProvider.createToken(
            new UsernamePasswordAuthenticationToken("operator", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))),
            false
        );

        mockMvc
            .perform(
                post("/mcp/integration")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{}")
            )
            .andExpect(status().isNotFound());
        mockMvc
            .perform(
                post("/mcp/broker")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{}")
            )
            .andExpect(status().isNotFound());
    }
}
