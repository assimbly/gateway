package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.List;
import java.util.stream.Stream;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Route;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/** A Channel still reaches its receiving Flow when an import gives that Flow another id than it has in the file. */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ChannelImportDilIntTest {

    @Autowired
    private Import dilImport;

    @Autowired
    private Export dilExport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private RouteRepository routeRepository;

    @Autowired
    private EntityManager entityManager;

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("channel-import");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void theStepsOfASenderPointAtTheNewReceiver() throws Exception {
        Long receiver = flow("Receiver", step(StepType.SOURCE, "flowlink", "transport=sync"));
        Long elsewhere = receiver + 100_000;
        flow(
            "Sender",
            step(StepType.SOURCE, "flowlink", "transport=sync"),
            step(StepType.ACTION, "flowlink", "transport=sync&targetFlowId=" + receiver + "&exchangePattern=InOut"),
            step(StepType.ACTION, "queue", "targetQueueId=" + receiver + "&requestTimeout=" + receiver),
            step(StepType.SINK, "flowlink-async", "transport=async&exchangePattern=InOnly&targetFlowId=" + receiver),
            step(StepType.SINK, "flowlink", "transport=sync&exchangePattern=InOnly&targetFlowId=" + elsewhere)
        );

        importAfterDeleting("Receiver", "Sender");

        Long imported = id("Receiver");
        assertThat(imported).isNotEqualTo(receiver);
        assertThat(options("Sender")).containsExactlyInAnyOrder(
            List.of("transport=sync"),
            List.of("exchangePattern=InOut", "targetFlowId=" + imported, "transport=sync"),
            List.of("requestTimeout=" + receiver, "targetQueueId=" + imported),
            List.of("exchangePattern=InOnly", "targetFlowId=" + imported, "transport=async"),
            // Not in the file, so a Flow of another Integration
            List.of("exchangePattern=InOnly", "targetFlowId=" + elsewhere, "transport=sync")
        );
    }

    @Test
    void aNewIdThatIsAnotherFlowsIdInTheFileIsNotReplacedAgain() throws Exception {
        Long first = flow("First", step(StepType.SOURCE, "flowlink", "transport=sync"));
        Long second = flow("Second", step(StepType.SOURCE, "flowlink", "transport=sync"));
        flow(
            "Sender",
            step(StepType.SINK, "flowlink", "exchangePattern=InOnly&targetFlowId=" + first),
            step(StepType.SINK, "queue", "targetQueueId=" + second)
        );
        // As from another Gateway, where these two Flows have each other's ids
        String file = backup()
            .replace("<name>First</name>", "<name>tmp</name>")
            .replace("<name>Second</name>", "<name>First</name>")
            .replace("<name>tmp</name>", "<name>Second</name>");

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", file);
        writeAndForget();

        assertThat(id("First")).isEqualTo(first);
        assertThat(options("Sender")).containsExactlyInAnyOrder(
            List.of("exchangePattern=InOnly", "targetFlowId=" + second),
            List.of("targetQueueId=" + first)
        );
    }

    @Test
    void aCamelRoutePointsAtTheNewFlows() throws Exception {
        Long receiver = flow("Receiver", step(StepType.SOURCE, "flowlink", "transport=sync"));
        Long route = routeFlow(
            "Route",
            "sync:OWN",
            Stream.of(
                "sync:%s?exchangePattern=InOut",
                "async://%s?size=10000",
                "activemq:%s",
                "activemq:queue:%s",
                "activemq:topic:%s",
                "log:%s",
                "sync:%s1"
            )
                .map(uri -> uri.formatted(receiver))
                .toArray(String[]::new)
        );

        importAfterDeleting("Receiver", "Route");

        Long newReceiver = id("Receiver");
        Long newRoute = id("Route");
        assertThat(newRoute).isNotEqualTo(route);
        assertThat(routeXml("Route")).contains(
            "\"sync:" + newRoute + "\"",
            "\"sync:" + newReceiver + "?exchangePattern=InOut\"",
            "\"async://" + newReceiver + "?size=10000\"",
            "\"activemq:" + newReceiver + "\"",
            "\"activemq:queue:" + newReceiver + "\"",
            "\"activemq:topic:" + receiver + "\"",
            "\"log:" + receiver + "\"",
            "\"sync:" + receiver + "1\""
        );
    }

    @Test
    void aCamelRouteImportedAsACopyReceivesUnderItsOwnId() throws Exception {
        Long route = routeFlow("Route", "sync:OWN", "log:a");
        String file = dilExport.convertDBToFlowConfiguration(route, "application/xml", false);

        dilImport.importFlow(integration.getId(), "application/xml", file, true);
        writeAndForget();

        assertThat(routeXml("Route-2")).contains("\"sync:" + id("Route-2") + "\"");
        assertThat(routeXml("Route")).contains("\"sync:" + route + "\"");
    }

    /** Imports a backup of the Integration once these Flows are gone, as on another Gateway. */
    private void importAfterDeleting(String... names) throws Exception {
        String file = backup();
        for (String name : names) {
            flowRepository.delete(flowRepository.findByName(name).orElseThrow());
        }
        writeAndForget();

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", file);
        writeAndForget();
    }

    private String backup() throws Exception {
        return dilExport.convertDBToConfiguration(integration.getId(), "application/xml", false);
    }

    private Long flow(String name, Step... steps) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setNotes("");
        flow.setAutoStart(false);
        flow.setParallelProcessing(true);
        flow.setMaximumRedeliveries(0);
        flow.setRedeliveryDelay(3000);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setVersion(1);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        flow.setIntegration(integration);
        Long id = flowRepository.save(flow).getId();
        for (Step step : steps) {
            step.setFlow(flow);
            stepRepository.save(step);
        }
        writeAndForget();
        return id;
    }

    private static Step step(StepType type, String component, String options) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(component);
        step.setOptions(options);
        return step;
    }

    /** A Camel route Flow of one Route; OWN in {@code from} stands for the Flow's own id. */
    private Long routeFlow(String name, String from, String... to) {
        Long id = flow(name, step(StepType.ROUTE, "", null));
        StringBuilder xml = new StringBuilder("<route id=\"r\"><from uri=\"" + from.replace("OWN", id.toString()) + "\"/>");
        for (String uri : to) {
            xml.append("<to uri=\"").append(uri).append("\"/>");
        }
        Route route = new Route();
        route.setName(name);
        route.setType("xml");
        route.setContent(xml.append("</route>").toString());
        Long routeId = routeRepository.save(route).getId();
        stepRepository.findByFlowId(id).iterator().next().setRouteId(routeId.intValue());
        writeAndForget();
        return id;
    }

    private String routeXml(String flowName) {
        Step step = stepRepository.findByFlowId(id(flowName)).iterator().next();
        return routeRepository.findById(step.getRouteId().longValue()).orElseThrow().getContent();
    }

    /** The options of each Step, sorted, as the import doesn't keep their order. */
    private List<List<String>> options(String flowName) {
        return stepRepository
            .findByFlowId(id(flowName))
            .stream()
            .map(step -> Stream.of(step.getOptions().split("&")).sorted().toList())
            .toList();
    }

    private Long id(String flowName) {
        return flowRepository.findByName(flowName).orElseThrow().getId();
    }

    /** Makes the next read come from the database. */
    private void writeAndForget() {
        entityManager.flush();
        entityManager.clear();
    }
}
