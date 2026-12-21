package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Route;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.FlowAlertsPageDTO;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.IntegrationActionResultDTO;
import org.assimbly.gateway.service.dto.IntegrationRuntimeDTO;
import org.assimbly.gateway.service.mapper.FlowMapper;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import tools.jackson.databind.ObjectMapper;

class IntegrationRuntimeServiceTest {

    private IntegrationRepository integrationRepository;
    private FlowRepository flowRepository;
    private RouteRepository routeRepository;
    private FlowMapper flowMapper;
    private IntegrationRuntime integrationRuntime;
    private org.assimbly.integration.Integration runtime;
    private FlowAlertLogService flowAlertLogService;
    private Export confExport;
    private IntegrationRuntimeService service;

    @BeforeEach
    void setUp() throws Exception {
        integrationRepository = mock(IntegrationRepository.class);
        flowRepository = mock(FlowRepository.class);
        routeRepository = mock(RouteRepository.class);
        flowMapper = mock(FlowMapper.class);
        integrationRuntime = mock(IntegrationRuntime.class);
        runtime = mock(org.assimbly.integration.Integration.class);
        flowAlertLogService = mock(FlowAlertLogService.class);
        confExport = mock(Export.class);
        when(integrationRuntime.getIntegration()).thenReturn(runtime);
        when(flowMapper.toDto(any(Flow.class))).thenAnswer(inv -> {
            Flow f = inv.getArgument(0);
            FlowDTO dto = new FlowDTO();
            dto.setId(f.getId());
            dto.setName(f.getName());
            dto.setEditorType(f.getEditorType());
            return dto;
        });
        FlowAlertsPageDTO emptyAlerts = new FlowAlertsPageDTO();
        emptyAlerts.setTotal(0);
        when(flowAlertLogService.page(anyLong(), eq(0), eq(0))).thenReturn(emptyAlerts);
        when(confExport.convertDBToFlowConfiguration(anyLong(), anyString(), eq(true))).thenReturn("<dil/>");

        service = new IntegrationRuntimeService(
            integrationRepository,
            flowRepository,
            routeRepository,
            flowMapper,
            integrationRuntime,
            flowAlertLogService,
            confExport,
            new ObjectMapper()
        );
    }

    @Test
    void allRuntimesAggregatesStatusesAndAlertsPerIntegration() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Integration i2 = new Integration();
        i2.setId(2L);
        Flow f1 = flow(10L, "Receive", i1);
        Flow f2 = flow(20L, "Send", i2);
        when(integrationRepository.findAll()).thenReturn(List.of(i1, i2));
        when(flowRepository.findAll()).thenReturn(List.of(f1, f2));
        when(runtime.getFlowStatus("10")).thenReturn("started");
        when(runtime.getFlowStatus("20")).thenReturn("stopped");
        FlowAlertsPageDTO alerts = new FlowAlertsPageDTO();
        alerts.setTotal(3);
        when(flowAlertLogService.page(10L, 0, 0)).thenReturn(alerts);

        List<IntegrationRuntimeDTO> runtimes = service.allRuntimes();

        assertThat(runtimes).hasSize(2);
        assertThat(runtimes.get(0).integrationId()).isEqualTo(1L);
        assertThat(runtimes.get(0).flows()).hasSize(1);
        assertThat(runtimes.get(0).flows().get(0).status()).isEqualTo("started");
        assertThat(runtimes.get(0).flows().get(0).alerts()).isEqualTo(3);
        assertThat(runtimes.get(1).integrationId()).isEqualTo(2L);
        assertThat(runtimes.get(1).flows().get(0).status()).isEqualTo("stopped");
    }

    @Test
    void startsReceiversBeforeSendersAndStopsInReverseOrder() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Flow sender = flow(1L, "Sender", i1);
        Step callStep = new Step().stepType(StepType.SINK).componentType("flowlink").options("targetFlowId=2");
        sender.setSteps(Set.of(callStep));
        Flow receiver = flow(2L, "Receiver", i1);
        when(integrationRepository.existsById(1L)).thenReturn(true);
        when(flowRepository.findAllByIntegrationId(1L)).thenReturn(List.of(sender, receiver));
        when(runtime.getFlowStatus(anyString())).thenReturn("stopped");
        when(runtime.startFlow(anyString(), anyLong())).thenReturn("{\"flow\":{\"event\":\"started\"}}");

        IntegrationActionResultDTO started = service.runAction(1L, "start", List.of()).orElseThrow();

        assertThat(started.done()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(2L, 1L);
        assertThat(started.failed()).isEmpty();
        InOrder order = inOrder(runtime);
        order.verify(runtime).startFlow("2", 3000L);
        order.verify(runtime).startFlow("1", 3000L);

        when(runtime.getFlowStatus(anyString())).thenReturn("started");
        when(runtime.stopFlow(anyString(), anyLong())).thenReturn("{\"flow\":{\"event\":\"stopped\"}}");

        IntegrationActionResultDTO stopped = service.runAction(1L, "stop", List.of()).orElseThrow();

        assertThat(stopped.done()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(1L, 2L);
        InOrder stopOrder = inOrder(runtime);
        stopOrder.verify(runtime).stopFlow("1", 3000L);
        stopOrder.verify(runtime).stopFlow("2", 3000L);
    }

    @Test
    void skipsAllOnStartWhenDraftFlowsArePresent() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Flow f1 = flow(1L, "Ready", i1);
        Flow f2 = flow(2L, "Unfinished", i1);
        when(integrationRepository.existsById(1L)).thenReturn(true);
        when(flowRepository.findAllByIntegrationId(1L)).thenReturn(List.of(f1, f2));

        IntegrationActionResultDTO result = service.runAction(1L, "start", List.of(2L)).orElseThrow();

        assertThat(result.done()).isEmpty();
        assertThat(result.failed()).isEmpty();
        assertThat(result.skipped()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(2L);
        verify(runtime, never()).startFlow(anyString(), anyLong());
    }

    @Test
    void recordsAlertAndContinuesWhenOneFlowFails() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Flow f1 = flow(1L, "Broken", i1);
        Flow f2 = flow(2L, "Healthy", i1);
        when(integrationRepository.existsById(1L)).thenReturn(true);
        when(flowRepository.findAllByIntegrationId(1L)).thenReturn(List.of(f1, f2));
        when(runtime.getFlowStatus(anyString())).thenReturn("stopped");
        when(runtime.startFlow("1", 3000L)).thenReturn(
            "{\"flow\":{\"status\":\"failed\",\"steps\":[{\"status\":\"error\",\"uri\":\"sjms:in\",\"message\":\"Connection refused\"}]}}"
        );
        when(runtime.startFlow("2", 3000L)).thenReturn("{\"flow\":{\"event\":\"started\"}}");

        IntegrationActionResultDTO result = service.runAction(1L, "start", List.of()).orElseThrow();

        assertThat(result.failed()).hasSize(1);
        assertThat(result.failed().get(0).id()).isEqualTo(1L);
        assertThat(result.failed().get(0).reason()).isEqualTo("Connection refused");
        assertThat(result.done()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(2L);
        verify(flowAlertLogService).add(eq(1L), eq(List.of("Failed to start [sjms:in]: Connection refused")));
    }

    @Test
    void restartsRunningOutdatedFlowOnStartAndAppliesTraceCollector() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Flow outdated = flow(1L, "Outdated", i1);
        outdated.setLogLevel(LogLevelType.TRACE);
        outdated.setLastModified(Instant.now().minusSeconds(60));
        when(integrationRepository.existsById(1L)).thenReturn(true);
        when(flowRepository.findAllByIntegrationId(1L)).thenReturn(List.of(outdated));
        when(runtime.getFlowStatus("1")).thenReturn("started");
        when(runtime.getFlowStats(eq("1"), anyBoolean(), anyBoolean(), anyBoolean(), anyString())).thenReturn(
            "{\"flow\":{\"uptimeMillis\":3600000}}"
        );
        when(runtime.restartFlow("1", 3000L)).thenReturn("{\"flow\":{\"event\":\"restarted\"}}");

        IntegrationActionResultDTO result = service.runAction(1L, "start", List.of()).orElseThrow();

        assertThat(result.done()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(1L);
        verify(runtime).addCollectorConfiguration(eq("1"), anyString(), anyString());
        verify(runtime).restartFlow("1", 3000L);
    }

    @Test
    void readsRouteXmlWhenOrderingCamelRouteFlows() throws Exception {
        Integration i1 = new Integration();
        i1.setId(1L);
        Flow routeFlow = flow(1L, "RouteFlow", i1);
        routeFlow.setEditorType("route");
        routeFlow.setSteps(Set.of(new Step().stepType(StepType.ROUTE).routeId(99)));
        Flow receiver = flow(2L, "Receiver", i1);
        Route route = new Route().content("<route><from uri=\"timer:x\"/><to uri=\"sync:2\"/></route>");
        route.setId(99L);

        when(integrationRepository.existsById(1L)).thenReturn(true);
        when(flowRepository.findAllByIntegrationId(1L)).thenReturn(List.of(routeFlow, receiver));
        when(routeRepository.findAllById(Set.of(99L))).thenReturn(List.of(route));
        when(runtime.getFlowStatus(anyString())).thenReturn("stopped");
        when(runtime.startFlow(anyString(), anyLong())).thenReturn("{\"flow\":{\"event\":\"started\"}}");

        IntegrationActionResultDTO result = service.runAction(1L, "start", List.of()).orElseThrow();

        assertThat(result.done()).extracting(IntegrationActionResultDTO.FlowOutcome::id).containsExactly(2L, 1L);
    }

    @Test
    void rejectsUnknownActionAndReturnsEmptyForMissingIntegration() {
        assertThatThrownBy(() -> service.runAction(1L, "destroy", List.of())).isInstanceOf(ApiRuleException.class);
        when(integrationRepository.existsById(99L)).thenReturn(false);
        assertThat(service.runtime(99L)).isEmpty();
        assertThat(service.runAction(99L, "start", List.of())).isEmpty();
    }

    private static Flow flow(Long id, String name, Integration integration) {
        Flow flow = new Flow();
        flow.setId(id);
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flow;
    }
}
