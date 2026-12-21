package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.StringReader;
import java.time.Instant;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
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
import org.xml.sax.InputSource;

/**
 * A Step whose Kamelet reads its path as a resource, such as Groovy or XSLT, may hold its script or stylesheet in its
 * uri. The export puts that content in {@code core/resources} and refers to it as {@code ref:}; the import brings it back.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ContentStepDilExportIntTest {

    private static final String SCRIPT = "def name = body ?: 'world'\n'Hello ' + name";

    private static final String STYLESHEET = """
    <xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
      <xsl:template match="/">
        <total note="a &amp; b">${a} &lt; 'b', "c" &amp; d</total>
      </xsl:template>
    </xsl:stylesheet>""";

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
        integration.setName("content");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void aGroovyScriptIsExportedAsAResourceTheStepRefersTo() throws Exception {
        Flow flow = flow("GroovyFlow", "flow");
        Step groovy = step(flow, StepType.ACTION, "groovy", SCRIPT);

        Document dil = parse(export(flow));

        String resourceId = "resource-" + groovy.getId();
        assertThat(xPath.evaluate("//flow/steps/step[type='action']/uri", dil)).isEqualTo("groovy:ref:" + resourceId);
        assertThat(xPath.evaluate("/dil/core/resources/resource[id='" + resourceId + "']/content", dil)).isEqualTo(SCRIPT);
    }

    @Test
    void aStylesheetComesBackUnchanged() throws Exception {
        Flow flow = flow("StylesheetFlow", "flow");
        Step xslt = step(flow, StepType.SINK, "xslt", STYLESHEET);
        String xml = export(flow);

        assertThat(xPath.evaluate("/dil/core/resources/resource[id='resource-" + xslt.getId() + "']/content", parse(xml))).isEqualTo(
            STYLESHEET
        );
        assertThat(importAgain(flow, xml, StepType.SINK).getUri()).isEqualTo(STYLESHEET);
    }

    @Test
    void aLocationIsExportedAsAPath() throws Exception {
        Flow flow = flow("LocationFlow", "flow");
        step(flow, StepType.ACTION, "xslt", "file:/data/order.xsl");

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='action']/uri", dil)).isEqualTo("xslt:file:/data/order.xsl");
        assertThat(xPath.evaluate("count(/dil/core/resources/resource)", dil)).isEqualTo("0");
    }

    @Test
    void aJoltStepWithoutAScriptKeepsItsSpecificationOrLocation() throws Exception {
        String spec = "[{\"operation\":\"shift\",\"spec\":{\"name\":\"customer.name\"}}]";
        Flow flow = flow("JoltContentFlow", "flow");
        Step inline = step(flow, StepType.ACTION, "jolt", spec);
        Step location = step(flow, StepType.ACTION, "jolt", "file:/data/customer.json");

        Document dil = parse(export(flow));

        String resourceId = "resource-" + inline.getId();
        assertThat(xPath.evaluate("//flow/steps/step[id='" + inline.getId() + "']/type", dil)).isEqualTo("action");
        assertThat(xPath.evaluate("//flow/steps/step[id='" + inline.getId() + "']/uri", dil)).isEqualTo("jolt:ref:" + resourceId);
        assertThat(xPath.evaluate("/dil/core/resources/resource[id='" + resourceId + "']/content", dil)).isEqualTo(spec);
        assertThat(xPath.evaluate("//flow/steps/step[id='" + location.getId() + "']/uri", dil)).isEqualTo("jolt:file:/data/customer.json");
    }

    @Test
    void aScriptFlowKeepsItsScriptInTheUri() throws Exception {
        Flow flow = flow("ScriptsFlow", "script");
        step(flow, StepType.SCRIPT, "groovy", SCRIPT);

        Document dil = parse(export(flow));

        assertThat(xPath.evaluate("//flow/steps/step[type='script']/uri", dil)).isEqualTo("groovy:" + SCRIPT);
        assertThat(xPath.evaluate("count(/dil/core/resources/resource)", dil)).isEqualTo("0");
    }

    @Test
    void theScriptComesBackAsTheStepsUri() throws Exception {
        Flow flow = flow("GroovyRoundTripFlow", "flow");
        step(flow, StepType.ACTION, "groovy", SCRIPT);

        Step imported = importAgain(flow, export(flow), StepType.ACTION);

        assertThat(imported.getComponentType()).isEqualTo("groovy");
        assertThat(imported.getUri()).isEqualTo(SCRIPT);
    }

    @Test
    void aResourceKeyedByItsNameImportsAsTheContent() throws Exception {
        String xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <dil>
          <integrations>
            <integration>
              <id>1</id>
              <name>content</name>
              <type>FULL</type>
              <options>
                <environment>test</environment>
                <stage>TEST</stage>
              </options>
              <flows>
                <flow>
                  <id>named-flow</id>
                  <name>NamedResourceFlow</name>
                  <type>flow</type>
                  <steps>
                    <step>
                      <id>transform</id>
                      <type>action</type>
                      <uri>xslt:ref:order-stylesheet</uri>
                    </step>
                    <step>
                      <id>elsewhere</id>
                      <type>sink</type>
                      <uri>xslt:ref:not-in-this-file</uri>
                    </step>
                  </steps>
                </flow>
              </flows>
            </integration>
          </integrations>
          <core>
            <resources>
              <resource>
                <name>order-stylesheet</name>
                <content>&lt;xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"/&gt;</content>
              </resource>
            </resources>
          </core>
        </dil>""";

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);

        Flow imported = flowRepository.findByName("NamedResourceFlow").orElseThrow();
        assertThat(stepOf(imported, StepType.ACTION).getUri()).isEqualTo(
            "<xsl:stylesheet version=\"3.0\" xmlns:xsl=\"http://www.w3.org/1999/XSL/Transform\"/>"
        );
        assertThat(stepOf(imported, StepType.SINK).getUri()).isEqualTo("ref:not-in-this-file");
    }

    private Flow flow(String name, String type) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setType(type);
        flow.setIntegration(integration);
        flow.setVersion(1);
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        return flowRepository.save(flow);
    }

    private Step step(Flow flow, StepType type, String componentType, String uri) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(uri);
        flow.addStep(step);
        return stepRepository.save(step);
    }

    private String export(Flow flow) throws Exception {
        return dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
    }

    /** Imports the export once the Flow is gone, so the import has to create it again, and gives its Step of this type. */
    private Step importAgain(Flow flow, String xml, StepType type) throws Exception {
        flowRepository.delete(flow);
        flowRepository.flush();
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);
        return stepOf(flowRepository.findByName(flow.getName()).orElseThrow(), type);
    }

    private Step stepOf(Flow flow, StepType type) {
        return flow
            .getSteps()
            .stream()
            .filter(s -> s.getStepType() == type)
            .findFirst()
            .orElseThrow();
    }

    private Document parse(String xml) throws Exception {
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(xml)));
    }
}
