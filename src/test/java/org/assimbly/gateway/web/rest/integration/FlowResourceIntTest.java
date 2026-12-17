package org.assimbly.gateway.web.rest.integration;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** A Flow's editor type, its role (its type) and where a Camel route Flow may be, over HTTP. */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class FlowResourceIntTest {

    @Autowired
    private WebApplicationContext webApplicationContext;

    @Autowired
    private IntegrationRepository integrationRepository;

    private MockMvc mockMvc;

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext).build();
    }

    @ParameterizedTest
    @CsvSource({ "source", "action", "sink" })
    void aFlowIsSavedWithItsRoleAndEditorType(String role) throws Exception {
        mockMvc
            .perform(
                post("/api/flows")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(flow("\"" + role + "\""))
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.type").value(role))
            .andExpect(jsonPath("$.editorType").value("visual"));
    }

    @Test
    void aFlowWithoutARoleIsSaved() throws Exception {
        mockMvc
            .perform(post("/api/flows").contentType(MediaType.APPLICATION_JSON).content(flow("null")))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.type").doesNotExist())
            .andExpect(jsonPath("$.editorType").value("visual"));
    }

    @Test
    void anOldFlowTypeIsNotARole() throws Exception {
        mockMvc
            .perform(post("/api/flows").contentType(MediaType.APPLICATION_JSON).content(flow("\"flow\"")))
            .andExpect(status().isBadRequest());
    }

    @Test
    void aCamelRouteFlowOutsideTheDefaultIntegrationIsRefusedWithTheReason() throws Exception {
        Integration standalone = integrationRepository.findFirstByOrderByIdAsc().orElseGet(() -> integration("Standalone Flows"));
        Integration orders = integration("Orders");
        String routeFlow = """
        { "name": "Camel orders", "editorType": "route", "integrationId": %d, "autoStart": false, "logLevel": "OFF", "version": 1 }
        """.formatted(orders.getId());

        mockMvc
            .perform(post("/api/flows").contentType(MediaType.APPLICATION_JSON).content(routeFlow))
            .andExpect(status().isBadRequest())
            .andExpect(
                jsonPath("$.detail").value(
                    "A Camel route Flow is a Standalone Flow: it can only be in the Default Integration, \"" + standalone.getName() + "\"."
                )
            );
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private static String flow(String type) {
        return """
        { "name": "Orders in", "editorType": "visual", "type": %s, "autoStart": false, "logLevel": "OFF", "version": 1 }
        """.formatted(type);
    }
}
