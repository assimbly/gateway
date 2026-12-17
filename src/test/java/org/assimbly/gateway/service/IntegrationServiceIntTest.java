package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.DataMapping;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Route;
import org.assimbly.gateway.domain.Script;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.ConnectorType;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LineDirection;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.ApiRepository;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.repository.ScriptRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.api.ApiService;
import org.assimbly.gateway.service.api.HandlerFlows;
import org.assimbly.gateway.service.dto.ApiDTO;
import org.assimbly.gateway.service.dto.ApiOperationDTO;
import org.assimbly.gateway.service.dto.ChangedFlowDTO;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.assimbly.gateway.service.dto.ExternalSystemLineDTO;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.FlowPositionDTO;
import org.assimbly.gateway.service.dto.FlowRoleDTO;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.KeyedLinkDTO;
import org.assimbly.gateway.service.dto.KeyedStepDTO;
import org.assimbly.gateway.service.dto.NewApiDTO;
import org.assimbly.gateway.service.dto.NewFlowDTO;
import org.assimbly.gateway.service.dto.StepDTO;
import org.assimbly.gateway.service.impl.IntegrationServiceImpl;
import org.assimbly.gateway.service.mapper.FlowMapper;
import org.assimbly.gateway.service.mapper.IntegrationMapper;
import org.assimbly.gateway.service.mapper.StepMapper;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * The rules of an Integration: its delete guard, deleting it with its Flows, and the Gateway settings (docs/specs/integrations.md, seam C), and
 * saving its canvas all or nothing (seam B).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class IntegrationServiceIntTest {

    private static final GatewaySettingsDTO SETTINGS = new GatewaySettingsDTO(
        GatewayType.FULL,
        EnvironmentType.ACCEPTANCE,
        "Acc1",
        ConnectorType.CAMEL,
        "sftp",
        "kafka",
        "log"
    );

    private static final String ONLY_INTEGRATION =
        "This is the Gateway's only Integration. A Gateway keeps at least one, because it holds the Gateway settings.";

    private static final String NOT_CONNECTED =
        " is not connected to the other Flows of this Integration. Draw a Channel to it, or move it to the Default Integration.";

    private static final String DEFAULT_INTEGRATION =
        "This is the Default Integration, which holds the Standalone Flows. It can't be deleted.";

    @Autowired
    private IntegrationService integrationService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private FlowService flowService;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private LinkRepository linkRepository;

    @Autowired
    private RouteRepository routeRepository;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private ApiService apiService;

    @Autowired
    private ApiRepository apiRepository;

    @Autowired
    private ExternalSystemService externalSystemService;

    @Autowired
    private IntegrationMapper integrationMapper;

    @Autowired
    private StepMapper stepMapper;

    @Autowired
    private FlowMapper flowMapper;

    @Autowired
    private HandlerFlows handlerFlows;

    @Autowired
    private DataMappingRepository dataMappingRepository;

    @Autowired
    private ScriptRepository scriptRepository;

    @Autowired
    private EnvironmentVariablesRepository environmentVariablesRepository;

    @Test
    void anIntegrationWithFlowsIsNotDeleted() {
        integration("Invoices");
        Integration integration = integration("Orders");
        flow(integration);

        assertThatThrownBy(() -> integrationService.delete(integration.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("This Integration still has 1 Flow. Move them to another Integration or delete them first.");
        assertThat(integrationRepository.findById(integration.getId())).isPresent();
    }

    @Test
    void anIntegrationWithoutFlowsIsDeletedWhenAnotherRemains() {
        integration("Invoices");
        Integration integration = integration("Orders");

        integrationService.delete(integration.getId());

        assertThat(integrationRepository.findById(integration.getId())).isEmpty();
    }

    @Test
    void anIntegrationWithAnApiWithoutOperationsIsOnlyDeletedWithIt() {
        integration("Invoices");
        Integration orders = integration("Orders");
        // Made in the API designer, so without Operations and their Handler Flows
        apiService.createApi(new ApiDTO(null, "Order intake", "/order-intake", "1.0", null, orders.getId(), 0, null));

        assertDeleteRefused(orders, "This Integration still has 1 API. Delete it first.");
        apiService.createApi(new ApiDTO(null, "Order returns", "/order-returns", "1.0", null, orders.getId(), 0, null));
        assertDeleteRefused(orders, "This Integration still has 2 APIs. Delete them first.");

        integrationService.deleteWithFlows(orders.getId());
        entityManager.flush();
        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(apiRepository.findAllByIntegrationId(orders.getId())).isEmpty();
    }

    private void assertDeleteRefused(Integration integration, String message) {
        entityManager.flush();
        entityManager.clear();
        assertThatThrownBy(() -> {
            integrationService.delete(integration.getId());
            // As at the end of a request, when the database checks its foreign keys
            entityManager.flush();
        })
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
    }

    @Test
    void anIntegrationLeavesItsMappersAndVariablesToTheOldestIntegrationThatRemains() {
        noIntegrations();
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");
        DataMapping mapper = mapper(orders);
        EnvironmentVariables variable = variable(orders);

        integrationService.delete(orders.getId());
        entityManager.flush();
        entityManager.clear();

        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(dataMappingRepository.findById(mapper.getId()).orElseThrow().getIntegration().getId()).isEqualTo(invoices.getId());
        assertThat(environmentVariablesRepository.findById(variable.getId()).orElseThrow().getIntegration().getId()).isEqualTo(
            invoices.getId()
        );
    }

    @Test
    void anIntegrationDeletedWithItsFlowsLeavesItsMappersToTheOldestIntegrationThatRemains() {
        noIntegrations();
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");
        flow(orders);
        DataMapping mapper = mapper(orders);

        integrationService.deleteWithFlows(orders.getId());
        entityManager.flush();
        entityManager.clear();

        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(dataMappingRepository.findById(mapper.getId()).orElseThrow().getIntegration().getId()).isEqualTo(invoices.getId());
    }

    @Test
    void anIntegrationLeavesItsScriptsToTheOldestIntegrationThatRemains() {
        noIntegrations();
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");
        Script script = script(orders);

        integrationService.delete(orders.getId());
        entityManager.flush();
        entityManager.clear();

        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(scriptRepository.findById(script.getId()).orElseThrow().getIntegration().getId()).isEqualTo(invoices.getId());
    }

    @Test
    void theOnlyIntegrationIsNotDeleted() {
        noIntegrations();
        Integration integration = integration("Orders");

        assertThatThrownBy(() -> integrationService.delete(integration.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(ONLY_INTEGRATION);
        assertThat(integrationRepository.findById(integration.getId())).isPresent();
    }

    @Test
    void theOnlyIntegrationWithFlowsIsRefusedAsTheOnlyOne() {
        noIntegrations();
        Integration integration = integration("Orders");
        flow(integration);

        assertThatThrownBy(() -> integrationService.delete(integration.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(ONLY_INTEGRATION);
    }

    @Test
    void anIntegrationIsDeletedWithItsFlowsItsApisAndTheSystemsOnItsCanvas() {
        integration("Invoices");
        Integration orders = integration("Orders");
        SimpleFlow receive = simpleFlow(orders);
        // With one Operation and its Handler Flow
        Long handlerFlowId = integrationService
            .createApi(orders.getId(), new NewApiDTO("Order intake", "/order-intake", null, null))
            .orElseThrow()
            .getId();
        callFlow(flowRepository.findById(handlerFlowId).orElseThrow(), receive.flow());
        Long intakeId = apiRepository.findByName("Order intake").orElseThrow().getId();
        // Made in the API designer, so without Operations and their Handler Flows
        ApiDTO returns = apiService.createApi(new ApiDTO(null, "Order returns", "/order-returns", "1.0", null, orders.getId(), 0, null));
        ExternalSystemDTO sap = externalSystemService.create(new ExternalSystemDTO(null, "SAP", null, null));
        save(
            orders,
            new IntegrationCanvasDTO(
                List.of(),
                null,
                List.of(
                    new ExternalSystemPlacementDTO(
                        null,
                        sap.id(),
                        null,
                        null,
                        null,
                        10.0,
                        20.0,
                        List.of(new ExternalSystemLineDTO(null, receive.flow().getId(), LineDirection.TO_FLOW))
                    )
                )
            )
        );

        integrationService.deleteWithFlows(orders.getId());
        entityManager.flush();
        entityManager.clear();

        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(flowRepository.findAllById(List.of(receive.flow().getId(), handlerFlowId))).isEmpty();
        assertThat(stepRepository.findByFlowId(receive.flow().getId())).isEmpty();
        assertThat(apiRepository.findAllById(List.of(intakeId, returns.id()))).isEmpty();
        assertThat(externalSystemService.countPlacements(orders.getId())).isZero();
        assertThat(externalSystemService.findOne(sap.id())).as("the System itself stays").isPresent();
    }

    @Test
    void anIntegrationWithARunningOrPausedFlowIsNotDeletedWithItsFlows() throws Exception {
        integration("Invoices");
        Integration orders = integration("Orders");
        Flow receive = named(flow(orders), "Receive orders");
        Flow send = named(flow(orders), "Send orders");
        named(flow(orders), "Archive orders");
        IntegrationService service = withRuntime(runtime(Map.of(receive.getId(), "started", send.getId(), "suspended")));

        assertThatThrownBy(() -> service.deleteWithFlows(orders.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessageStartingWith("Stop these Flows first, then delete the Integration with its Flows: ")
            .hasMessageContaining("\"Receive orders\" (running)")
            .hasMessageContaining("\"Send orders\" (paused)")
            .hasMessageNotContaining("Archive orders");
        assertThat(integrationRepository.findById(orders.getId())).isPresent();
        assertThat(flowRepository.findAllByIntegrationId(orders.getId())).hasSize(3);
    }

    @Test
    void anIntegrationIsNotDeletedWithItsFlowsWhenTheRuntimeCannotSayWhetherTheyRun() throws Exception {
        integration("Invoices");
        Integration orders = integration("Orders");
        flow(orders);
        org.assimbly.integration.Integration broken = mock(org.assimbly.integration.Integration.class);
        when(broken.getFlowStatus(anyString())).thenThrow(new IllegalStateException("The runtime is not started"));
        IntegrationRuntime runtime = mock(IntegrationRuntime.class);
        when(runtime.getIntegration()).thenReturn(broken);

        assertThatThrownBy(() -> withRuntime(runtime).deleteWithFlows(orders.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(
                "The runtime could not say whether Flow \"Receive orders\" is running, so nothing was deleted. Try again once the runtime has started."
            );
        assertThat(flowRepository.findAllByIntegrationId(orders.getId())).hasSize(1);
    }

    @Test
    void theOnlyIntegrationIsNotDeletedWithItsFlows() {
        noIntegrations();
        Integration integration = integration("Orders");
        flow(integration);

        assertThatThrownBy(() -> integrationService.deleteWithFlows(integration.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(ONLY_INTEGRATION);
        assertThat(flowRepository.findAllByIntegrationId(integration.getId())).hasSize(1);
    }

    @Test
    void theOldestIntegrationIsTheStandaloneOne() {
        noIntegrations();
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");

        assertThat(integrationService.findOne(invoices.getId()).orElseThrow().isStandalone()).isTrue();
        assertThat(integrationService.findOne(orders.getId()).orElseThrow().isStandalone()).isFalse();
        assertThat(integrationService.findAll())
            .extracting(IntegrationDTO::getName, IntegrationDTO::isStandalone)
            .containsExactlyInAnyOrder(tuple("Invoices", true), tuple("Orders", false));
    }

    @Test
    void aSaveAnswersWhetherItIsTheStandaloneOneWhateverItSends() {
        noIntegrations();
        Long first = integrationService.save(withoutSettings(null, "Invoices", null)).getId();
        IntegrationDTO second = withoutSettings(null, "Orders", null);
        second.setStandalone(true);

        assertThat(integrationService.save(second).isStandalone()).isFalse();
        assertThat(integrationService.save(withoutSettings(first, "Invoice processing", null)).isStandalone()).isTrue();
    }

    @Test
    void theDefaultIntegrationIsNotDeleted() {
        noIntegrations();
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");
        flow(invoices);

        assertThatThrownBy(() -> integrationService.delete(invoices.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(DEFAULT_INTEGRATION);
        assertThatThrownBy(() -> integrationService.deleteWithFlows(invoices.getId()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(DEFAULT_INTEGRATION);
        assertThat(integrationRepository.findById(invoices.getId())).isPresent();
        assertThat(flowRepository.findAllByIntegrationId(invoices.getId())).hasSize(1);

        integrationService.delete(orders.getId());
        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
    }

    @Test
    void theGatewaySettingsAreWrittenToEveryIntegration() {
        Integration orders = integration("Orders");
        Integration invoices = integration("Invoices");

        integrationService.saveGatewaySettings(SETTINGS);

        assertThat(integrationRepository.findAll()).contains(orders, invoices).allSatisfy(IntegrationServiceIntTest::assertHasTheSettings);
        assertThat(integrationService.findGatewaySettings()).contains(SETTINGS);
    }

    @Test
    void gatewaySettingsWithoutATypeOrAStageAreRefused() {
        integration("Orders");
        integrationService.saveGatewaySettings(SETTINGS);
        GatewaySettingsDTO withoutStage = new GatewaySettingsDTO(
            GatewayType.API,
            null,
            "Prod1",
            ConnectorType.CAMEL,
            "file",
            "file",
            "file"
        );
        GatewaySettingsDTO withoutType = new GatewaySettingsDTO(
            null,
            EnvironmentType.PRODUCTION,
            "Prod1",
            ConnectorType.CAMEL,
            "file",
            "file",
            "file"
        );

        assertThatThrownBy(() -> integrationService.saveGatewaySettings(withoutStage))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("The Gateway settings need both a type and a stage.");
        assertThatThrownBy(() -> integrationService.saveGatewaySettings(withoutType))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("The Gateway settings need both a type and a stage.");

        assertThat(integrationService.findGatewaySettings()).as("the Integration keeps its settings").contains(SETTINGS);
    }

    @Test
    void aNewIntegrationTakesOverTheGatewaySettingsWhateverItSends() {
        integration("Orders");
        integrationService.saveGatewaySettings(SETTINGS);

        Long withOthers = integrationService.save(withOtherSettings(null, "Invoices", "Sends invoices to the ERP")).getId();
        Long withNone = integrationService.save(withoutSettings(null, "Returns", null)).getId();
        entityManager.flush();
        entityManager.clear();

        Integration invoices = integrationRepository.findById(withOthers).orElseThrow();
        assertThat(invoices.getName()).isEqualTo("Invoices");
        assertThat(invoices.getDescription()).isEqualTo("Sends invoices to the ERP");
        assertHasTheSettings(invoices);
        assertHasTheSettings(integrationRepository.findById(withNone).orElseThrow());
    }

    @Test
    void anUpdateWithOtherGatewaySettingsChangesOnlyTheNameAndDescription() {
        Integration orders = integration("Orders");
        integration("Invoices");
        integrationService.saveGatewaySettings(SETTINGS);

        assertOnlyNameAndDescriptionChange(withOtherSettings(orders.getId(), "Order processing", "From shop to warehouse"));
    }

    @Test
    void anUpdateWithoutGatewaySettingsChangesOnlyTheNameAndDescription() {
        Integration orders = integration("Orders");
        integration("Invoices");
        integrationService.saveGatewaySettings(SETTINGS);

        assertOnlyNameAndDescriptionChange(withoutSettings(orders.getId(), "Order processing", "From shop to warehouse"));
    }

    @Test
    void anUpdateOfAnIntegrationThatDoesNotExistIsRefused() {
        assertThatThrownBy(() -> integrationService.save(withoutSettings(987654321L, "Orders", null)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Integration 987654321 doesn't exist.");
    }

    @Test
    void aDescriptionOfMoreThan2000CharactersIsRefused() {
        Integration orders = integration("Orders");
        String longest = "x".repeat(2000);

        for (Long id : Arrays.asList(orders.getId(), null)) {
            assertThatThrownBy(() -> integrationService.save(withoutSettings(id, "Orders", longest + "x")))
                .isInstanceOf(ApiRuleException.class)
                .hasMessage("An Integration's description has at most 2000 characters.");
            assertThat(integrationService.save(withoutSettings(id, "Orders", longest)).getDescription()).isEqualTo(longest);
        }
    }

    @Test
    void theFirstIntegrationGetsTheFirstStartSettingsItLeavesEmpty() {
        noIntegrations();

        IntegrationDTO orders = new IntegrationDTO();
        orders.setName("Orders");
        IntegrationDTO saved = integrationService.save(orders);

        assertThat(saved.getName()).isEqualTo("Orders");
        assertThat(integrationService.findGatewaySettings()).contains(
            new GatewaySettingsDTO(GatewayType.FULL, EnvironmentType.DEVELOPMENT, "Dev1", null, "file", "file", "file")
        );
    }

    @Test
    void theFirstIntegrationKeepsTheStageItSends() {
        noIntegrations();

        IntegrationDTO orders = new IntegrationDTO();
        orders.setName("Orders");
        orders.setStage(EnvironmentType.PRODUCTION);
        integrationService.save(orders);

        GatewaySettingsDTO settings = integrationService.findGatewaySettings().orElseThrow();
        assertThat(settings.stage()).isEqualTo(EnvironmentType.PRODUCTION);
        assertThat(settings.type()).isEqualTo(GatewayType.FULL);
    }

    @Test
    void severalFlowPositionsAreSavedTogether() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        Flow send = flow(orders);
        Flow archive = placedFlow(orders, 40.0, 50.0);
        callFlow(receive, send);
        callFlow(send, archive);

        boolean saved = integrationService.saveCanvas(
            orders.getId(),
            canvas(new FlowPositionDTO(receive.getId(), 400.0, 160.0), new FlowPositionDTO(send.getId(), 720.5, 160.0))
        );

        assertThat(saved).isTrue();
        assertPosition(receive, 400.0, 160.0);
        assertPosition(send, 720.5, 160.0);
        assertPosition(archive, 40.0, 50.0);
        assertThat(integrationService.saveCanvas(orders.getId(), canvas())).as("an empty canvas is fine").isTrue();
    }

    @Test
    void aCanvasNamingAFlowOutsideTheIntegrationIsRefusedAsAWhole() {
        Integration orders = integration("Orders");
        Flow receive = placedFlow(orders, 10.0, 20.0);
        Flow invoice = placedFlow(integration("Invoices"), 30.0, 40.0);

        assertThatThrownBy(() ->
            integrationService.saveCanvas(
                orders.getId(),
                canvas(new FlowPositionDTO(receive.getId(), 400.0, 160.0), new FlowPositionDTO(invoice.getId(), 720.0, 160.0))
            )
        )
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Flow " + invoice.getId() + " is not in this Integration.");
        assertThatThrownBy(() ->
            integrationService.saveCanvas(
                orders.getId(),
                canvas(new FlowPositionDTO(receive.getId(), 400.0, 160.0), new FlowPositionDTO(-1L, 720.0, 160.0))
            )
        )
            .as("a Flow that does not exist")
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Flow -1 is not in this Integration.");

        assertPosition(receive, 10.0, 20.0);
        assertPosition(invoice, 30.0, 40.0);
    }

    @Test
    void aPositionWithoutXOrYIsRefused() {
        Integration orders = integration("Orders");
        Flow receive = placedFlow(orders, 10.0, 20.0);
        Flow send = placedFlow(orders, 30.0, 40.0);

        assertThatThrownBy(() ->
            integrationService.saveCanvas(
                orders.getId(),
                canvas(new FlowPositionDTO(receive.getId(), 400.0, 160.0), new FlowPositionDTO(send.getId(), null, 160.0))
            )
        )
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Flow " + send.getId() + " needs both an x and a y.");
        assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas(new FlowPositionDTO(send.getId(), 400.0, null))))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Flow " + send.getId() + " needs both an x and a y.");

        assertPosition(receive, 10.0, 20.0);
        assertPosition(send, 30.0, 40.0);
    }

    @Test
    void rolesAreSavedWithThePositionsAndChangedFlows() {
        Integration orders = integration("Orders");
        SimpleFlow send = simpleFlow(orders);
        Flow receive = flow(orders);
        Flow archive = flowWithRole(orders, "sink");
        callFlow(receive, send.flow());
        callFlow(receive, archive);

        boolean saved = save(
            orders,
            new IntegrationCanvasDTO(
                List.of(new FlowPositionDTO(receive.getId(), 400.0, 160.0)),
                List.of(toFlowlink(send)),
                null,
                List.of(new FlowRoleDTO(send.flow().getId(), "action"), new FlowRoleDTO(receive.getId(), "source"))
            )
        );

        assertThat(saved).isTrue();
        assertThat(found(send.flow()).getType()).isEqualTo("action");
        assertThat(found(receive).getType()).isEqualTo("source");
        assertThat(found(archive).getType()).as("a Flow without a role in the save keeps its own").isEqualTo("sink");
        assertThat(stepOf(send.flow(), "flowlink")).as("the changed Flow is saved too").isNotNull();
        assertPosition(receive, 400.0, 160.0);
    }

    @Test
    void aRoleForAFlowOutsideTheIntegrationOrNotARoleIsRefusedAsAWhole() {
        Integration orders = integration("Orders");
        SimpleFlow earlier = simpleFlow(orders);
        Flow receive = flowWithRole(orders, "sink");
        Flow invoice = flow(integration("Invoices"));
        List<String> before = picture(earlier.flow(), receive, invoice);

        assertRolesRefused(
            orders,
            earlier,
            new FlowRoleDTO(invoice.getId(), "action"),
            "Flow " + invoice.getId() + " is not in this Integration."
        );
        assertRolesRefused(orders, earlier, new FlowRoleDTO(-1L, "action"), "Flow -1 is not in this Integration.");
        String notARole = "Flow " + receive.getId() + " needs a role of source, action or sink.";
        assertRolesRefused(orders, earlier, new FlowRoleDTO(receive.getId(), "start"), notARole);
        assertRolesRefused(orders, earlier, new FlowRoleDTO(receive.getId(), null), notARole);

        assertThat(picture(earlier.flow(), receive, invoice)).isEqualTo(before);
        assertThat(Stream.of(earlier.flow(), receive, invoice).map(flow -> found(flow).getType())).containsExactly(null, "sink", null);
    }

    // With a valid role, position and changed Flow before the faulty role, none of which may be stored
    private void assertRolesRefused(Integration orders, SimpleFlow earlier, FlowRoleDTO faulty, String message) {
        IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
            List.of(new FlowPositionDTO(earlier.flow().getId(), 400.0, 160.0)),
            List.of(toFlowlink(earlier)),
            null,
            List.of(new FlowRoleDTO(earlier.flow().getId(), "source"), faulty)
        );

        assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
    }

    @Test
    void theCanvasOfAMissingIntegrationIsNotFound() {
        assertThat(integrationService.saveCanvas(-1L, canvas())).isFalse();
    }

    @Test
    void aFlowSaveKeepsThePositionOnlyTheCanvasWrites() {
        Flow receive = placedFlow(integration("Orders"), 400.0, 160.0);

        FlowDTO stale = flowService.findOne(receive.getId()).orElseThrow();
        stale.setCoordinateX(1.0);
        stale.setCoordinateY(2.0);
        flowService.save(stale);
        assertPosition(receive, 400.0, 160.0);

        FlowDTO withoutPosition = flowService.findOne(receive.getId()).orElseThrow();
        withoutPosition.setCoordinateX(null);
        withoutPosition.setCoordinateY(null);
        FlowDTO saved = flowService.save(withoutPosition);
        assertThat(saved.getCoordinateX()).isEqualTo(400.0);
        assertThat(saved.getCoordinateY()).isEqualTo(160.0);
        assertPosition(receive, 400.0, 160.0);
    }

    @Test
    void aNewFlowStartsWithoutAPosition() {
        FlowDTO clone = new FlowDTO();
        clone.setName("Receive orders (copy)");
        clone.setEditorType("visual");
        clone.setIntegrationId(integration("Orders").getId());
        clone.setCoordinateX(400.0);
        clone.setCoordinateY(160.0);

        FlowDTO saved = flowService.save(clone);

        Flow found = flowRepository.findById(saved.getId()).orElseThrow();
        assertThat(found.getCoordinateX()).isNull();
        assertThat(found.getCoordinateY()).isNull();
    }

    @Test
    void aFlowMovedToAnotherIntegrationLosesItsPosition() {
        Flow receive = placedFlow(integration("Orders"), 400.0, 160.0);
        Integration invoices = integration("Invoices");

        FlowDTO moved = flowService.findOne(receive.getId()).orElseThrow();
        moved.setIntegrationId(invoices.getId());
        flowService.save(moved);

        Flow found = flowRepository.findById(receive.getId()).orElseThrow();
        assertThat(found.getIntegration().getId()).isEqualTo(invoices.getId());
        assertThat(found.getCoordinateX()).isNull();
        assertThat(found.getCoordinateY()).isNull();
    }

    @Test
    void severalFlowsChangeTogetherWithThePositions() {
        Integration orders = integration("Orders");
        SimpleFlow send = simpleFlow(orders);
        SimpleFlow receive = simpleFlow(orders);
        String handOver = "transport=sync&targetFlowId=" + receive.flow().getId();

        // A Sync Channel from send to receive: send's Sink hands the message over, receive's Source takes it in
        boolean saved = save(
            orders,
            new IntegrationCanvasDTO(
                List.of(new FlowPositionDTO(send.flow().getId(), 400.0, 160.0), new FlowPositionDTO(receive.flow().getId(), 720.0, 160.0)),
                List.of(
                    change(
                        send.flow(),
                        List.of(keyed("a", send.source()), keyed("b", send.sink().getId(), StepType.SINK, "flowlink", null, handOver)),
                        null,
                        sync("a", "b")
                    ),
                    change(
                        receive.flow(),
                        List.of(
                            keyed("a", receive.source().getId(), StepType.SOURCE, "flowlink", null, "transport=sync"),
                            keyed("b", receive.sink())
                        ),
                        null,
                        sync("a", "b")
                    )
                )
            )
        );

        assertThat(saved).isTrue();
        assertPosition(send.flow(), 400.0, 160.0);
        assertPosition(receive.flow(), 720.0, 160.0);
        Step sink = found(send.sink());
        assertThat(sink.getComponentType()).isEqualTo("flowlink");
        assertThat(sink.getOptions()).isEqualTo(handOver);
        Step source = found(receive.source());
        assertThat(source.getComponentType()).isEqualTo("flowlink");
        assertThat(source.getOptions()).isEqualTo("transport=sync");
        assertThat(source.getUri()).as("every field of a named Step is written").isNull();
        assertThat(found(send.source()).getComponentType()).isEqualTo("once");
    }

    @Test
    void aNewStepIsStoredInItsFlowWithBothEndsOfItsLink() {
        Integration orders = integration("Orders");
        Flow flow = flow(orders);
        Step source = step(flow, StepType.SOURCE, "once");

        save(
            orders,
            changes(
                new ChangedFlowDTO(
                    flow.getId(),
                    null,
                    List.of(keyed("a", source), keyed("b", null, StepType.SINK, "flowlink", null, "transport=sync&targetFlowId=9")),
                    null,
                    List.of(new KeyedLinkDTO("a", "b", "sync", "orders", "simple", "${body} != ''", "InOnly"))
                )
            )
        );

        assertThat(stepRepository.findByFlowId(flow.getId())).hasSize(2);
        Step sink = stepOf(flow, "flowlink");
        assertThat(sink.getStepType()).isEqualTo(StepType.SINK);
        assertThat(sink.getOptions()).isEqualTo("transport=sync&targetFlowId=9");
        String name = flow.getId() + "-" + sink.getId();
        assertThat(linksOf(source)).containsExactly("out " + name + " sync InOnly orders simple ${body} != ''");
        assertThat(linksOf(sink)).containsExactly("in " + name + " sync null null null null");
    }

    @Test
    void aDeletedStepGoesWithItsLinks() {
        Integration orders = integration("Orders");
        Flow flow = flow(orders);
        Step source = step(flow, StepType.SOURCE, "once");
        Step action = step(flow, StepType.ACTION, "setbody");
        Step sink = step(flow, StepType.SINK, "log");
        link(flow, source, action);
        link(flow, action, sink);

        save(orders, changes(change(flow, List.of(keyed("a", source), keyed("b", sink)), List.of(action.getId()), sync("a", "b"))));

        assertThat(stepRepository.findById(action.getId())).isEmpty();
        assertThat(linkRepository.findAll())
            .extracting(Link::getName)
            .doesNotContain(flow.getId() + "-" + action.getId());
        String name = flow.getId() + "-" + sink.getId();
        assertThat(linksOf(source)).containsExactly("out " + name + " sync null null null null");
        assertThat(linksOf(sink)).containsExactly("in " + name + " sync null null null null");
    }

    @Test
    void severalDeletedStepsGoWithTheirLinks() {
        Integration orders = integration("Orders");
        Flow flow = flow(orders);
        Step source = step(flow, StepType.SOURCE, "once");
        Step router = step(flow, StepType.ROUTER, "link");
        Step log = step(flow, StepType.SINK, "log");
        Step flowlink = step(flow, StepType.SINK, "flowlink");
        Step queue = step(flow, StepType.SINK, "queue");
        link(flow, source, router);
        link(flow, router, log);
        link(flow, router, flowlink);
        link(flow, router, queue);

        // As the canvas sends it when the last Channels of a fan-out go: the Router and its hand-over Sinks are deleted
        boolean saved = save(
            orders,
            changes(
                change(
                    flow,
                    List.of(keyed("a", source), keyed("b", log)),
                    List.of(router.getId(), flowlink.getId(), queue.getId()),
                    sync("a", "b")
                )
            )
        );

        assertThat(saved).isTrue();
        assertThat(stepRepository.findByFlowId(flow.getId()))
            .extracting(Step::getId)
            .containsExactlyInAnyOrder(source.getId(), log.getId());
        assertThat(linkRepository.findAll())
            .extracting(Link::getName)
            .doesNotContain(flow.getId() + "-" + router.getId(), flow.getId() + "-" + flowlink.getId(), flow.getId() + "-" + queue.getId());
        String name = flow.getId() + "-" + log.getId();
        assertThat(linksOf(source)).containsExactly("out " + name + " sync null null null null");
        assertThat(linksOf(log)).containsExactly("in " + name + " sync null null null null");
    }

    @Test
    void aStepThatIsNotNamedKeepsItsLinks() {
        Integration orders = integration("Orders");
        SimpleFlow named = simpleFlow(orders);
        Flow flow = named.flow();
        Step error = step(flow, StepType.ERROR, "log");
        Step timer = step(flow, StepType.SOURCE, "timer");
        Step file = step(flow, StepType.SINK, "file");
        link(flow, timer, file);

        save(orders, changes(change(flow, List.of(keyed("a", named.source()), keyed("b", named.sink())), null, sync("a", "b"))));

        assertThat(stepRepository.findByFlowId(flow.getId()))
            .extracting(Step::getId)
            .containsExactlyInAnyOrder(named.source().getId(), named.sink().getId(), error.getId(), timer.getId(), file.getId());
        assertThat(found(error).getComponentType()).isEqualTo("log");
        assertThat(linksOf(timer)).containsExactly("out " + flow.getId() + "-" + file.getId() + " sync null null null null");
        assertThat(linksOf(file)).containsExactly("in " + flow.getId() + "-" + file.getId() + " sync null null null null");
    }

    @Test
    void theLinksOfTheNamedStepsAreReplacedNotAddedTo() {
        Integration orders = integration("Orders");
        SimpleFlow simple = simpleFlow(orders);

        // A blank field is left out, as the Flow editor's linksToSave does
        save(
            orders,
            changes(
                change(
                    simple.flow(),
                    List.of(keyed("a", simple.source()), keyed("b", simple.sink())),
                    null,
                    new KeyedLinkDTO("a", "b", "async", "", null, null, "")
                )
            )
        );

        String name = simple.flow().getId() + "-" + simple.sink().getId();
        assertThat(linksOf(simple.source())).containsExactly("out " + name + " async null null null null");
        assertThat(linksOf(simple.sink())).containsExactly("in " + name + " async null null null null");
    }

    @Test
    void aChangedFlowOfAnotherIntegrationIsAccepted() {
        Integration orders = integration("Orders");
        Integration invoices = integration("Invoices");
        SimpleFlow invoice = simpleFlow(invoices);

        save(
            orders,
            changes(
                change(
                    invoice.flow(),
                    List.of(
                        keyed("a", invoice.source()),
                        keyed("b", invoice.sink().getId(), StepType.SINK, "flowlink", null, "transport=async")
                    ),
                    null,
                    sync("a", "b")
                )
            )
        );

        assertThat(found(invoice.sink()).getComponentType()).isEqualTo("flowlink");
        assertThat(found(invoice.flow()).getIntegration().getId()).as("it stays in its Integration").isEqualTo(invoices.getId());
    }

    @Test
    void aDraftSwitchesAutoStartOffAndACompleteFlowLeavesIt() {
        Integration orders = integration("Orders");
        SimpleFlow draft = simpleFlow(orders);
        SimpleFlow complete = simpleFlow(orders);
        SimpleFlow unsaid = simpleFlow(orders);
        callFlow(draft.flow(), complete.flow());
        callFlow(complete.flow(), unsaid.flow());
        Stream.of(draft, complete, unsaid).forEach(simple -> flowRepository.save(simple.flow().autoStart(true)));

        save(orders, changes(asItIs(draft, true), asItIs(complete, false), asItIs(unsaid, null)));

        assertThat(found(draft.flow()).isAutoStart()).isFalse();
        assertThat(found(complete.flow()).isAutoStart()).isTrue();
        assertThat(found(unsaid.flow()).isAutoStart()).as("without draft").isTrue();
    }

    @Test
    void aChangedFlowGetsANewVersionAndAFlowThatOnlyMovedKeepsIt() {
        Integration orders = integration("Orders");
        Instant lastYear = Instant.parse("2025-12-11T10:00:00Z");
        SimpleFlow versioned = simpleFlow(orders);
        SimpleFlow unversioned = simpleFlow(orders);
        SimpleFlow moved = simpleFlow(orders);
        callFlow(versioned.flow(), unversioned.flow());
        callFlow(unversioned.flow(), moved.flow());
        flowRepository.save(versioned.flow().version(3).lastModified(lastYear));
        flowRepository.save(moved.flow().version(3).lastModified(lastYear));
        Instant before = Instant.now().truncatedTo(ChronoUnit.MILLIS);

        save(
            orders,
            new IntegrationCanvasDTO(
                List.of(new FlowPositionDTO(moved.flow().getId(), 400.0, 160.0)),
                List.of(asItIs(versioned, null), asItIs(unversioned, null))
            )
        );

        Flow changed = found(versioned.flow());
        assertThat(changed.getVersion()).isEqualTo(4);
        assertThat(changed.getLastModified()).isAfterOrEqualTo(before);
        Flow first = found(unversioned.flow());
        assertThat(first.getVersion()).as("a Flow without a version").isEqualTo(1);
        assertThat(first.getLastModified()).isAfterOrEqualTo(before);
        Flow onlyMoved = found(moved.flow());
        assertThat(onlyMoved.getVersion()).isEqualTo(3);
        assertThat(onlyMoved.getLastModified()).isEqualTo(lastYear);
        assertPosition(moved.flow(), 400.0, 160.0);
    }

    @Test
    void aChangedFlowThatDoesNotExistOrIsNamedTwiceIsRefusedAsAWhole() {
        Integration orders = integration("Orders");
        SimpleFlow earlier = simpleFlow(orders);

        assertRefusedAsAWhole(orders, earlier, new ChangedFlowDTO(-1L, null, null, null, null), "Flow -1 does not exist.");
        assertRefusedAsAWhole(orders, earlier, toFlowlink(earlier), "Flow " + earlier.flow().getId() + " is changed twice in one save.");
    }

    @Test
    void aStepThatIsNotOfTheFlowIsRefusedAsAWhole() {
        Integration orders = integration("Orders");
        SimpleFlow earlier = simpleFlow(orders);
        SimpleFlow target = simpleFlow(orders);
        SimpleFlow stranger = simpleFlow(orders);
        Flow flow = target.flow();

        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("b", stranger.sink())), null, sync("a", "b")),
            "Flow " + flow.getId() + " has no Step " + stranger.sink().getId() + ".",
            flow,
            stranger.flow()
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source())), List.of(stranger.sink().getId())),
            "Flow " + flow.getId() + " has no Step " + stranger.sink().getId() + " to delete.",
            flow,
            stranger.flow()
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("b", target.sink())), List.of(target.sink().getId()), sync("a", "b")),
            "Flow " + flow.getId() + " both changes and deletes Step " + target.sink().getId() + ".",
            flow
        );
    }

    @Test
    void aMissingOrRepeatedKeyAndAStepWithoutAStepTypeAreRefusedAsAWhole() {
        Integration orders = integration("Orders");
        SimpleFlow earlier = simpleFlow(orders);
        SimpleFlow target = simpleFlow(orders);
        Flow flow = target.flow();
        String prefix = "Flow " + flow.getId();

        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed(null, target.source()))),
            prefix + " has a Step without a key.",
            flow
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("a", target.sink()))),
            prefix + " has two Steps with the key \"a\".",
            flow
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("b", target.sink())), null, sync("x", "b")),
            prefix + " has a Link from \"x\", which is not the key of one of its Steps.",
            flow
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("b", target.sink())), null, sync("a", "x")),
            prefix + " has a Link to \"x\", which is not the key of one of its Steps.",
            flow
        );
        assertRefusedAsAWhole(
            orders,
            earlier,
            change(flow, List.of(keyed("a", target.source()), keyed("b", target.sink().getId(), null, "log", null, null))),
            prefix + " needs a Step type for Step \"b\".",
            flow
        );
    }

    @Test
    void aDeletedFlowGoesWithItsStepsLinksSystemLinesAndOrphanedRouteWhileItsSenderIsSaved() {
        Integration orders = integration("Orders");
        SimpleFlow send = simpleFlow(orders);
        SimpleFlow receive = simpleFlow(orders);
        Step handOver = callFlow(send.flow(), receive.flow());
        Route route = routeRepository.save(new Route().name("receive-orders"));
        receive.source().setRouteId(route.getId().intValue());
        stepRepository.save(receive.source());
        ExternalSystemDTO sap = externalSystemService.create(new ExternalSystemDTO(null, "SAP", null, null));
        save(orders, new IntegrationCanvasDTO(List.of(), null, List.of(placement(sap, line(receive.flow())))));

        // As the canvas sends it: the sender loses its hand-over Sink, and the System is left without the line
        boolean saved = save(
            orders,
            new IntegrationCanvasDTO(
                List.of(new FlowPositionDTO(send.flow().getId(), 400.0, 160.0)),
                List.of(change(send.flow(), List.of(keyed("a", send.source())), List.of(send.sink().getId(), handOver.getId()))),
                List.of(placement(sap)),
                null,
                List.of(receive.flow().getId())
            )
        );

        assertThat(saved).isTrue();
        assertThat(flowRepository.findById(receive.flow().getId())).isEmpty();
        assertThat(stepRepository.findByFlowId(receive.flow().getId())).isEmpty();
        assertThat(linkRepository.findAll())
            .extracting(Link::getName)
            .doesNotContain(receive.flow().getId() + "-" + receive.sink().getId());
        assertThat(routeRepository.findById(route.getId())).isEmpty();
        assertThat(externalSystemService.findPlacements(orders.getId()).orElseThrow())
            .as("the System stays, without the line")
            .singleElement()
            .extracting(ExternalSystemPlacementDTO::lines)
            .isEqualTo(List.of());
        assertThat(stepRepository.findByFlowId(send.flow().getId())).extracting(Step::getId).containsExactly(send.source().getId());
        assertPosition(send.flow(), 400.0, 160.0);
    }

    @Test
    void aDeletedFlowTakesItsSystemLinesAlongWhenTheSystemsAreNotSent() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        ExternalSystemDTO sap = externalSystemService.create(new ExternalSystemDTO(null, "SAP", null, null));
        save(orders, new IntegrationCanvasDTO(List.of(), null, List.of(placement(sap, line(receive)))));

        save(orders, deleting(receive.getId()));

        assertThat(flowRepository.findById(receive.getId())).isEmpty();
        assertThat(externalSystemService.findPlacements(orders.getId()).orElseThrow())
            .as("the System stays, without the line")
            .singleElement()
            .extracting(ExternalSystemPlacementDTO::lines)
            .isEqualTo(List.of());
    }

    @Test
    void aLineToADeletedFlowIsRefusedAndNothingIsDeleted() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        ExternalSystemDTO sap = externalSystemService.create(new ExternalSystemDTO(null, "SAP", null, null));
        IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
            List.of(),
            null,
            List.of(placement(sap, line(receive))),
            null,
            List.of(receive.getId())
        );

        assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("SAP has a line to Flow " + receive.getId() + ", which is not in this Integration.");
        assertThat(flowRepository.findById(receive.getId())).isPresent();
    }

    @Test
    void aFlowOfAnotherIntegrationIsNotDeletedAndNothingIsWritten() {
        Integration orders = integration("Orders");
        SimpleFlow earlier = simpleFlow(orders);
        Flow invoice = flow(integration("Invoices"));
        List<String> before = picture(earlier.flow(), invoice);

        for (Long id : List.of(invoice.getId(), -1L)) {
            IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
                List.of(new FlowPositionDTO(earlier.flow().getId(), 400.0, 160.0)),
                List.of(toFlowlink(earlier)),
                null,
                List.of(new FlowRoleDTO(earlier.flow().getId(), "source")),
                List.of(id)
            );
            assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas))
                .isInstanceOf(ApiRuleException.class)
                .hasMessage("Flow " + id + " is not in this Integration, so it can't be deleted on its canvas.");
        }

        assertThat(picture(earlier.flow(), invoice)).isEqualTo(before);
        assertThat(found(earlier.flow()).getType()).isNull();
    }

    @Test
    void aHandlerFlowIsNotDeletedOnTheCanvas() {
        Integration orders = integration("Orders");
        Long handlerFlowId = integrationService
            .createApi(orders.getId(), new NewApiDTO("Order intake", "/order-intake", null, null))
            .orElseThrow()
            .getId();

        assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), deleting(handlerFlowId)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessageStartingWith("This Flow handles ")
            .hasMessageEndingWith("Delete the Operation instead; its Handler Flow goes with it.");
        assertThat(flowRepository.findById(handlerFlowId)).isPresent();
    }

    @Test
    void aDeletedFlowThatAlsoMovesGetsARoleOrChangesIsRefused() {
        Integration orders = integration("Orders");
        SimpleFlow receive = simpleFlow(orders);
        Long id = receive.flow().getId();
        String message = "Flow " + id + " is deleted, so it can't also move, get a role or change.";
        List<IntegrationCanvasDTO> canvases = List.of(
            new IntegrationCanvasDTO(List.of(new FlowPositionDTO(id, 400.0, 160.0)), null, null, null, List.of(id)),
            new IntegrationCanvasDTO(List.of(), null, null, List.of(new FlowRoleDTO(id, "sink")), List.of(id)),
            new IntegrationCanvasDTO(List.of(), List.of(toFlowlink(receive)), null, null, List.of(id))
        );

        for (IntegrationCanvasDTO canvas : canvases) {
            assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas))
                .isInstanceOf(ApiRuleException.class)
                .hasMessage(message);
        }
        assertThat(flowRepository.findById(id)).isPresent();
    }

    @Test
    void aRunningOrPausedFlowIsNotDeletedOnTheCanvas() throws Exception {
        Integration orders = integration("Orders");
        Flow receive = named(flow(orders), "Receive orders");
        Flow send = named(flow(orders), "Send orders");
        Flow archive = named(flow(orders), "Archive orders");
        IntegrationService service = withRuntime(runtime(Map.of(receive.getId(), "started", send.getId(), "suspended")));

        assertThatThrownBy(() -> service.saveCanvas(orders.getId(), deleting(receive.getId(), send.getId(), archive.getId())))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Stop these Flows first, then delete them: \"Receive orders\" (running), \"Send orders\" (paused).");
        assertThat(flowRepository.findAllByIntegrationId(orders.getId())).hasSize(3);
    }

    @Test
    void anIntegrationThatIsNotOneWholeIsRefusedAndNothingIsWritten() {
        integration("Invoices");
        Integration orders = integration("Orders");
        SimpleFlow receive = simpleFlow(orders);
        Flow send = named(flow(orders), "Send orders");
        ExternalSystemDTO sap = externalSystemService.create(new ExternalSystemDTO(null, "SAP", null, null));
        IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
            List.of(new FlowPositionDTO(receive.flow().getId(), 400.0, 160.0)),
            List.of(toFlowlink(receive)),
            List.of(placement(sap, line(send)))
        );
        List<String> before = picture(receive.flow(), send);

        assertSaveRefused(orders, canvas, "Send orders" + NOT_CONNECTED);
        assertThat(picture(receive.flow(), send)).isEqualTo(before);
        assertThat(externalSystemService.findPlacements(orders.getId()).orElseThrow()).isEmpty();
    }

    @Test
    void theDefaultIntegrationSavesFlowsThatAreNotJoinedAndCamelRouteFlows() {
        noIntegrations();
        Integration standalone = integration("Standalone Flows");
        integration("Orders");
        Flow receive = flow(standalone);
        flow(standalone);
        routeFlow(standalone, "Camel orders");

        assertThat(save(standalone, canvas(new FlowPositionDTO(receive.getId(), 400.0, 160.0)))).isTrue();
        assertPosition(receive, 400.0, 160.0);
    }

    @Test
    void flowsJoinedByACallFlowAQueueOrATopicAreOneWhole() {
        integration("Invoices");
        Integration byCallFlow = integration("By Call Flow");
        Flow called = flow(byCallFlow);
        step(flow(byCallFlow), StepType.SINK, "flowlink", null, "transport=async&targetFlowId=" + called.getId());
        Integration byQueue = integration("By queue");
        Flow queued = flow(byQueue);
        step(flow(byQueue), StepType.ACTION, "queue", null, "targetQueueId=" + queued.getId());
        Integration byTopic = integration("By Topic");
        step(flow(byTopic), StepType.SOURCE, "activemq", "topic:orders", null);
        step(flow(byTopic), StepType.SINK, "activemq", "topic:orders", null);

        for (Integration integration : List.of(byCallFlow, byQueue, byTopic)) {
            assertThat(save(integration, canvas())).as(integration.getName()).isTrue();
        }
    }

    @Test
    void theHandlerFlowsOfOneApiAreOneWholeButAnotherFlowIsNotJoinedToThem() {
        integration("Invoices");
        Integration orders = integration("Orders");
        integrationService.createApi(orders.getId(), new NewApiDTO("Order intake", "/order-intake", null, null));
        Long apiId = apiRepository.findByName("Order intake").orElseThrow().getId();
        apiService.createOperation(
            apiId,
            new ApiOperationDTO(null, null, "GET", "/", null, null, null, null, null, null, null, List.of(), List.of(), null, null, null)
        );

        assertThat(flowRepository.findAllByIntegrationId(orders.getId())).hasSize(2);
        assertThat(save(orders, canvas())).isTrue();
        named(flow(orders), "Archive orders");
        assertSaveRefused(orders, canvas(), "Archive orders" + NOT_CONNECTED);
    }

    @Test
    void aSaveThatTakesTheLastChannelAwayIsRefusedAndOneThatKeepsItIsSaved() {
        integration("Invoices");
        Integration orders = integration("Orders");
        SimpleFlow send = simpleFlow(orders);
        SimpleFlow receive = simpleFlow(orders);
        named(receive.flow(), "Deliver orders");
        Step handOver = callFlow(send.flow(), receive.flow());
        String loose = "Deliver orders" + NOT_CONNECTED;

        ChangedFlowDTO toLog = change(send.flow(), List.of(keyed("h", handOver.getId(), StepType.SINK, "log", null, null)));
        assertRefusedAsAWhole(orders, receive, toLog, loose, send.flow());
        assertRefusedAsAWhole(orders, receive, change(send.flow(), List.of(), List.of(handOver.getId())), loose, send.flow());
        assertThat(save(orders, changes(asItIs(send, null))))
            .as("a Step the change names in neither list stays")
            .isTrue();
    }

    @Test
    void aChannelDrawnInTheSameSaveJoinsTheFlows() {
        integration("Invoices");
        Integration orders = integration("Orders");
        SimpleFlow send = simpleFlow(orders);
        Flow receive = flow(orders);
        String handOver = "transport=sync&targetFlowId=" + receive.getId();

        boolean saved = save(
            orders,
            changes(
                change(
                    send.flow(),
                    List.of(keyed("a", send.source()), keyed("b", send.sink().getId(), StepType.SINK, "flowlink", null, handOver)),
                    null,
                    sync("a", "b")
                )
            )
        );

        assertThat(saved).isTrue();
        assertThat(found(send.sink()).getOptions()).isEqualTo(handOver);
    }

    @Test
    void deletingTheFlowThatIsNotJoinedInTheSameSaveIsSaved() {
        integration("Invoices");
        Integration orders = integration("Orders");
        callFlow(flow(orders), flow(orders));
        Flow loose = flow(orders);

        assertThat(save(orders, deleting(loose.getId()))).isTrue();
        assertThat(flowRepository.findById(loose.getId())).isEmpty();
    }

    @Test
    void aChannelToAFlowOfAnotherIntegrationJoinsNothing() {
        Integration invoices = integration("Invoices");
        Integration orders = integration("Orders");
        Flow invoice = flow(invoices);
        for (String name : List.of("Receive orders", "Send orders", "Archive orders", "Bill orders")) {
            callFlow(named(flow(orders), name), invoice);
        }

        assertSaveRefused(
            orders,
            canvas(),
            "Send orders, Archive orders and Bill orders are not connected to the other Flows of this Integration. " +
                "Draw a Channel to them, or move them to the Default Integration."
        );
    }

    @Test
    void deletingTheSourceBeforeAnActionIsRefusedAndNothingIsWritten() {
        integration("Invoices");
        Integration orders = integration("Orders");
        Flow receive = flowWithRole(orders, "source");
        Flow check = named(flowWithRole(orders, "action"), "Check orders");
        Flow archive = flowWithRole(orders, "sink");
        callFlow(receive, check);
        callFlow(check, archive);
        assertThat(save(orders, canvas())).isTrue();
        List<String> before = picture(receive, check, archive);

        assertSaveRefused(
            orders,
            deleting(receive.getId()),
            "Nothing sends to Check orders: an Action or Sink Flow needs a Flow before it. " +
                "Add a Source Flow before it, or draw a Channel to it."
        );
        assertThat(picture(receive, check, archive)).isEqualTo(before);
        assertThat(
            save(
                orders,
                new IntegrationCanvasDTO(List.of(), null, null, List.of(new FlowRoleDTO(check.getId(), "source")), List.of(receive.getId()))
            )
        )
            .as("the Action becomes the Source in the same save")
            .isTrue();
    }

    @Test
    void aCamelRouteFlowIsRefusedOutsideTheDefaultIntegration() {
        integration("Invoices");
        Integration orders = integration("Orders");
        Flow route = routeFlow(orders, "Camel orders");

        assertSaveRefused(
            orders,
            canvas(),
            "Camel orders is a Camel route Flow, which is a Standalone Flow. Move it to the Default Integration."
        );
        assertThat(save(orders, deleting(route.getId())))
            .as("deleted in the same save")
            .isTrue();
    }

    @Test
    void aNewFlowIsCreatedWithItsStepsLinksRoleEditorTypeAndPosition() {
        Integration orders = integration("Orders");
        Instant before = Instant.now().truncatedTo(ChronoUnit.MILLIS);

        FlowDTO created = create(
            orders.getId(),
            new NewFlowDTO(
                "Deliver orders",
                "mapper",
                "sink",
                400.0,
                160.0,
                List.of(
                    keyed("a", null, StepType.SOURCE, "flowlink", null, "transport=sync"),
                    keyed("b", null, StepType.ACTION, "mapper", null, null),
                    keyed("c", null, StepType.SINK, "log", "hello", "showBody=true")
                ),
                List.of(sync("a", "b"), sync("b", "c"))
            )
        ).orElseThrow();

        assertThat(created.getId()).isNotNull();
        assertThat(created.getSteps()).extracting(StepDTO::getComponentType).containsExactlyInAnyOrder("flowlink", "mapper", "log");
        Flow flow = flowRepository.findById(created.getId()).orElseThrow();
        assertThat(flow.getName()).isEqualTo("Deliver orders");
        assertThat(flow.getIntegration().getId()).isEqualTo(orders.getId());
        assertThat(flow.getEditorType()).isEqualTo("mapper");
        assertThat(flow.getType()).isEqualTo("sink");
        assertPosition(flow, 400.0, 160.0);
        // As the Flow editor starts a new Flow
        assertThat(flow.getVersion()).isEqualTo(1);
        assertThat(flow.getCreated()).isAfterOrEqualTo(before);
        assertThat(flow.getLastModified()).isAfterOrEqualTo(before);
        assertThat(flow.isAutoStart()).isFalse();
        assertThat(flow.isParallelProcessing()).isFalse();
        assertThat(flow.getMaximumRedeliveries()).isZero();
        assertThat(flow.getRedeliveryDelay()).isEqualTo(3000);
        assertThat(flow.getLogLevel()).isEqualTo(LogLevelType.OFF);
        assertThat(flow.getNotes()).isEmpty();
        Step source = stepOf(flow, "flowlink");
        Step mapper = stepOf(flow, "mapper");
        Step sink = stepOf(flow, "log");
        assertThat(source.getStepType()).isEqualTo(StepType.SOURCE);
        assertThat(source.getOptions()).isEqualTo("transport=sync");
        assertThat(sink.getUri()).isEqualTo("hello");
        assertThat(linksOf(source)).containsExactly("out " + flow.getId() + "-" + mapper.getId() + " sync null null null null");
        assertThat(linksOf(sink)).containsExactly("in " + flow.getId() + "-" + sink.getId() + " sync null null null null");
        assertThat(created.getSteps())
            .filteredOn(step -> step.getId().equals(mapper.getId()))
            .singleElement()
            .satisfies(step -> assertThat(step.getLinks()).as("the new Flow comes back with its Links").hasSize(2));
    }

    @Test
    void aNewFlowWithoutAnEditorTypeIsVisualAndNeedsNoRoleOrPosition() {
        FlowDTO created = create(
            integration("Orders").getId(),
            new NewFlowDTO("Take orders", null, null, null, null, List.of(keyed("a", null, StepType.SOURCE, "once", "hello", null)), null)
        ).orElseThrow();

        Flow flow = flowRepository.findById(created.getId()).orElseThrow();
        assertThat(flow.getEditorType()).isEqualTo("visual");
        assertThat(flow.getType()).isNull();
        assertPosition(flow, null, null);
        assertThat(stepRepository.findByFlowId(flow.getId())).extracting(Step::getComponentType).containsExactly("once");
    }

    @Test
    void aNewFlowInAMissingIntegrationIsNotFound() {
        assertThat(create(-1L, newFlow("Take orders", List.of(keyed("a", null, StepType.SOURCE, "once", null, null))))).isEmpty();
        assertThat(flowRepository.findFirstByNameOrderByIdAsc("Take orders")).isEmpty();
    }

    @Test
    void aNewFlowWithABadStepOrLinkLeavesNothingBehind() {
        Integration orders = integration("Orders");
        Step stranger = simpleFlow(orders).sink();
        KeyedStepDTO source = keyed("a", null, StepType.SOURCE, "once", null, null);

        assertNewFlowRefused(
            orders,
            new NewFlowDTO("Take orders", null, null, null, null, List.of(source), List.of(sync("a", "x"))),
            "The new Flow has a Link to \"x\", which is not the key of one of its Steps."
        );
        assertNewFlowRefused(
            orders,
            newFlow("Take orders", List.of(source, keyed("b", stranger))),
            "The new Flow has no Step " + stranger.getId() + "."
        );
        assertNewFlowRefused(
            orders,
            newFlow("Take orders", List.of(source, keyed("b", null, null, "log", null, null))),
            "The new Flow needs a Step type for Step \"b\"."
        );
        assertNewFlowRefused(orders, newFlow("Take orders", List.of(source, source)), "The new Flow has two Steps with the key \"a\".");
    }

    @Test
    void aNewFlowThatBreaksARuleIsRefused() {
        Integration orders = integration("Orders");
        List<KeyedStepDTO> steps = List.of(keyed("a", null, StepType.SOURCE, "once", null, null));
        flow(orders);

        assertNewFlowRefused(orders, newFlow(" ", steps), "The new Flow needs a name.");
        assertNewFlowRefused(
            orders,
            newFlow("Receive orders", steps),
            "There already is a Flow named \"Receive orders\". Choose another name."
        );
        assertNewFlowRefused(
            orders,
            new NewFlowDTO("Take orders", null, "esb", null, null, steps, null),
            "The new Flow needs a role of source, action or sink."
        );
        assertNewFlowRefused(
            orders,
            new NewFlowDTO("Take orders", "script", null, null, null, steps, null),
            "A Flow added on the canvas is a Visual or Mapper Flow. A Script, Camel route or API Flow is made in its editor."
        );
        assertNewFlowRefused(
            orders,
            new NewFlowDTO("Take orders", null, null, 400.0, null, steps, null),
            "The new Flow needs both an x and a y, or neither."
        );
        assertNewFlowRefused(
            orders,
            new NewFlowDTO("Take orders", null, null, Double.NaN, 20.0, steps, null),
            "The new Flow needs finite numbers for its x and y."
        );
    }

    @Test
    void aNewFlowIsStoredAndComparedWithoutTheSpacesAroundItsName() {
        Integration orders = integration("Orders");
        List<KeyedStepDTO> steps = List.of(keyed("a", null, StepType.SOURCE, "once", null, null));

        assertThat(create(orders.getId(), newFlow(" Take orders ", steps)).orElseThrow().getName()).isEqualTo("Take orders");
        assertNewFlowRefused(orders, newFlow("Take orders ", steps), "There already is a Flow named \"Take orders\". Choose another name.");
    }

    private static NewFlowDTO newFlow(String name, List<KeyedStepDTO> steps) {
        return new NewFlowDTO(name, "visual", "source", 10.0, 20.0, steps, List.of());
    }

    // Creates as a request does: from a fresh persistence context, and written to the database before anything is read back
    private Optional<FlowDTO> create(Long integrationId, NewFlowDTO newFlow) {
        entityManager.flush();
        entityManager.clear();
        Optional<FlowDTO> created = integrationService.createFlow(integrationId, newFlow);
        entityManager.flush();
        entityManager.clear();
        return created;
    }

    private void assertNewFlowRefused(Integration integration, NewFlowDTO newFlow, String message) {
        long flows = flowRepository.count();
        long steps = stepRepository.count();

        assertThatThrownBy(() -> integrationService.createFlow(integration.getId(), newFlow))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
        entityManager.flush();
        assertThat(flowRepository.count()).isEqualTo(flows);
        assertThat(stepRepository.count()).isEqualTo(steps);
    }

    // A Flow of one Source and one Sink, joined as the Flow editor saves them
    private record SimpleFlow(Flow flow, Step source, Step sink) {}

    private SimpleFlow simpleFlow(Integration integration) {
        Flow flow = flow(integration);
        Step source = step(flow, StepType.SOURCE, "once");
        Step sink = step(flow, StepType.SINK, "log");
        link(flow, source, sink);
        return new SimpleFlow(flow, source, sink);
    }

    private Step step(Flow flow, StepType type, String componentType) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(componentType + "-uri");
        flow.addStep(step);
        return stepRepository.save(step);
    }

    private Step step(Flow flow, StepType type, String componentType, String uri, String options) {
        Step step = step(flow, type, componentType);
        step.setUri(uri);
        step.setOptions(options);
        return stepRepository.save(step);
    }

    // The Call Flow Sink by which the sender hands over to the receiver, so that the two are joined (ADR 0007)
    private Step callFlow(Flow sender, Flow receiver) {
        return step(sender, StepType.SINK, "flowlink", null, "targetFlowId=" + receiver.getId());
    }

    private void link(Flow flow, Step from, Step to) {
        String name = flow.getId() + "-" + to.getId();
        from.addLink(linkRepository.save(new Link().name(name).bound("out").transport("sync").step(from)));
        to.addLink(linkRepository.save(new Link().name(name).bound("in").transport("sync").step(to)));
    }

    private static KeyedStepDTO keyed(String key, Step step) {
        return keyed(key, step.getId(), step.getStepType(), step.getComponentType(), step.getUri(), step.getOptions());
    }

    private static KeyedStepDTO keyed(String key, Long id, StepType type, String componentType, String uri, String options) {
        StepDTO step = new StepDTO();
        step.setId(id);
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(uri);
        step.setOptions(options);
        return new KeyedStepDTO(key, step);
    }

    private static KeyedLinkDTO sync(String from, String to) {
        return new KeyedLinkDTO(from, to, "sync", null, null, null, null);
    }

    private static ChangedFlowDTO change(Flow flow, List<KeyedStepDTO> steps, List<Long> deletedStepIds, KeyedLinkDTO... links) {
        return new ChangedFlowDTO(flow.getId(), null, steps, deletedStepIds, List.of(links));
    }

    private static ChangedFlowDTO change(Flow flow, List<KeyedStepDTO> steps) {
        return change(flow, steps, null);
    }

    private static ChangedFlowDTO asItIs(SimpleFlow simple, Boolean draft) {
        return new ChangedFlowDTO(
            simple.flow().getId(),
            draft,
            List.of(keyed("a", simple.source()), keyed("b", simple.sink())),
            null,
            List.of(sync("a", "b"))
        );
    }

    // A valid change: the Sink becomes a new Call Flow Sink
    private static ChangedFlowDTO toFlowlink(SimpleFlow simple) {
        return change(
            simple.flow(),
            List.of(keyed("a", simple.source()), keyed("b", null, StepType.SINK, "flowlink", null, "transport=sync")),
            List.of(simple.sink().getId()),
            sync("a", "b")
        );
    }

    private static IntegrationCanvasDTO changes(ChangedFlowDTO... flows) {
        return new IntegrationCanvasDTO(List.of(), List.of(flows));
    }

    private static IntegrationCanvasDTO deleting(Long... flowIds) {
        return new IntegrationCanvasDTO(List.of(), null, null, null, List.of(flowIds));
    }

    private static ExternalSystemPlacementDTO placement(ExternalSystemDTO system, ExternalSystemLineDTO... lines) {
        return new ExternalSystemPlacementDTO(null, system.id(), null, null, null, 10.0, 20.0, List.of(lines));
    }

    private static ExternalSystemLineDTO line(Flow flow) {
        return new ExternalSystemLineDTO(null, flow.getId(), LineDirection.TO_FLOW);
    }

    // Refused as a request is: from a fresh persistence context
    private void assertSaveRefused(Integration integration, IntegrationCanvasDTO canvas, String message) {
        entityManager.flush();
        entityManager.clear();
        assertThatThrownBy(() -> integrationService.saveCanvas(integration.getId(), canvas))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
    }

    // Saves as a request does: from a fresh persistence context, and written to the database before anything is read back
    private boolean save(Integration integration, IntegrationCanvasDTO canvas) {
        entityManager.flush();
        entityManager.clear();
        boolean saved = integrationService.saveCanvas(integration.getId(), canvas);
        entityManager.flush();
        entityManager.clear();
        return saved;
    }

    // A refused save changes nothing: not the Flows at fault, nor a valid change and position before it in the request
    private void assertRefusedAsAWhole(Integration integration, SimpleFlow earlier, ChangedFlowDTO faulty, String message, Flow... others) {
        IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
            List.of(new FlowPositionDTO(earlier.flow().getId(), 400.0, 160.0)),
            List.of(toFlowlink(earlier), faulty)
        );
        Flow[] flows = Stream.concat(Stream.of(earlier.flow()), Arrays.stream(others)).toArray(Flow[]::new);
        List<String> before = picture(flows);

        assertThatThrownBy(() -> integrationService.saveCanvas(integration.getId(), canvas))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
        assertThat(picture(flows)).isEqualTo(before);
    }

    // The Flows with their position, auto-start, version and last-modified date, their Steps and their Links, as the database holds them
    private List<String> picture(Flow... flows) {
        entityManager.flush();
        entityManager.clear();
        return Arrays.stream(flows)
            .map(this::found)
            .flatMap(flow ->
                Stream.concat(
                    Stream.of(
                        flow +
                            " x=" +
                            flow.getCoordinateX() +
                            " y=" +
                            flow.getCoordinateY() +
                            " version=" +
                            flow.getVersion() +
                            " lastModified=" +
                            flow.getLastModified()
                    ),
                    flow
                        .getSteps()
                        .stream()
                        .flatMap(step ->
                            Stream.concat(
                                Stream.of(step.toString()),
                                step
                                    .getLinks()
                                    .stream()
                                    .map(link -> step.getId() + " " + link)
                            )
                        )
                )
            )
            .sorted()
            .toList();
    }

    private Flow found(Flow flow) {
        return flowRepository.findById(flow.getId()).orElseThrow();
    }

    private Step found(Step step) {
        return stepRepository.findById(step.getId()).orElseThrow();
    }

    private Step stepOf(Flow flow, String componentType) {
        return stepRepository
            .findByFlowId(flow.getId())
            .stream()
            .filter(step -> componentType.equals(step.getComponentType()))
            .findFirst()
            .orElseThrow();
    }

    private List<String> linksOf(Step step) {
        return found(step)
            .getLinks()
            .stream()
            .map(link ->
                String.join(
                    " ",
                    link.getBound(),
                    link.getName(),
                    link.getTransport(),
                    link.getPattern(),
                    link.getRule(),
                    link.getLanguage(),
                    link.getExpression()
                )
            )
            .toList();
    }

    private void assertOnlyNameAndDescriptionChange(IntegrationDTO update) {
        IntegrationDTO saved = integrationService.save(update);
        entityManager.flush();
        entityManager.clear();

        assertThat(saved.getStage()).as("the answer has the stored settings").isEqualTo(EnvironmentType.ACCEPTANCE);
        Integration found = integrationRepository.findById(update.getId()).orElseThrow();
        assertThat(found.getName()).isEqualTo(update.getName());
        assertThat(found.getDescription()).isEqualTo(update.getDescription());
        assertThat(integrationRepository.findAll()).allSatisfy(IntegrationServiceIntTest::assertHasTheSettings);
    }

    private static void assertHasTheSettings(Integration integration) {
        assertThat(integration.getType()).isEqualTo(GatewayType.FULL);
        assertThat(integration.getStage()).isEqualTo(EnvironmentType.ACCEPTANCE);
        assertThat(integration.getEnvironmentName()).isEqualTo("Acc1");
        assertThat(integration.getConnectorType()).isEqualTo(ConnectorType.CAMEL);
        assertThat(integration.getDefaultFromComponentType()).isEqualTo("sftp");
        assertThat(integration.getDefaultToComponentType()).isEqualTo("kafka");
        assertThat(integration.getDefaultErrorComponentType()).isEqualTo("log");
    }

    private static IntegrationDTO withoutSettings(Long id, String name, String description) {
        IntegrationDTO integration = new IntegrationDTO();
        integration.setId(id);
        integration.setName(name);
        integration.setDescription(description);
        return integration;
    }

    /** Every Gateway setting differs from {@link #SETTINGS}. */
    private static IntegrationDTO withOtherSettings(Long id, String name, String description) {
        IntegrationDTO integration = withoutSettings(id, name, description);
        integration.setType(GatewayType.BROKER);
        integration.setStage(EnvironmentType.PRODUCTION);
        integration.setEnvironmentName("Prod1");
        integration.setConnectorType(ConnectorType.CURL);
        integration.setDefaultFromComponentType("http");
        integration.setDefaultToComponentType("http");
        integration.setDefaultErrorComponentType("http");
        return integration;
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private DataMapping mapper(Integration integration) {
        DataMapping mapper = new DataMapping();
        mapper.setName("Order to invoice");
        mapper.setSourceMimeType("application/json");
        mapper.setTargetMimeType("application/json");
        mapper.setMode("visual");
        mapper.setMappingIr("{}");
        mapper.setIntegration(integration);
        return dataMappingRepository.save(mapper);
    }

    private Script script(Integration integration) {
        Script script = new Script();
        script.setName("Add a total");
        script.setLanguage("groovy");
        script.setContent("body");
        script.setIntegration(integration);
        return scriptRepository.save(script);
    }

    private EnvironmentVariables variable(Integration integration) {
        EnvironmentVariables variable = new EnvironmentVariables();
        variable.setKey("orders.dir");
        variable.setValue("/orders");
        variable.setIntegration(integration);
        return environmentVariablesRepository.save(variable);
    }

    private Flow flow(Integration integration) {
        Flow flow = new Flow();
        flow.setName("Receive orders");
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flowRepository.save(flow);
    }

    private Flow routeFlow(Integration integration, String name) {
        Flow flow = flow(integration);
        flow.setEditorType("route");
        return named(flow, name);
    }

    private Flow named(Flow flow, String name) {
        flow.setName(name);
        return flowRepository.saveAndFlush(flow);
    }

    // The service as the context builds it, but asking this runtime whether its Flows run
    private IntegrationService withRuntime(IntegrationRuntime runtime) {
        return new IntegrationServiceImpl(
            integrationRepository,
            integrationMapper,
            flowRepository,
            stepRepository,
            stepMapper,
            linkRepository,
            externalSystemService,
            flowMapper,
            entityManager,
            apiService,
            handlerFlows,
            apiRepository,
            flowService,
            runtime,
            dataMappingRepository,
            scriptRepository,
            environmentVariablesRepository
        );
    }

    // A runtime that reports the status given for a Flow, and any other Flow as stopped
    private static IntegrationRuntime runtime(Map<Long, String> statuses) throws Exception {
        org.assimbly.integration.Integration integration = mock(org.assimbly.integration.Integration.class);
        when(integration.getFlowStatus(anyString())).thenAnswer(call ->
            statuses.getOrDefault(Long.valueOf(call.<String>getArgument(0)), "stopped")
        );
        IntegrationRuntime runtime = mock(IntegrationRuntime.class);
        when(runtime.getIntegration()).thenReturn(integration);
        return runtime;
    }

    private Flow flowWithRole(Integration integration, String role) {
        Flow flow = flow(integration);
        flow.setType(role);
        return flowRepository.saveAndFlush(flow);
    }

    private Flow placedFlow(Integration integration, Double x, Double y) {
        Flow flow = flow(integration);
        flow.setCoordinateX(x);
        flow.setCoordinateY(y);
        return flowRepository.saveAndFlush(flow);
    }

    // Without changed Flows, as a canvas that only moves Flows sends it
    private static IntegrationCanvasDTO canvas(FlowPositionDTO... positions) {
        return new IntegrationCanvasDTO(List.of(positions), null);
    }

    private void assertPosition(Flow flow, Double x, Double y) {
        Flow found = flowRepository.findById(flow.getId()).orElseThrow();
        assertThat(found.getCoordinateX()).as("x of Flow %s", flow.getId()).isEqualTo(x);
        assertThat(found.getCoordinateY()).as("y of Flow %s", flow.getId()).isEqualTo(y);
    }

    // The test database may hold the Integration first start creates, with its example Flow; this transaction rolls back
    private void noIntegrations() {
        flowRepository.deleteAll();
        integrationRepository.deleteAll();
        integrationRepository.flush();
        assertThat(integrationRepository.count()).as("a new Gateway has no Integration").isZero();
    }
}
