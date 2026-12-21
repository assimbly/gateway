package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManager;
import java.io.StringReader;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Script;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.ScriptRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.script.ScriptService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.xml.sax.InputSource;

/**
 * DIL's {@code script} Step comes back as a code Step: an Action whose Component is the language and which uses a
 * Script with the script's code, the one that already has that language and code or else a new one
 * (docs/specs/scripts.md, stories 8 to 10).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ScriptStepDilImportIntTest {

    /** Starts with a comment, as a script that lost its leading '/' on import did, and ends with a line break. */
    private static final String CODE = "/* greets */\n// whom\ndef name = body ?: 'world'\n'Hello ' + name\n";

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
    private ScriptRepository scriptRepository;

    @Autowired
    private EntityManager entityManager;

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("script-import");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @ParameterizedTest
    @CsvSource({
        "simple, setbody",
        "groovy, groovy",
        "jactl, jactl",
        "javascript, javascript",
        "python, python",
        "xslt, xslt",
        "jslt, jslt",
        "jolt, jolt",
        "datasonnet, datasonnet",
    })
    void aCodeStepComesBackWithItsScript(String language, String componentType) throws Exception {
        Script script = script("Greeting", language, CODE);
        Flow flow = flow("RoundTrip");
        Step source = step(flow, StepType.SOURCE, "direct", "in", null);
        Step action = step(flow, StepType.ACTION, componentType, script.getName(), "scriptId=" + script.getId());
        action.setName("Greet");
        Step sink = step(flow, StepType.SINK, "log", "out", null);
        link(source, "first", "out");
        link(action, "first", "in");
        link(action, "second", "out");
        link(sink, "second", "in");
        String exported = export(flow);
        flowRepository.delete(flow);
        scriptRepository.delete(script);
        writeAndForget();

        Flow imported = importFlow(exported, "RoundTrip");

        Step code = theOnly(imported, StepType.ACTION);
        Script used = scriptOf(code);
        assertThat(code.getComponentType()).isEqualTo(componentType);
        assertThat(code.getName()).isEqualTo("Greet");
        assertThat(used.getLanguage()).isEqualTo(language);
        assertThat(used.getContent()).isEqualTo(CODE);
        assertThat(used.getName()).as("named after the Step").isEqualTo("Greet");
        assertThat(used.getIntegration().getId()).isEqualTo(integration.getId());
        assertThat(code.getUri()).isEqualTo(used.getName());
        assertThat(code.getOptions()).isEqualTo("scriptId=" + used.getId());
        String step = "//flow/steps/step[type='script']/";
        Document before = parse(exported);
        Document after = parse(export(imported));
        for (String element : List.of("type", "name", "uri")) {
            assertThat(xPath.evaluate(step + element, after))
                .as(element)
                .isEqualTo(xPath.evaluate(step + element, before));
        }
        assertThat(xPath.evaluate(step + "uri", after)).isEqualTo(language + ":" + CODE);
    }

    @Test
    void anOldScriptFlowGetsAScriptPerScript() throws Exception {
        long scripts = scriptRepository.count();
        String dil = dil("OldScripts", "<type>script</type>", step("s1", null, "groovy:" + CODE), step("s2", null, "simple:Hello ${body}"));

        Flow flow = importFlow(dil, "OldScripts");

        assertThat(flow.getEditorType()).as("the Flow's editor type stays").isEqualTo("script");
        assertThat(flow.getSteps()).extracting(Step::getStepType).containsOnly(StepType.ACTION);
        List<Step> steps = flow.getSteps().stream().sorted(Comparator.comparing(Step::getComponentType)).toList();
        assertThat(steps).extracting(Step::getComponentType).containsExactly("groovy", "setbody");
        Script groovy = scriptOf(steps.get(0));
        Script simple = scriptOf(steps.get(1));
        assertThat(groovy.getName()).isEqualTo("OldScripts Groovy");
        assertThat(groovy.getContent()).isEqualTo(CODE);
        assertThat(simple.getName()).isEqualTo("OldScripts Simple");
        assertThat(simple.getLanguage()).isEqualTo("simple");
        assertThat(simple.getContent()).isEqualTo("Hello ${body}");
        assertThat(steps).extracting(Step::getUri).containsExactly("OldScripts Groovy", "OldScripts Simple");
        assertThat(scriptRepository.count() - scripts).isEqualTo(2);
    }

    @ParameterizedTest
    @ValueSource(strings = { "/* note */\nbody", "// note\nbody", "///\nbody", "//" })
    void aScriptThatStartsWithASlashKeepsIt(String content) throws Exception {
        Flow flow = importFlow(dil("Slashes", "", step("s1", "Slash", "groovy:" + content)), "Slashes");

        assertThat(scriptOf(theOnly(flow, StepType.ACTION)).getContent()).isEqualTo(content);
    }

    @Test
    void aScriptWithTheSameLanguageAndCodeIsUsedAgain() throws Exception {
        Script existing = script("Existing", "groovy", CODE);
        long scripts = scriptRepository.count();

        Flow flow = importFlow(dil("Reuse", "", step("s1", "Greet", "groovy:" + CODE)), "Reuse");

        Step code = theOnly(flow, StepType.ACTION);
        assertThat(code.getOptions()).isEqualTo("scriptId=" + existing.getId());
        assertThat(code.getUri()).isEqualTo("Existing");
        assertThat(scriptRepository.count()).isEqualTo(scripts);
    }

    @Test
    void theSameCodeInAnotherLanguageIsAnotherScript() throws Exception {
        Script existing = script("Existing", "javascript", "body");

        Flow flow = importFlow(dil("OtherLanguage", "", step("s1", null, "groovy:body")), "OtherLanguage");

        assertThat(scriptOf(theOnly(flow, StepType.ACTION)).getId()).isNotEqualTo(existing.getId());
    }

    @Test
    void aNameThatIsTakenGetsANumber() throws Exception {
        script("greet", "groovy", "'other'");
        script("Greet 2", "groovy", "'another'");

        Flow flow = importFlow(dil("Clash", "", step("s1", "Greet", "groovy:" + CODE)), "Clash");

        Script used = scriptOf(theOnly(flow, StepType.ACTION));
        assertThat(used.getName()).isEqualTo("Greet 3");
        assertThat(used.getContent()).isEqualTo(CODE);
    }

    @Test
    void theSameFileTwiceMakesNoSecondScript() throws Exception {
        String dil = dil("Twice", "", step("s1", "Greet", "groovy:" + CODE), step("s2", null, "python:print(body)"));
        long scripts = scriptRepository.count();
        Flow first = importFlow(dil, "Twice");

        Flow second = importFlow(dil, "Twice");

        assertThat(second.getId()).isEqualTo(first.getId());
        assertThat(scriptRepository.count() - scripts).isEqualTo(2);
        assertThat(second.getSteps())
            .extracting(Step::getOptions)
            .containsExactlyInAnyOrderElementsOf(first.getSteps().stream().map(Step::getOptions).toList());
    }

    @Test
    void twoStepsWithTheSameCodeShareAScript() throws Exception {
        long scripts = scriptRepository.count();

        Flow flow = importFlow(dil("Shared", "", step("s1", "One", "groovy:" + CODE), step("s2", "Two", "groovy:" + CODE)), "Shared");

        assertThat(flow.getSteps()).extracting(Step::getOptions).hasSize(2).containsOnly(flow.getSteps().iterator().next().getOptions());
        assertThat(scriptOf(flow.getSteps().iterator().next()).getName()).as("named after the first Step").isEqualTo("One");
        assertThat(scriptRepository.count() - scripts).isEqualTo(1);
    }

    @Test
    void aScriptInAnotherLanguageStaysAScriptStepWithAllItsCode() throws Exception {
        long scripts = scriptRepository.count();

        Flow flow = importFlow(dil("Ruby", "", step("s1", "Puts", "ruby:// keep\nputs 'x'")), "Ruby");

        Step step = theOnly(flow, StepType.SCRIPT);
        assertThat(step.getComponentType()).isEqualTo("ruby");
        assertThat(step.getUri()).isEqualTo("// keep\nputs 'x'");
        assertThat(ScriptService.scriptId(step.getOptions())).isNull();
        assertThat(scriptRepository.count()).isEqualTo(scripts);
    }

    private Flow importFlow(String dil, String name) throws Exception {
        dilImport.importFlow(integration.getId(), "application/xml", dil, false);
        writeAndForget();
        return flowRepository.findByName(name).orElseThrow();
    }

    /** A Flow of these Steps, with {@code flowOptions} (such as an old export's type) before them. */
    private static String dil(String name, String flowOptions, String... steps) {
        return (
            "<dil><integrations><integration><id>1</id><flows><flow><id>f</id><name>" +
            name +
            "</name>" +
            flowOptions +
            "<steps>" +
            String.join("", steps) +
            "</steps></flow></flows></integration></integrations><core/></dil>"
        );
    }

    /** A DIL script Step; the uri has no character that XML escapes. */
    private static String step(String id, String name, String uri) {
        String nameElement = name == null ? "" : "<name>" + name + "</name>";
        return "<step><id>" + id + "</id>" + nameElement + "<type>script</type><uri>" + uri + "</uri></step>";
    }

    private static Step theOnly(Flow flow, StepType type) {
        List<Step> steps = flow
            .getSteps()
            .stream()
            .filter(step -> step.getStepType() == type)
            .toList();
        assertThat(steps).hasSize(1);
        return steps.get(0);
    }

    private Script scriptOf(Step step) {
        Long id = ScriptService.scriptId(step.getOptions());
        assertThat(id)
            .as("scriptId of " + step.getOptions())
            .isNotNull();
        return scriptRepository.findById(id).orElseThrow();
    }

    private Script script(String name, String language, String content) {
        Script script = new Script();
        script.setName(name);
        script.setLanguage(language);
        script.setContent(content);
        script.setIntegration(integration);
        script.setLastModifiedDate(Instant.now());
        return scriptRepository.save(script);
    }

    private Flow flow(String name) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setType("flow");
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        flow.setVersion(1);
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        return flowRepository.save(flow);
    }

    private Step step(Flow flow, StepType type, String componentType, String uri, String options) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(uri);
        step.setOptions(options);
        step.setFlow(flow);
        // Saved first: a Step's hash is its id, so it joins the Flow's set once it has one
        Step saved = stepRepository.save(step);
        flow.addStep(saved);
        return saved;
    }

    private void link(Step step, String name, String bound) {
        step.addLink(linkRepository.save(new Link().name(name).bound(bound).transport("sync").step(step)));
    }

    private String export(Flow flow) throws Exception {
        return dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
    }

    private Document parse(String xml) throws Exception {
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(xml)));
    }

    /** Makes the next read come from the database. */
    private void writeAndForget() {
        entityManager.flush();
        entityManager.clear();
    }
}
