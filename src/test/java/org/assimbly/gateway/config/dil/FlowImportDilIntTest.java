package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManager;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * An import gives a Flow exactly the Steps and Links of the file, with their own component names, also when it replaces
 * a Flow that had others. Every Flow is read back from the database.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class FlowImportDilIntTest {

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
    private LinkRepository linkRepository;

    @Autowired
    private EntityManager entityManager;

    private Long integrationId;

    @BeforeEach
    void createIntegration() {
        Integration integration = new Integration();
        integration.setName("flow-import");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integrationId = integrationRepository.save(integration).getId();
    }

    @ParameterizedTest
    @CsvSource({
        "aws2-s3:orders, aws2-s3",
        "AWS2-S3:orders, aws2-s3",
        "atmosphere-websocket:chat, atmosphere-websocket",
        // Not the jsonvalidator, which is another component
        "json-validator:order.json, json-validator",
    })
    void aComponentKeepsTheHyphensInItsName(String uri, String componentType) throws Exception {
        Flow flow = importFlow("Hyphens", "source " + uri);

        assertThat(flow.getSteps()).extracting(Step::getComponentType).containsExactly(componentType);
    }

    @Test
    void anAsyncHandOverSurvivesABackup() throws Exception {
        Long receiver = importFlow("Receiver", "source once:r", "sink log:r").getId();
        Long sender = importFlow("Sender", "source once:s", "action log:s", "sink log:t").getId();
        String target = "targetFlowId=" + receiver;
        makeAsync(receiver, StepType.SOURCE, "transport=async&concurrentConsumers=2");
        makeAsync(sender, StepType.ACTION, "transport=async&" + target + "&exchangePattern=InOut&requestTimeout=3000");
        makeAsync(sender, StepType.SINK, "transport=async&" + target + "&exchangePattern=InOnly");
        String backup = dilExport.convertDBToConfiguration(integrationId, "application/xml", false);

        dilImport.convertConfigurationToDB(integrationId, "application/xml", backup);
        writeAndForget();

        assertAsync(receiver, StepType.SOURCE, "transport=async", "concurrentConsumers=2");
        assertAsync(sender, StepType.ACTION, "transport=async", target, "exchangePattern=InOut", "requestTimeout=3000");
        assertAsync(sender, StepType.SINK, "transport=async", target, "exchangePattern=InOnly");
    }

    @Test
    void aFileWithMoreStepsReplacesAFlow() throws Exception {
        assertReplaced(
            List.of("source timer:old", "sink log:old"),
            List.of("source timer:a", "action log:b", "action log:c", "sink log:d")
        );
    }

    @Test
    void aFileWithFewerStepsReplacesAFlow() throws Exception {
        assertReplaced(
            List.of("source timer:old", "action log:old1", "action log:old2", "sink log:old3"),
            List.of("source timer:a", "sink log:b")
        );
    }

    @Test
    void aFileWithAsManyStepsOfOtherTypesReplacesAFlow() throws Exception {
        assertReplaced(
            List.of("source timer:a", "action log:b", "sink log:c"),
            // Not a Script language, so it stays a script Step (ScriptStepDilImportIntTest has the others)
            List.of("action log:c", "source timer:a", "script ruby:b")
        );
    }

    @Test
    void theSameBackupTwiceGivesTheSameFlow() throws Exception {
        String backup = fixture("content-router.xml");
        dilImport.convertConfigurationToDB(integrationId, "application/xml", backup);
        writeAndForget();
        Flow first = flow("ContentRouterFlow");
        assertThat(links(first)).containsExactly(" > check if check", " > default", "tick > ");
        long steps = stepRepository.count();
        long links = linkRepository.count();

        dilImport.convertConfigurationToDB(integrationId, "application/xml", backup);
        writeAndForget();

        Flow second = flow("ContentRouterFlow");
        assertThat(second.getId()).isEqualTo(first.getId());
        assertThat(steps(second)).isEqualTo(steps(first));
        assertThat(links(second)).isEqualTo(links(first));
        assertThat(stepRepository.count()).isEqualTo(steps);
        assertThat(linkRepository.count()).isEqualTo(links);
    }

    @Test
    void aFlowWithAnApostropheInItsNameIsReplaced() throws Exception {
        Long id = importFlow("Bob's orders", "source timer:old").getId();

        Flow flow = importFlow("Bob's orders", "source timer:a");

        assertThat(flow.getId()).isEqualTo(id);
        assertThat(steps(flow)).containsExactly("source timer:a");
    }

    /** A Step can have a Link without another end: the Route editor gives its last Route an outbound one. */
    @Test
    void aFlowImportedAsACopyLeavesTheOriginalItsLinks() throws Exception {
        String dil = dil("Original", "source timer:a").replace("<links>", "<links><link><id>1-2</id><bound>out</bound></link>");
        dilImport.importFlow(integrationId, "application/xml", dil, false);

        dilImport.importFlow(integrationId, "application/xml", dil, true);
        writeAndForget();

        for (String name : List.of("Original", "Original-2")) {
            assertThat(flow(name).getSteps().iterator().next().getLinks()).as(name).extracting(Link::getName).containsExactly("1-2");
        }
    }

    private void assertReplaced(List<String> stored, List<String> inFile) throws Exception {
        long stepsBefore = stepRepository.count();
        long linksBefore = linkRepository.count();
        Flow replaced = importFlow("Orders", stored.toArray(String[]::new));
        // Something the Steps in the file don't have
        replaced.getSteps().forEach(step -> step.setRouteId(7));

        Flow flow = importFlow("Orders", inFile.toArray(String[]::new));

        assertThat(flow.getId()).isEqualTo(replaced.getId());
        assertThat(steps(flow)).containsExactlyInAnyOrderElementsOf(inFile);
        assertThat(flow.getSteps()).extracting(Step::getRouteId).containsOnlyNulls();
        assertThat(links(flow)).containsExactlyInAnyOrderElementsOf(
            IntStream.range(1, inFile.size())
                .mapToObj(i -> path(inFile.get(i - 1)) + " > " + path(inFile.get(i)))
                .toList()
        );
        assertThat(stepRepository.count() - stepsBefore)
            .as("Steps")
            .isEqualTo(inFile.size());
        assertThat(linkRepository.count() - linksBefore)
            .as("Links, two per pair of Steps")
            .isEqualTo(2L * (inFile.size() - 1));
    }

    private Flow importFlow(String name, String... steps) throws Exception {
        dilImport.importFlow(integrationId, "application/xml", dil(name, steps), false);
        writeAndForget();
        return flow(name);
    }

    /** A Flow of these Steps, each a type and a uri, linked one after the other. */
    private static String dil(String name, String... steps) {
        StringBuilder xml = new StringBuilder();
        for (int i = 0; i < steps.length; i++) {
            String[] step = steps[i].split(" ");
            xml.append("<step><id>s%d</id><type>%s</type><uri>%s</uri><links>".formatted(i, step[0], step[1]));
            if (i > 0) {
                xml.append("<link><id>l%d</id><bound>in</bound></link>".formatted(i));
            }
            if (i < steps.length - 1) {
                xml.append("<link><id>l%d</id><bound>out</bound></link>".formatted(i + 1));
            }
            xml.append("</links></step>");
        }
        return """
        <dil><integrations><integration><id>1</id><flows>
          <flow><id>f</id><name>%s</name><steps>%s</steps></flow>
        </flows></integration></integrations><core/></dil>
        """.formatted(name, xml);
    }

    private void makeAsync(Long flowId, StepType type, String options) {
        Step step = step(flowId, type);
        step.setComponentType("flowlink-async");
        step.setUri(null);
        step.setOptions(options);
    }

    private void assertAsync(Long flowId, StepType type, String... options) {
        Step step = step(flowId, type);
        assertThat(step.getComponentType()).isEqualTo("flowlink-async");
        // The import doesn't keep the order of a Step's options
        assertThat(step.getOptions().split("&")).containsExactlyInAnyOrder(options);
    }

    private Step step(Long flowId, StepType type) {
        return stepRepository
            .findByFlowId(flowId)
            .stream()
            .filter(step -> step.getStepType() == type)
            .findFirst()
            .orElseThrow();
    }

    /** The Flow's Steps, each as its type and uri in the file. */
    private static List<String> steps(Flow flow) {
        return flow
            .getSteps()
            .stream()
            .map(step -> step.getStepType().getStep() + " " + step.getComponentType() + ":" + step.getUri())
            .sorted()
            .toList();
    }

    /** The Links between the Flow's Steps, each as the paths of the Steps it joins and its Branch's name. */
    private static List<String> links(Flow flow) {
        Map<String, Step> downstream = flow
            .getSteps()
            .stream()
            .filter(step ->
                step
                    .getLinks()
                    .stream()
                    .anyMatch(link -> link.getBound().equals("in"))
            )
            .collect(Collectors.toMap(step -> flow.getId() + "-" + step.getId(), step -> step));
        return flow
            .getSteps()
            .stream()
            .flatMap(step ->
                step
                    .getLinks()
                    .stream()
                    .filter(link -> link.getBound().equals("out"))
                    .map(
                        link ->
                            step.getUri() +
                            " > " +
                            downstream.get(link.getName()).getUri() +
                            (link.getRule().isEmpty() ? "" : " if " + link.getRule())
                    )
            )
            .sorted()
            .toList();
    }

    private static String path(String step) {
        return step.substring(step.indexOf(':') + 1);
    }

    private Flow flow(String name) {
        return flowRepository.findByName(name).orElseThrow();
    }

    /** Makes the next read come from the database. */
    private void writeAndForget() {
        entityManager.flush();
        entityManager.clear();
    }

    private String fixture(String name) throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/dil/" + name)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).trim();
        }
    }
}
