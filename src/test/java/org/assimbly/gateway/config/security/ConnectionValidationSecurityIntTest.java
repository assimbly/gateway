package org.assimbly.gateway.config.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.Filter;
import java.util.Arrays;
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

/** Integration tests for ROLE_ADMIN access and egress-policy enforcement on connection-testing endpoints. */
@SpringBootTest(classes = GatewayApp.class)
class ConnectionValidationSecurityIntTest {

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
    void connectionTestEndpointsRequireAuthenticationAndAdminRole() throws Exception {
        String userToken = bearer(token("operator", "ROLE_USER"));

        // GET endpoints
        mockMvc.perform(get("/api/validation/url").param("httpUrl", "https://example.com")).andExpect(status().isUnauthorized());
        mockMvc
            .perform(get("/api/validation/url").param("httpUrl", "https://example.com").header(HttpHeaders.AUTHORIZATION, userToken))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/validation/certificate").param("httpsUrl", "https://example.com")).andExpect(status().isUnauthorized());
        mockMvc
            .perform(
                get("/api/validation/certificate").param("httpsUrl", "https://example.com").header(HttpHeaders.AUTHORIZATION, userToken)
            )
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/validation/connection/example.com/443/1000")).andExpect(status().isUnauthorized());
        mockMvc
            .perform(get("/api/validation/connection/example.com/443/1000").header(HttpHeaders.AUTHORIZATION, userToken))
            .andExpect(status().isForbidden());

        mockMvc
            .perform(
                get("/api/validation/jdbc")
                    .param("type", "mysql")
                    .param("user", "u")
                    .param("host", "example.com")
                    .param("instance", "")
                    .param("pwd", "p")
                    .param("port", "3306")
                    .param("useSSL", "false")
                    .param("enabledTLSProtocols", "")
                    .param("database", "db")
            )
            .andExpect(status().isUnauthorized());
        mockMvc
            .perform(
                get("/api/validation/jdbc")
                    .header(HttpHeaders.AUTHORIZATION, userToken)
                    .param("type", "mysql")
                    .param("user", "u")
                    .param("host", "example.com")
                    .param("instance", "")
                    .param("pwd", "p")
                    .param("port", "3306")
                    .param("useSSL", "false")
                    .param("enabledTLSProtocols", "")
                    .param("database", "db")
            )
            .andExpect(status().isForbidden());

        // POST / PUT endpoints
        mockMvc
            .perform(
                post("/api/validation/ftp")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"host\":\"example.com\",\"port\":21,\"protocol\":\"ftp\"}")
            )
            .andExpect(status().isUnauthorized());
        mockMvc
            .perform(
                post("/api/validation/ftp")
                    .header(HttpHeaders.AUTHORIZATION, userToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"host\":\"example.com\",\"port\":21,\"protocol\":\"ftp\"}")
            )
            .andExpect(status().isForbidden());

        mockMvc
            .perform(
                post("/api/validation/sql2")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"dbtype\":\"postgres\",\"host\":\"example.com\",\"port\":\"5432\",\"dbname\":\"app\"}")
            )
            .andExpect(status().isUnauthorized());
        mockMvc
            .perform(
                post("/api/validation/sql2")
                    .header(HttpHeaders.AUTHORIZATION, userToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"dbtype\":\"postgres\",\"host\":\"example.com\",\"port\":\"5432\",\"dbname\":\"app\"}")
            )
            .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/certificates/domain/example.com")).andExpect(status().isUnauthorized());
        mockMvc
            .perform(post("/api/certificates/domain/example.com").header(HttpHeaders.AUTHORIZATION, userToken))
            .andExpect(status().isForbidden());
        mockMvc
            .perform(put("/api/certificates/domain/example.com").header(HttpHeaders.AUTHORIZATION, userToken))
            .andExpect(status().isForbidden());
    }

    @Test
    void adminRequestsToDisallowedDestinationsAreBlockedByEgressPolicy() throws Exception {
        String adminToken = bearer(token("operator", "ROLE_USER", "ROLE_ADMIN"));

        mockMvc
            .perform(
                get("/api/validation/url")
                    .param("httpUrl", "http://169.254.169.254/latest/meta-data/")
                    .header(HttpHeaders.AUTHORIZATION, adminToken)
            )
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(
                get("/api/validation/certificate").param("httpsUrl", "https://127.0.0.1:443").header(HttpHeaders.AUTHORIZATION, adminToken)
            )
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(get("/api/validation/connection/127.0.0.1/443/1000").header(HttpHeaders.AUTHORIZATION, adminToken))
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(
                get("/api/validation/jdbc")
                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                    .param("type", "mysql")
                    .param("user", "u")
                    .param("host", "127.0.0.1")
                    .param("instance", "")
                    .param("pwd", "p")
                    .param("port", "3306")
                    .param("useSSL", "false")
                    .param("enabledTLSProtocols", "")
                    .param("database", "db")
            )
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(
                post("/api/validation/ftp")
                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"host\":\"10.0.0.1\",\"port\":21,\"protocol\":\"ftp\"}")
            )
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(
                post("/api/validation/sql2")
                    .header(HttpHeaders.AUTHORIZATION, adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"dbtype\":\"postgres\",\"host\":\"192.168.1.5\",\"port\":\"5432\",\"dbname\":\"app\"}")
            )
            .andExpect(status().isBadRequest());

        mockMvc
            .perform(post("/api/certificates/domain/169.254.169.254").header(HttpHeaders.AUTHORIZATION, adminToken))
            .andExpect(status().isBadRequest());
    }

    private String token(String login, String... authorities) {
        return tokenProvider.createToken(
            new UsernamePasswordAuthenticationToken(login, null, Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList()),
            false
        );
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }
}
