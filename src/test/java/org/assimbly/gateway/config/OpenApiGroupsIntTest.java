package org.assimbly.gateway.config;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.Filter;
import java.util.List;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.OpenApiGroupsConfiguration.ApiGroup;
import org.assimbly.gateway.security.jwt.TokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tech.jhipster.config.JHipsterConstants;

/**
 * Every group of the Swagger UI dropdown can be generated. A second swagger-models jar on the classpath
 * (like the {@code -jakarta} 2.2.x one next to springdoc's 3.x) makes this fail with a NoSuchMethodError.
 */
@SpringBootTest(classes = GatewayApp.class)
@ActiveProfiles(JHipsterConstants.SPRING_PROFILE_API_DOCS)
class OpenApiGroupsIntTest {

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
    void everyGroupHasItsEndpoints() throws Exception {
        String token = tokenProvider.createToken(
            // not admin: the default accounts must first choose a new password (PasswordChangeGate)
            new UsernamePasswordAuthenticationToken("operator", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))),
            false
        );
        for (ApiGroup group : ApiGroup.values()) {
            mockMvc
                .perform(get("/v3/api-docs/" + group.id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.paths").isNotEmpty());
        }
        mockMvc
            .perform(get("/v3/api-docs").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.paths").isNotEmpty());
    }

    @Test
    void apiDocsRequireAdminAuthority() throws Exception {
        String userToken = tokenProvider.createToken(
            new UsernamePasswordAuthenticationToken("operator", null, List.of(new SimpleGrantedAuthority("ROLE_USER"))),
            false
        );
        mockMvc.perform(get("/v3/api-docs")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/v3/api-docs").header(HttpHeaders.AUTHORIZATION, "Bearer " + userToken)).andExpect(status().isForbidden());
    }
}
