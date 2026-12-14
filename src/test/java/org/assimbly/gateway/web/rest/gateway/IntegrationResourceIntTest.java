package org.assimbly.gateway.web.rest.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.RequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** The canvas endpoint over HTTP: the body it binds, how it answers and refuses, and the position a Flow returns. */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class IntegrationResourceIntTest {

    @Autowired
    private WebApplicationContext webApplicationContext;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    private MockMvc mockMvc;

    private Integration orders;

    @BeforeEach
    void setup() {
        orders = integration("Orders");
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext).build();
    }

    @Test
    void aCanvasIsSavedFromJson() throws Exception {
        Flow receive = flow(orders);

        mockMvc.perform(putCanvas(orders.getId(), receive.getId())).andExpect(status().isNoContent());

        Flow found = flowRepository.findById(receive.getId()).orElseThrow();
        assertThat(found.getCoordinateX()).isEqualTo(400.0);
        assertThat(found.getCoordinateY()).isEqualTo(160.5);
    }

    @Test
    void aCanvasWithChangedFlowsIsSavedFromJson() throws Exception {
        Flow receive = flow(orders);
        Flow send = flow(orders);
        Step source = step(send, StepType.SOURCE, "once");
        Step oldSink = step(send, StepType.SINK, "log");
        String json = """
        {
          "flows": [{ "id": %d, "x": 10, "y": 20 }],
          "changedFlows": [
            {
              "id": %d,
              "draft": false,
              "steps": [
                { "key": "a", "step": { "id": %d, "stepType": "SOURCE", "componentType": "once", "uri": "hello", "options": "body=Hello world" } },
                { "key": "b", "step": { "stepType": "SINK", "componentType": "flowlink", "options": "transport=sync&targetFlowId=%d&exchangePattern=InOnly" } }
              ],
              "deletedStepIds": [%d],
              "links": [{ "from": "a", "to": "b", "transport": "sync", "rule": null, "language": null, "expression": null, "pattern": null }]
            }
          ]
        }
        """.formatted(receive.getId(), send.getId(), source.getId(), receive.getId(), oldSink.getId());

        mockMvc
            .perform(put("/api/integrations/{id}/canvas", orders.getId()).contentType(MediaType.APPLICATION_JSON).content(json))
            .andExpect(status().isNoContent());

        assertThat(flowRepository.findById(receive.getId()).orElseThrow().getCoordinateX()).isEqualTo(10.0);
        assertThat(stepRepository.findByFlowId(send.getId()))
            .extracting(Step::getComponentType)
            .containsExactlyInAnyOrder("once", "flowlink");
        assertThat(stepRepository.findById(source.getId()).orElseThrow().getUri()).isEqualTo("hello");
        assertThat(stepRepository.findById(oldSink.getId())).isEmpty();
    }

    @Test
    void aCanvasNamingAFlowOfAnotherIntegrationIsRefusedWithTheReason() throws Exception {
        Flow invoice = flow(integration("Invoices"));

        mockMvc
            .perform(putCanvas(orders.getId(), invoice.getId()))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("Flow " + invoice.getId() + " is not in this Integration."));
    }

    @Test
    void theCanvasOfAnUnknownIntegrationIsNotFound() throws Exception {
        mockMvc.perform(putCanvas(-1L, flow(orders).getId())).andExpect(status().isNotFound());
    }

    @Test
    void aPlacedFlowReturnsItsPosition() throws Exception {
        Flow receive = flow(orders);
        receive.setCoordinateX(400.0);
        receive.setCoordinateY(160.5);
        flowRepository.saveAndFlush(receive);

        mockMvc
            .perform(get("/api/flows/{id}", receive.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.coordinateX").value(400.0))
            .andExpect(jsonPath("$.coordinateY").value(160.5));
    }

    private static RequestBuilder putCanvas(Long integrationId, Long flowId) {
        return put("/api/integrations/{id}/canvas", integrationId)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"flows\":[{\"id\":" + flowId + ",\"x\":400,\"y\":160.5}]}");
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

    private Step step(Flow flow, StepType type, String componentType) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(componentType);
        flow.addStep(step);
        return stepRepository.save(step);
    }
}
