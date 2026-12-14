package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.StringReader;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * A Step's options, kept as {@code key=value&key=value}, export as one element per option, the same options the
 * step form in the UI shows.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class StepOptionsDilExportIntTest {

    @Autowired
    private Export dilExport;

    @Autowired
    private Import dilImport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("options");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void anAmpersandInAValueStaysPartOfThatValue() throws Exception {
        Flow flow = flow("AmpersandFlow");
        action(flow, "setbody", "expression=a & b &amp; c&language=simple");

        assertThat(options(export(flow))).containsExactly(Map.entry("expression", "a & b &amp; c"), Map.entry("language", "simple"));
    }

    @Test
    void eachKeyValuePairIsAnOption() throws Exception {
        Flow flow = flow("PairsFlow");
        action(flow, "setbody", "key=value&key2=value2");

        assertThat(options(export(flow))).containsExactly(Map.entry("key", "value"), Map.entry("key2", "value2"));
    }

    @Test
    void anEscapedAmpersandIsExportedAsTheAmpersandItStandsFor() throws Exception {
        Flow flow = flow("EscapedFlow");
        action(flow, "setbody", "expression=a=1%26b=2 at 100%2525&language=simple");

        assertThat(options(export(flow))).containsExactly(Map.entry("expression", "a=1&b=2 at 100%25"), Map.entry("language", "simple"));
    }

    @Test
    void aValueWithAnAmpersandComesBackAsItWasStored() throws Exception {
        Flow flow = flow("RoundTripFlow");
        action(flow, "setbody", "expression=a=1%26b=2&language=simple");
        String xml = exportXml(flow);

        flowRepository.delete(flow);
        flowRepository.flush();
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);

        Step imported = flowRepository
            .findByName("RoundTripFlow")
            .orElseThrow()
            .getSteps()
            .stream()
            .filter(step -> step.getStepType() == StepType.ACTION)
            .findFirst()
            .orElseThrow();
        // The import doesn't keep the order of a Step's options
        assertThat(imported.getOptions().split("&")).containsExactlyInAnyOrder("expression=a=1%26b=2", "language=simple");
    }

    private Flow flow(String name) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        flow.setVersion(1);
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        return flowRepository.save(flow);
    }

    private void action(Flow flow, String componentType, String options) {
        Step step = new Step();
        step.setStepType(StepType.ACTION);
        step.setComponentType(componentType);
        step.setOptions(options);
        flow.addStep(step);
        stepRepository.save(step);
    }

    private String exportXml(Flow flow) throws Exception {
        return dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
    }

    private Document export(Flow flow) throws Exception {
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(exportXml(flow))));
    }

    /** The action's options in order, as element name and text, so a split value shows up as extra elements. */
    private List<Map.Entry<String, String>> options(Document dil) throws Exception {
        NodeList nodes = (NodeList) xPath.evaluate("//flow/steps/step[type='action']/options/*", dil, XPathConstants.NODESET);
        List<Map.Entry<String, String>> options = new ArrayList<>();
        for (int i = 0; i < nodes.getLength(); i++) {
            Element option = (Element) nodes.item(i);
            options.add(Map.entry(option.getTagName(), option.getTextContent()));
        }
        return options;
    }
}
