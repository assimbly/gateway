package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.dto.StepUseDTO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * The uses of a Component, read from the Steps: each Step with its Flow and Integration, under its stored Component or
 * else the one in its path (docs/specs/steps.md, seam A). Other Steps may be in the database, so only these are asserted.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class StepServiceIntTest {

    @Autowired
    private StepService stepService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Test
    void aFileStepIsReportedWithItsFlowAndIntegration() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders, "Receive orders");
        Step file = step(receive, "Read orders", StepType.SOURCE, "file", "orders/in", "autoCreate=true&delay=5000");
        Step watch = step(receive, "Watch orders", StepType.SOURCE, "filewatch", "orders/in", null);
        Step sftp = step(flow(orders, "Archive"), "Upload", StepType.SINK, null, "sftp:host/dir", null);

        List<StepUseDTO> uses = stepService.findUses("file");

        assertThat(uses).contains(
            new StepUseDTO(
                file.getId(),
                "Read orders",
                StepType.SOURCE,
                "file",
                "orders/in",
                "autoCreate=true&delay=5000",
                receive.getId(),
                "Receive orders",
                orders.getId(),
                "Orders"
            )
        );
        assertThat(uses).allSatisfy(use -> assertThat(use.component()).isEqualTo("file"));
        assertThat(uses)
            .extracting(StepUseDTO::id)
            .as("a Component whose name starts with file, and another Component")
            .doesNotContain(watch.getId(), sftp.getId());
    }

    @Test
    void aStepWithItsComponentInItsPathIsFound() {
        Integration orders = integration("Orders");
        Flow archive = flow(orders, "Archive");
        Step sftp = step(archive, "Upload", StepType.SINK, null, "sftp:host/dir", null);
        Step file = step(archive, "Keep a copy", StepType.SINK, "file", "orders/archive", null);

        List<StepUseDTO> uses = stepService.findUses("sftp");

        assertThat(uses).contains(
            new StepUseDTO(
                sftp.getId(),
                "Upload",
                StepType.SINK,
                "sftp",
                "sftp:host/dir",
                null,
                archive.getId(),
                "Archive",
                orders.getId(),
                "Orders"
            )
        );
        assertThat(uses).extracting(StepUseDTO::id).doesNotContain(file.getId());
    }

    @Test
    void withoutAComponentEveryStepInAFlowIsReportedInOrder() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders, "Receive orders");
        Step file = step(receive, "Read orders", StepType.SOURCE, "file", "orders/in", null);
        Step log = step(receive, "Log", StepType.SINK, " ", "log:orders", null);
        Step sftp = step(flow(orders, "Archive"), "Upload", StepType.SINK, null, "sftp:host/dir", null);
        Step loose = step(flow(null, "No Integration"), "Wait", StepType.ACTION, "delay", "1000", null);
        Step orphan = step(null, "Orphan", StepType.SINK, "file", "orders/out", null);
        Set<Long> ours = Set.of(file.getId(), log.getId(), sftp.getId(), loose.getId(), orphan.getId());

        for (String none : new String[] { null, "", " " }) {
            List<StepUseDTO> uses = stepService
                .findUses(none)
                .stream()
                .filter(use -> ours.contains(use.id()))
                .toList();

            assertThat(uses)
                .extracting(StepUseDTO::id)
                .as("by Integration name (none last), Flow name and id, without the Step that is in no Flow")
                .containsExactly(sftp.getId(), file.getId(), log.getId(), loose.getId());
            assertThat(uses)
                .extracting(StepUseDTO::component)
                .as("a blank stored Component is read from the path")
                .containsExactly("sftp", "file", "log", "delay");
            assertThat(uses.get(3).integrationId()).isNull();
            assertThat(uses.get(3).integrationName()).isNull();
        }
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private Flow flow(Integration integration, String name) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flowRepository.save(flow);
    }

    // Not added to the Flow's Steps, as saving it changes its hash code; the uses are read by query
    private Step step(Flow flow, String name, StepType type, String componentType, String uri, String options) {
        Step step = new Step();
        step.setName(name);
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(uri);
        step.setOptions(options);
        step.setFlow(flow);
        return stepRepository.saveAndFlush(step);
    }
}
