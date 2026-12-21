package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * A Camel route Flow may be saved in and moved to any Integration; on the canvas it stays read-only (ADR 0006).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class CamelRouteFlowSaveIntTest {

    @Autowired
    private FlowService flowService;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private IntegrationRepository integrationRepository;

    private Integration standalone;

    private Integration orders;

    @BeforeEach
    void createIntegrations() {
        standalone = integrationRepository.findFirstByOrderByIdAsc().orElseGet(() -> integration("Standalone Flows"));
        orders = integration("Orders");
    }

    @Test
    void aNewCamelRouteFlowIsSavedInAnyIntegration() {
        FlowDTO saved = flowService.save(newFlow("route", orders.getId()));

        assertThat(saved.getIntegrationId()).isEqualTo(orders.getId());
        assertThat(flowRepository.findFirstByNameOrderByIdAsc("Camel orders")).isPresent();
    }

    @Test
    void movingACamelRouteFlowOutOfTheDefaultIntegrationIsSaved() {
        FlowDTO moved = flowService.findOne(stored("route", standalone).getId()).orElseThrow();
        moved.setIntegrationId(orders.getId());

        FlowDTO saved = flowService.save(moved);

        assertThat(saved.getIntegrationId()).isEqualTo(orders.getId());
    }

    @Test
    void aCamelRouteFlowIsMovedToTheDefaultIntegration() {
        FlowDTO moved = flowService.findOne(stored("route", orders).getId()).orElseThrow();
        moved.setIntegrationId(standalone.getId());

        assertThat(flowService.save(moved).getIntegrationId()).isEqualTo(standalone.getId());
    }

    @Test
    void aNewCamelRouteFlowInTheDefaultIntegrationIsSaved() {
        assertThat(flowService.save(newFlow("route", standalone.getId())).getIntegrationId()).isEqualTo(standalone.getId());
    }

    @Test
    void aCamelRouteFlowWithoutAnIntegrationIsSavedAsBefore() {
        assertThat(flowService.save(newFlow("route", null)).getId()).isNotNull();
    }

    @ParameterizedTest
    @CsvSource({ "visual", "mapper", "script", "api" })
    void aFlowOfAnotherEditorTypeIsSavedInAnyIntegration(String editorType) {
        assertThat(flowService.save(newFlow(editorType, orders.getId())).getIntegrationId()).isEqualTo(orders.getId());
    }

    private static FlowDTO newFlow(String editorType, Long integrationId) {
        FlowDTO flow = new FlowDTO();
        flow.setName("Camel orders");
        flow.setEditorType(editorType);
        flow.setIntegrationId(integrationId);
        return flow;
    }

    private Flow stored(String editorType, Integration integration) {
        Flow flow = new Flow();
        flow.setName("Camel orders");
        flow.setEditorType(editorType);
        flow.setIntegration(integration);
        return flowRepository.saveAndFlush(flow);
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }
}
