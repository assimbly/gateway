package org.assimbly.gateway.web.rest.integration;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.Filter;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** A user who isn't an administrator can operate the Flows an administrator made. */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class FlowOperationIntTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private TokenProvider tokenProvider;

    @Autowired
    private Import dilImport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        Filter securityFilterChain = context.getBean("springSecurityFilterChain", Filter.class);
        mockMvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
    }

    @Test
    void aUserLoadsStartsAndStopsASavedFlow() throws Exception {
        Long id = savedFlow();

        mockMvc.perform(asUser(post("/api/flows/{id}/configure", id))).andExpect(status().isOk());
        mockMvc.perform(asUser(get("/api/integration/flow/{id}/start", id))).andExpect(status().isOk());
        try {
            assertStarted(id, true);
        } finally {
            mockMvc.perform(asUser(get("/api/integration/flow/{id}/stop", id))).andExpect(status().isOk());
        }
        assertStarted(id, false);
    }

    @Test
    void aFlowThatIsNotSavedCanNotBeLoaded() throws Exception {
        mockMvc.perform(asUser(post("/api/flows/999999/configure"))).andExpect(status().isNotFound());
    }

    private void assertStarted(Long id, boolean started) throws Exception {
        mockMvc
            .perform(asUser(get("/api/integration/flow/{id}/isstarted", id)))
            .andExpect(status().isOk())
            .andExpect(content().string(containsString(Boolean.toString(started))));
    }

    private Long savedFlow() throws Exception {
        Integration integration = new Integration();
        integration.setName("operation");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);

        try (InputStream in = getClass().getResourceAsStream("/dil/content-router.xml")) {
            String dil = new String(in.readAllBytes(), StandardCharsets.UTF_8).trim();
            dilImport.convertConfigurationToDB(integration.getId(), MediaType.APPLICATION_XML_VALUE, dil);
        }
        return flowRepository.findByName("ContentRouterFlow").orElseThrow().getId();
    }

    private MockHttpServletRequestBuilder asUser(MockHttpServletRequestBuilder request) {
        String token = tokenProvider.createToken(
            new UsernamePasswordAuthenticationToken("operator", null, List.of(new SimpleGrantedAuthority("ROLE_USER"))),
            false
        );
        return request.header(HttpHeaders.AUTHORIZATION, "Bearer " + token).accept(MediaType.APPLICATION_JSON, MediaType.TEXT_PLAIN);
    }
}
