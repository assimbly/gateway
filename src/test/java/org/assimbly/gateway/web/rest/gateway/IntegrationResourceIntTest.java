package org.assimbly.gateway.web.rest.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Api;
import org.assimbly.gateway.domain.ApiOperation;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.ApiRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.api.ApiService;
import org.assimbly.gateway.service.dto.ApiDTO;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.RequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

/** The canvas and delete endpoints over HTTP: the body they bind, how they answer and refuse, and the position a Flow returns. */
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

    @Autowired
    private ApiRepository apiRepository;

    @Autowired
    private ApiService apiService;

    @Autowired
    private ExternalSystemService externalSystemService;

    private MockMvc mockMvc;

    private Integration orders;

    @BeforeEach
    void setup() {
        orders = integration("Orders");
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext).build();
    }

    @Test
    void anUpdateThatBreaksARuleIsRefusedWithTheReason() throws Exception {
        String json = "{\"id\":%d,\"name\":\"Orders\",\"description\":\"%s\"}";

        mockMvc
            .perform(
                put("/api/integrations")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.formatted(orders.getId(), "x".repeat(2001)))
            )
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("An Integration's description has at most 2000 characters."));
        mockMvc
            .perform(put("/api/integrations").contentType(MediaType.APPLICATION_JSON).content(json.formatted(987654321L, "None")))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("Integration 987654321 doesn't exist."));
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

    @ParameterizedTest
    @ValueSource(
        strings = {
            "{'flows':[null]}",
            "{'deletedFlows':[null]}",
            "{'changedFlows':[null]}",
            "{'changedFlows':[{'id':FLOW,'steps':[null]}]}",
            "{'changedFlows':[{'id':FLOW,'deletedStepIds':[null]}]}",
            "{'changedFlows':[{'id':FLOW,'links':[null]}]}",
            "{'systems':[null]}",
            "{'systems':[{'systemId':SYSTEM,'lines':[null]}]}",
        }
    )
    void aNullInAListOfTheCanvasIsRefusedWithTheReason(String canvas) throws Exception {
        assertCanvasRefused(canvas, "A list in the request has an empty (null) entry.");
    }

    @ParameterizedTest
    @CsvSource(
        delimiter = '|',
        quoteCharacter = '~',
        value = {
            "{'flows':[{'id':FLOW,'x':'NaN','y':1}]} | Flow FLOW",
            "{'flows':[{'id':FLOW,'x':1,'y':1e999}]} | Flow FLOW",
            "{'systems':[{'systemId':SYSTEM,'x':'-Infinity','y':1}]} | SAP",
            "{'changedFlows':[{'id':FLOW,'steps':[{'key':'a','step':{'stepType':'SOURCE','coordinateY':'NaN'}}]}]} | Step \"a\" of Flow FLOW",
        }
    )
    void aCoordinateThatIsNotAFiniteNumberIsRefusedWithTheReason(String canvas, String what) throws Exception {
        assertCanvasRefused(canvas, what + " needs finite numbers for its x and y.");
    }

    // FLOW and SYSTEM stand for the ids of a Flow of the Integration and of a System
    private void assertCanvasRefused(String canvas, String reason) throws Exception {
        String flow = flow(orders).getId().toString();
        String system = externalSystemService
            .create(new ExternalSystemDTO(null, "SAP", null, null))
            .id()
            .toString();
        String json = canvas.replace('\'', '"').replace("FLOW", flow).replace("SYSTEM", system);

        mockMvc
            .perform(put("/api/integrations/{id}/canvas", orders.getId()).contentType(MediaType.APPLICATION_JSON).content(json))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value(reason.replace("FLOW", flow)));
    }

    @Test
    void runtimeEndpointsReturnFlowSummariesAndLifecycleActionSkipsDrafts() throws Exception {
        Flow receive = flow(orders);

        mockMvc
            .perform(get("/api/integrations/{id}/runtime", orders.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.integrationId").value(orders.getId()))
            .andExpect(jsonPath("$.flows[0].flow.id").value(receive.getId()))
            .andExpect(jsonPath("$.flows[0].alerts").value(0));

        mockMvc
            .perform(get("/api/integrations/runtime"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.integrationId == " + orders.getId() + ")].flows[0].flow.id").value(receive.getId().intValue()));

        mockMvc
            .perform(
                post("/api/integrations/{id}/start", orders.getId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"draftFlowIds\":[" + receive.getId() + "]}")
            )
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.done").isEmpty())
            .andExpect(jsonPath("$.failed").isEmpty())
            .andExpect(jsonPath("$.skipped[0].id").value(receive.getId()));

        mockMvc.perform(get("/api/integrations/{id}/runtime", -1L)).andExpect(status().isNotFound());
        mockMvc.perform(post("/api/integrations/{id}/start", -1L)).andExpect(status().isNotFound());
    }

    @Test
    void aDeletedFlowIsDeletedFromJsonAndOneOfAnotherIntegrationIsRefusedWithTheReason() throws Exception {
        Flow receive = flow(orders);
        step(receive, StepType.SOURCE, "once");
        Flow invoice = flow(integration("Invoices"));
        String json = "{\"flows\":[],\"changedFlows\":[],\"deletedFlows\":[%d]}";

        mockMvc
            .perform(
                put("/api/integrations/{id}/canvas", orders.getId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.formatted(invoice.getId()))
            )
            .andExpect(status().isBadRequest())
            .andExpect(
                jsonPath("$.detail").value("Flow " + invoice.getId() + " is not in this Integration, so it can't be deleted on its canvas.")
            );
        mockMvc
            .perform(
                put("/api/integrations/{id}/canvas", orders.getId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.formatted(receive.getId()))
            )
            .andExpect(status().isNoContent());

        assertThat(flowRepository.findById(receive.getId())).isEmpty();
        assertThat(stepRepository.findByFlowId(receive.getId())).isEmpty();
        assertThat(flowRepository.findById(invoice.getId())).isPresent();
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

    @Test
    void aNewFlowIsCreatedFromJson() throws Exception {
        String json = """
        {
          "name": "Deliver orders",
          "editorType": "visual",
          "type": "sink",
          "x": 400,
          "y": 160.5,
          "steps": [
            { "key": "a", "step": { "stepType": "SOURCE", "componentType": "flowlink", "options": "transport=sync" } },
            { "key": "b", "step": { "stepType": "SINK", "componentType": "log", "uri": "hello", "options": "showBody=true" } }
          ],
          "links": [{ "from": "a", "to": "b", "transport": "sync" }]
        }
        """;

        mockMvc
            .perform(post("/api/integrations/{id}/flows", orders.getId()).contentType(MediaType.APPLICATION_JSON).content(json))
            .andExpect(status().isCreated())
            .andExpect(header().string("Location", Matchers.startsWith("/api/flows/")))
            .andExpect(jsonPath("$.id").isNumber())
            .andExpect(jsonPath("$.name").value("Deliver orders"))
            .andExpect(jsonPath("$.editorType").value("visual"))
            .andExpect(jsonPath("$.type").value("sink"))
            .andExpect(jsonPath("$.integrationId").value(orders.getId()))
            .andExpect(jsonPath("$.coordinateX").value(400.0))
            .andExpect(jsonPath("$.coordinateY").value(160.5))
            .andExpect(jsonPath("$.version").value(1))
            .andExpect(jsonPath("$.autoStart").value(false))
            .andExpect(jsonPath("$.steps.length()").value(2))
            .andExpect(jsonPath("$.steps[*].componentType", Matchers.containsInAnyOrder("flowlink", "log")));

        Flow created = flowRepository.findFirstByNameOrderByIdAsc("Deliver orders").orElseThrow();
        assertThat(stepRepository.findByFlowId(created.getId())).hasSize(2);
    }

    @Test
    void aNewFlowThatBreaksARuleIsRefusedWithTheReason() throws Exception {
        flow(orders);

        mockMvc
            .perform(postFlow(orders.getId(), "Take orders", "esb"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("The new Flow needs a role of source, action or sink."));
        mockMvc
            .perform(postFlow(orders.getId(), "Receive orders", "source"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("There already is a Flow named \"Receive orders\". Choose another name."));
        assertThat(flowRepository.findFirstByNameOrderByIdAsc("Take orders")).isEmpty();
    }

    @Test
    void aNewFlowInAnUnknownIntegrationIsNotFound() throws Exception {
        mockMvc.perform(postFlow(-1L, "Take orders", "source")).andExpect(status().isNotFound());
    }

    @Test
    void aNewApiIsCreatedWithAPostOperationWhoseHandlerFlowIsReturned() throws Exception {
        mockMvc
            .perform(postApi(orders.getId(), "Order intake", "/order-intake", "\"x\":400,\"y\":160.5"))
            .andExpect(status().isCreated())
            .andExpect(header().string("Location", Matchers.startsWith("/api/flows/")))
            .andExpect(jsonPath("$.id").isNumber())
            .andExpect(jsonPath("$.name").value("Order intake"))
            .andExpect(jsonPath("$.editorType").value("api"))
            .andExpect(jsonPath("$.type").value("source"))
            .andExpect(jsonPath("$.integrationId").value(orders.getId()))
            .andExpect(jsonPath("$.coordinateX").value(400.0))
            .andExpect(jsonPath("$.coordinateY").value(160.5))
            .andExpect(jsonPath("$.steps[*].componentType", Matchers.containsInAnyOrder("rest", "log", "setmessage")));

        Api api = apiRepository.findByName("Order intake").orElseThrow();
        assertThat(api.getIntegration().getId()).isEqualTo(orders.getId());
        assertThat(api.getBasePath()).isEqualTo("/order-intake");
        assertThat(api.getOperations()).hasSize(1);
        ApiOperation operation = api.getOperations().getFirst();
        assertThat(operation.getMethod()).isEqualTo("POST");
        assertThat(operation.getPath()).isEqualTo("/");
        Flow handlerFlow = operation.getHandlerFlow();
        assertThat(handlerFlow.getName()).isEqualTo("Order intake");
        assertThat(handlerFlow.getIntegration().getId()).isEqualTo(orders.getId());
        // Its error handler logs under the Flow's name, as a Handler Flow made in the API designer does
        assertThat(stepRepository.findByFlowId(handlerFlow.getId()))
            .filteredOn(step -> step.getStepType() == StepType.ERROR)
            .singleElement()
            .satisfies(step -> assertThat(step.getUri()).isEqualTo("Order intake/" + handlerFlow.getId()));
    }

    @Test
    void aNewApiThatBreaksARuleIsRefusedWithTheReasonAndCreatesNothing() throws Exception {
        mockMvc.perform(postApi(orders.getId(), "Order intake", "/order-intake", "\"x\":0,\"y\":0")).andExpect(status().isCreated());
        // Made in the API designer, so without Operations and their Handler Flows
        apiService.createApi(new ApiDTO(null, "Order returns", "/order-returns", null, null, orders.getId(), 0, null));
        flow(orders);
        int flows = flowRepository.findAllByIntegrationId(orders.getId()).size();

        mockMvc
            .perform(postApi(orders.getId(), "Order intake", "/order-intake-2", "\"x\":0,\"y\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("There already is a Flow named \"Order intake\". Choose another name."));
        mockMvc
            .perform(postApi(orders.getId(), "Receive orders", "/receive-orders", "\"x\":0,\"y\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("There already is a Flow named \"Receive orders\". Choose another name."));
        mockMvc
            .perform(postApi(orders.getId(), "Order returns", "/order-returns-2", "\"x\":0,\"y\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("There is already an API named Order returns."));
        mockMvc
            .perform(postApi(orders.getId(), "Order refunds", "order-refunds", "\"x\":0,\"y\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("The base path must start with /."));
        mockMvc
            .perform(postApi(orders.getId(), "Order refunds", "/order-refunds", "\"x\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("The new API needs both an x and a y, or neither."));
        mockMvc
            .perform(postApi(orders.getId(), "Order refunds", "/order-refunds", "\"x\":\"NaN\",\"y\":0"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.detail").value("The new API needs finite numbers for its x and y."));

        assertThat(apiRepository.findByName("Order refunds")).isEmpty();
        assertThat(apiRepository.findByName("Receive orders")).isEmpty();
        assertThat(apiRepository.findAllByIntegrationId(orders.getId())).hasSize(2);
        assertThat(flowRepository.findAllByIntegrationId(orders.getId())).hasSize(flows);
    }

    @Test
    void aNewApiInAnUnknownIntegrationIsNotFound() throws Exception {
        mockMvc.perform(postApi(-1L, "Order intake", "/order-intake", "\"x\":0,\"y\":0")).andExpect(status().isNotFound());
        assertThat(apiRepository.findByName("Order intake")).isEmpty();
    }

    @Test
    void anIntegrationWithFlowsIsDeletedWithThemOnlyWhenAsked() throws Exception {
        // Younger than Orders, so not the Default Integration, which can't be deleted
        Integration invoices = integration("Invoices");
        Flow receive = flow(invoices);

        mockMvc
            .perform(delete("/api/integrations/{id}", invoices.getId()))
            .andExpect(status().isBadRequest())
            .andExpect(
                jsonPath("$.detail").value("This Integration still has 1 Flow. Move them to another Integration or delete them first.")
            );
        mockMvc.perform(delete("/api/integrations/{id}", invoices.getId()).param("withFlows", "true")).andExpect(status().isOk());

        assertThat(integrationRepository.findById(invoices.getId())).isEmpty();
        assertThat(flowRepository.findById(receive.getId())).isEmpty();
    }

    private static RequestBuilder postApi(Long integrationId, String name, String basePath, String position) {
        return post("/api/integrations/{id}/apis", integrationId)
            .contentType(MediaType.APPLICATION_JSON)
            .content("{\"name\":\"" + name + "\",\"basePath\":\"" + basePath + "\"," + position + "}");
    }

    private static RequestBuilder postFlow(Long integrationId, String name, String role) {
        return post("/api/integrations/{id}/flows", integrationId)
            .contentType(MediaType.APPLICATION_JSON)
            .content(
                "{\"name\":\"" +
                    name +
                    "\",\"type\":\"" +
                    role +
                    "\",\"steps\":[{\"key\":\"a\",\"step\":{\"stepType\":\"SOURCE\",\"componentType\":\"once\"}}]}"
            );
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
