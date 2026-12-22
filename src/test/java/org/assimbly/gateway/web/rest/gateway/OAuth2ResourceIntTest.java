package org.assimbly.gateway.web.rest.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.Filter;
import java.util.List;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.security.SecurityUtils;
import org.assimbly.gateway.security.jwt.TokenProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Integration tests for tenant binding on /api/oauth2token/info and JWT tenant claims. */
@SpringBootTest(classes = GatewayApp.class)
class OAuth2ResourceIntTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private TokenProvider tokenProvider;

    @Autowired
    private JwtDecoder jwtDecoder;

    @Autowired
    private ApplicationProperties applicationProperties;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        Filter securityFilterChain = context.getBean("springSecurityFilterChain", Filter.class);
        mockMvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
        applicationProperties.getGateway().setTenant(null);
    }

    @AfterEach
    void tearDown() {
        applicationProperties.getGateway().setTenant(null);
    }

    @Test
    void unauthenticatedRequestIsRejected() throws Exception {
        mockMvc
            .perform(get("/api/oauth2token/info").param("id", "step1").param("tenant", "acme").param("code", "abc"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void unboundSessionAndGatewayIsForbidden() throws Exception {
        String token = tokenProvider.createToken(userAuth("operator"), false);

        mockMvc
            .perform(
                get("/api/oauth2token/info")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .param("id", "step1")
                    .param("tenant", "acme")
                    .param("code", "abc")
            )
            .andExpect(status().isForbidden());
    }

    @Test
    void mismatchedTenantParameterIsForbidden() throws Exception {
        String token = tokenProvider.createToken(userAuth("operator"), false, "acme");

        mockMvc
            .perform(
                get("/api/oauth2token/info")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .param("id", "step1")
                    .param("tenant", "other")
                    .param("code", "abc")
            )
            .andExpect(status().isForbidden());
    }

    @Test
    void configuredGatewayTenantIsEmbeddedInIssuedJwtAndRejectsOtherTenants() throws Exception {
        applicationProperties.getGateway().setTenant("Acme");

        String token = tokenProvider.createToken(userAuth("operator"), false);
        Jwt decoded = jwtDecoder.decode(token);
        assertThat(decoded.getClaimAsString(SecurityUtils.TENANT_KEY)).isEqualTo("acme");

        mockMvc
            .perform(
                get("/api/oauth2token/info")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                    .param("id", "step1")
                    .param("tenant", "other")
                    .param("code", "abc")
            )
            .andExpect(status().isForbidden());

        String otherTenantToken = tokenProvider.createToken(userAuth("operator"), false, "other");
        mockMvc
            .perform(
                get("/api/oauth2token/info")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + otherTenantToken)
                    .param("id", "step1")
                    .param("tenant", "acme")
                    .param("code", "abc")
            )
            .andExpect(status().isForbidden());
    }

    private static UsernamePasswordAuthenticationToken userAuth(String login) {
        return new UsernamePasswordAuthenticationToken(login, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
    }
}
