package org.assimbly.gateway.web.rest.gateway;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** The Systems endpoints over HTTP: the bodies they bind and return, and how they refuse. */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ExternalSystemResourceIntTest {

    @Autowired
    private WebApplicationContext webApplicationContext;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private ObjectMapper objectMapper;

    private MockMvc mockMvc;

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext).build();
    }

    @Test
    void aSystemIsCreatedPlacedAndReadBackFromTheCanvas() throws Exception {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        long systemId = createSap();

        String canvas = """
        { "flows": [], "systems": [{ "id": null, "systemId": %d, "x": 10, "y": 20.5, "lines": [{ "flowId": %d, "direction": "TO_FLOW" }] }] }
        """.formatted(systemId, receive.getId());
        mockMvc
            .perform(put("/api/integrations/{id}/canvas", orders.getId()).contentType(MediaType.APPLICATION_JSON).content(canvas))
            .andExpect(status().isNoContent());

        mockMvc
            .perform(get("/api/integrations/{id}/systems", orders.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[0].systemId").value(systemId))
            .andExpect(jsonPath("$[0].name").value("SAP"))
            .andExpect(jsonPath("$[0].description").value("Orders and invoices"))
            .andExpect(jsonPath("$[0].url").value("https://sap.example.com"))
            .andExpect(jsonPath("$[0].x").value(10.0))
            .andExpect(jsonPath("$[0].y").value(20.5))
            .andExpect(jsonPath("$[0].lines[0].flowId").value(receive.getId()))
            .andExpect(jsonPath("$[0].lines[0].direction").value("TO_FLOW"));
        mockMvc.perform(get("/api/integrations/{id}", orders.getId())).andExpect(jsonPath("$.systemCount").value(1));
        mockMvc
            .perform(get("/api/systems/{id}", systemId))
            .andExpect(jsonPath("$.integrations[0].id").value(orders.getId()))
            .andExpect(jsonPath("$.integrations[0].name").value("Orders"));
        mockMvc.perform(get("/api/systems")).andExpect(jsonPath("$[?(@.id == " + systemId + ")].integrations[0].name").value("Orders"));

        mockMvc
            .perform(delete("/api/systems/{id}", systemId))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("SAP is on the canvas of Orders. Remove it there first."));
    }

    @Test
    void aSystemIsUpdatedListedAndDeleted() throws Exception {
        long systemId = createSap();

        mockMvc
            .perform(put("/api/systems/{id}", systemId).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"SAP S/4\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value("SAP S/4"));
        mockMvc
            .perform(get("/api/systems"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.id == " + systemId + ")].name").value("SAP S/4"));
        mockMvc.perform(delete("/api/systems/{id}", systemId)).andExpect(status().isOk());
        mockMvc.perform(get("/api/systems/{id}", systemId)).andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/systems/{id}", systemId)).andExpect(status().isNotFound());
    }

    @Test
    void aDuplicateNameIsRefusedWithTheReason() throws Exception {
        createSap();

        mockMvc
            .perform(post("/api/systems").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"sap\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("There is already a System named \"SAP\"."));
    }

    @Test
    void aWebsiteThatIsNotHttpOrHttpsIsRefusedWithTheReason() throws Exception {
        long systemId = createSap();

        mockMvc
            .perform(
                post("/api/systems").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Shop\",\"url\":\"javascript:alert(1)\"}")
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("A System's website is an http or https url, such as https://www.example.com."));
        mockMvc
            .perform(put("/api/systems/{id}", systemId).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"SAP\",\"url\":\"\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.url").doesNotExist());
    }

    @Test
    void theSystemsOfAnUnknownIntegrationAreNotFound() throws Exception {
        mockMvc.perform(get("/api/integrations/{id}/systems", -1L)).andExpect(status().isNotFound());
    }

    private long createSap() throws Exception {
        String body = mockMvc
            .perform(
                post("/api/systems")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"name\":\"SAP\",\"description\":\"Orders and invoices\",\"url\":\" https://sap.example.com \"}")
            )
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.url").value("https://sap.example.com"))
            .andExpect(jsonPath("$.integrations").isEmpty())
            .andReturn()
            .getResponse()
            .getContentAsString();
        JsonNode created = objectMapper.readTree(body);
        return created.get("id").asLong();
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private Flow flow(Integration integration) {
        Flow flow = new Flow();
        flow.setName("Receive orders");
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flowRepository.save(flow);
    }
}
