package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * A Camel route Flow is a Standalone Flow, so a Flow save puts one only in the Default Integration. One that already
 * sits in another Integration is still saved there (ADR 0007).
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

    private String refused;

    @BeforeEach
    void createIntegrations() {
        standalone = integrationRepository.findFirstByOrderByIdAsc().orElseGet(() -> integration("Standalone Flows"));
        orders = integration("Orders");
        refused = "A Camel route Flow is a Standalone Flow: it can only be in the Default Integration, \"" + standalone.getName() + "\".";
    }

    @Test
    void aNewCamelRouteFlowOutsideTheDefaultIntegrationIsRefused() {
        assertThatThrownBy(() -> flowService.save(newFlow("route", orders.getId())))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(refused);
        assertThat(flowRepository.findFirstByNameOrderByIdAsc("Camel orders")).isEmpty();
    }

    @Test
    void aCamelRouteFlowWithAnIdThatIsNotStoredIsANewOne() {
        FlowDTO flow = newFlow("route", orders.getId());
        flow.setId(Long.MAX_VALUE);

        assertThatThrownBy(() -> flowService.save(flow))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(refused);
    }

    @Test
    void movingACamelRouteFlowOutOfTheDefaultIntegrationIsRefused() {
        FlowDTO moved = flowService.findOne(stored("route", standalone).getId()).orElseThrow();
        moved.setIntegrationId(orders.getId());

        assertThatThrownBy(() -> flowService.save(moved))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(refused);
        assertThat(flowRepository.findById(moved.getId()).orElseThrow().getIntegration().getId()).isEqualTo(standalone.getId());
    }

    @Test
    void aFlowInAnotherIntegrationDoesNotBecomeACamelRouteFlow() {
        FlowDTO changed = flowService.findOne(stored("visual", orders).getId()).orElseThrow();
        changed.setEditorType("route");

        assertThatThrownBy(() -> flowService.save(changed))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(refused);
    }

    @Test
    void aCamelRouteFlowThatAlreadySitsInAnotherIntegrationIsStillSavedThere() {
        FlowDTO flow = flowService.findOne(stored("route", orders).getId()).orElseThrow();
        flow.setNotes("still flagged, not refused");

        FlowDTO saved = flowService.save(flow);

        assertThat(saved.getIntegrationId()).isEqualTo(orders.getId());
        assertThat(saved.getNotes()).isEqualTo("still flagged, not refused");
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
