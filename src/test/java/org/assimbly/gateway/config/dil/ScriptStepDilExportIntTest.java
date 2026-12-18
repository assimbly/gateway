package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.StringReader;
import java.time.Instant;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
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
import org.assimbly.gateway.service.api.ApiRuleException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.xml.sax.InputSource;

/**
 * A Step that uses a Script ({@code scriptId} in its Options) is exported as DIL's {@code script} Step with the
 * Script's language and code in its uri, as a Script Flow's Script is, so the runtime needs no Script of its own.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ScriptStepDilExportIntTest {

    private static final String CODE = "def name = body ?: 'world'\n'Hello ' + name";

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

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("scripts");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void aStepWithAScriptIsExportedAsAScriptStepWithItsCode() throws Exception {
        Script script = script("Greeting", "groovy", CODE);
        Flow flow = flow("GreetingFlow", "visual");
        Step source = step(flow, StepType.SOURCE, "direct", "in", null);
        Step action = step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());
        Step sink = step(flow, StepType.SINK, "log", "out", null);
        link(source, "first", "out");
        link(action, "first", "in");
        link(action, "second", "out");
        link(sink, "second", "in");

        Document dil = parse(export(flow));

        String scriptStep = "//flow/steps/step[id='" + action.getId() + "']";
        assertThat(xPath.evaluate(scriptStep + "/type", dil)).isEqualTo("script");
        assertThat(xPath.evaluate(scriptStep + "/uri", dil)).isEqualTo("groovy:" + CODE);
        assertThat(xPath.evaluate("count(" + scriptStep + "/options)", dil)).isEqualTo("0");
        assertThat(xPath.evaluate(scriptStep + "/links/link[bound='in']/id", dil)).isEqualTo("first");
        assertThat(xPath.evaluate(scriptStep + "/links/link[bound='out']/id", dil)).isEqualTo("second");
        assertThat(xPath.evaluate("//flow/steps/step[id='" + source.getId() + "']/type", dil)).isEqualTo("source");
        assertThat(xPath.evaluate("//flow/steps/step[id='" + sink.getId() + "']/type", dil)).isEqualTo("sink");
        assertThat(xPath.evaluate("count(/dil/core/resources/resource)", dil)).isEqualTo("0");
    }

    @Test
    void itIsTheUriAScriptFlowsScriptGets() throws Exception {
        Script script = script("Greeting", "groovy", CODE);
        Flow flow = flow("GreetingFlow", "visual");
        step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());
        Flow scriptFlow = flow("OldScriptFlow", "script");
        step(scriptFlow, StepType.SCRIPT, "groovy", CODE, null);

        String uri = xPath.evaluate("//flow/steps/step[type='script']/uri", parse(export(flow)));
        String oldUri = xPath.evaluate("//flow/steps/step[type='script']/uri", parse(export(scriptFlow)));

        assertThat(uri).isEqualTo(oldUri);
    }

    @Test
    void aSimpleScriptRunsAsSimpleWithoutTheStepsOldOptions() throws Exception {
        Script script = script("Set the body", "simple", "Hello ${body}");
        Flow flow = flow("SimpleFlow", "visual");
        step(flow, StepType.ACTION, "setbody", script.getName(), "language=simple&expression=old&scriptId=" + script.getId());

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='script']/uri", dil)).isEqualTo("simple:Hello ${body}");
        assertThat(xPath.evaluate("count(//flow/steps/step/options)", dil)).isEqualTo("0");
        assertThat(xPath.evaluate("count(//flow/dependencies/dependency[.='simple'])", dil)).isEqualTo("1");
        assertThat(xPath.evaluate("count(//flow/dependencies/dependency[.='setbody'])", dil)).isEqualTo("0");
    }

    @Test
    void aJoltScriptRunsAsItsSpecification() throws Exception {
        String spec = "[{\"operation\":\"shift\",\"spec\":{\"name\":\"customer.name\"}}]";
        Script script = script("Customer", "jolt", spec);
        Flow flow = flow("JoltFlow", "visual");
        step(flow, StepType.ACTION, "jolt", script.getName(), "scriptId=" + script.getId());

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='script']/uri", dil)).isEqualTo("jolt:" + spec);
        assertThat(xPath.evaluate("count(/dil/core/resources/resource)", dil)).isEqualTo("0");
        assertThat(xPath.evaluate("//flow/dependencies/dependency", dil)).isEqualTo("jolt");
    }

    @Test
    void everyStepOfAScriptGetsItsLatestCode() throws Exception {
        Script script = script("Greeting", "groovy", CODE);
        Flow flow = flow("TwiceFlow", "visual");
        step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());
        step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());

        assertThat(scriptStepsWithUri(flow, "groovy:" + CODE)).isEqualTo("2");

        script.setContent("'Goodbye'");
        scriptRepository.save(script);

        assertThat(scriptStepsWithUri(flow, "groovy:'Goodbye'")).isEqualTo("2");
    }

    @Test
    void aRenamedScriptIsStillFound() throws Exception {
        Script script = script("Greeting", "groovy", CODE);
        Flow flow = flow("RenamedFlow", "visual");
        step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());
        script.setName("Welcome");
        scriptRepository.save(script);

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='script']/uri", dil)).isEqualTo("groovy:" + CODE);
    }

    @Test
    void aStepWhoseScriptIsGoneIsNotExported() {
        Script script = script("Greeting", "groovy", CODE);
        Flow flow = flow("OrphanFlow", "visual");
        Step action = step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());
        action.setName("Greet");
        scriptRepository.delete(script);
        scriptRepository.flush();

        assertThatThrownBy(() -> export(flow))
            .isInstanceOf(ApiRuleException.class)
            .hasMessageContaining("\"Greet\"")
            .hasMessageContaining("\"OrphanFlow\"")
            .hasMessageContaining("no longer exists");
    }

    @Test
    void aStepWithoutAScriptIsExportedAsBefore() throws Exception {
        Flow flow = flow("PlainSetBodyFlow", "visual");
        step(flow, StepType.ACTION, "setbody", null, "language=simple&expression=hi");

        Document dil = parse(export(flow));

        String step = "//flow/steps/step";
        assertThat(xPath.evaluate(step + "/type", dil)).isEqualTo("action");
        assertThat(xPath.evaluate(step + "/uri", dil)).isEqualTo("setbody");
        assertThat(xPath.evaluate(step + "/options/language", dil)).isEqualTo("simple");
        assertThat(xPath.evaluate(step + "/options/expression", dil)).isEqualTo("hi");
        assertThat(xPath.evaluate("//flow/dependencies/dependency", dil)).isEqualTo("setbody");
    }

    @Test
    void theCodeComesOutUnchanged() throws Exception {
        String code = "/* comment */\nbody.replace('&', 'and') + '<b>${body}</b>'";
        Script script = script("Escaped", "groovy", code);
        Flow flow = flow("EscapedFlow", "visual");
        step(flow, StepType.ACTION, "groovy", script.getName(), "scriptId=" + script.getId());

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='script']/uri", dil)).isEqualTo("groovy:" + code);
    }

    private String scriptStepsWithUri(Flow flow, String uri) throws Exception {
        return xPath.evaluate("count(//flow/steps/step[type='script' and uri=\"" + uri + "\"])", parse(export(flow)));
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

    private Flow flow(String name, String editorType) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setType("flow");
        flow.setEditorType(editorType);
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
}
