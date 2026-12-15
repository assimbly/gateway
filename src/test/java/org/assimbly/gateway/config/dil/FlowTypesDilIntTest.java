package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.xml.sax.InputSource;

/**
 * A Flow's role travels as its DIL {@code <type>} (source, action or sink) and its editor as
 * {@code <options><editorType>}; an export from before the editor type held the editor in {@code <type>}.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class FlowTypesDilIntTest {

    private static final String FLOW = "/dil/integrations/integration/flows/flow";

    @Autowired
    private Import dilImport;

    @Autowired
    private Export dilExport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("flow-types");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void theRoleAndEditorTypeSurviveAnExportAndImport() throws Exception {
        Flow flow = importFixture("<type>esb</type>");
        flow.setType("source");
        flow.setEditorType("mapper");
        flow = flowRepository.save(flow);

        String xml = dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
        Document exported = parse(xml);
        assertThat(xPath.evaluate(FLOW + "/type", exported)).isEqualTo("source");
        assertThat(xPath.evaluate(FLOW + "/options/editorType", exported)).isEqualTo("mapper");

        Flow reimported = reimport(flow, xml);
        assertThat(reimported.getType()).isEqualTo("source");
        assertThat(reimported.getEditorType()).isEqualTo("mapper");
    }

    @Test
    void aFlowWithoutARoleIsExportedWithoutAFlowType() throws Exception {
        Flow flow = importFixture("<type>esb</type>");

        String xml = dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
        Document exported = parse(xml);
        assertThat(xPath.evaluate(FLOW + "/type", exported, XPathConstants.NODE)).isNull();
        assertThat(xPath.evaluate(FLOW + "/options/editorType", exported)).isEqualTo("visual");
        // The Steps keep their own type
        assertThat(xPath.evaluate(FLOW + "/steps/step/type", exported)).isEqualTo("error");

        Flow reimported = reimport(flow, xml);
        assertThat(reimported.getType()).isNull();
        assertThat(reimported.getEditorType()).isEqualTo("visual");
    }

    @ParameterizedTest
    @CsvSource(
        delimiter = '|',
        value = {
            "<type>flow</type>      | visual",
            "<type>esb</type>       | visual",
            "<type>connector</type> | visual",
            "<type>script</type>    | script",
            "<type>route</type>     | route",
            "<type></type>          | visual",
            "''                     | visual",
        }
    )
    void anOldExportGetsTheEditorTypeFromItsTypeAndNoRole(String typeElement, String editorType) throws Exception {
        Flow flow = importFixture(typeElement);

        assertThat(flow.getEditorType()).isEqualTo(editorType);
        assertThat(flow.getType()).isNull();
    }

    @ParameterizedTest
    @CsvSource({ "source", "action", "sink" })
    void aRoleAsTypeIsTheRoleAndTheEditorTypeComesFromTheOptions(String role) throws Exception {
        Flow flow = importFixture("<type>" + role + "</type><options><editorType>script</editorType></options>");

        assertThat(flow.getType()).isEqualTo(role);
        assertThat(flow.getEditorType()).isEqualTo("script");
    }

    @Test
    void aRoleWithoutAnEditorTypeIsAVisualFlow() throws Exception {
        Flow flow = importFixture("<type>sink</type>");

        assertThat(flow.getType()).isEqualTo("sink");
        assertThat(flow.getEditorType()).isEqualTo("visual");
    }

    @Test
    void anOldMapperExportIsAMapperFlow() throws Exception {
        Flow flow = importOldExport(step("source", "file:in"), step("action", "mapper:orders"), step("sink", "file:out"));

        assertThat(flow.getEditorType()).isEqualTo("mapper");
        assertThat(flow.getType()).isNull();
    }

    @Test
    void anOldExportWithAMapperAndAnotherActionIsAVisualFlow() throws Exception {
        Flow flow = importOldExport(
            step("source", "file:in"),
            step("action", "mapper:orders"),
            step("action", "log:orders"),
            step("sink", "file:out")
        );

        assertThat(flow.getEditorType()).isEqualTo("visual");
    }

    @Test
    void anOldMapperExportThatReplacesAFlowIsAMapperFlow() throws Exception {
        Flow replaced = importOldExport(step("source", "file:in"), step("action", "log:orders"), step("sink", "file:out"));
        assertThat(replaced.getEditorType()).isEqualTo("visual");

        Flow flow = importOldExport(step("source", "file:in"), step("action", "mapper:orders"), step("sink", "file:out"));

        assertThat(flow.getId()).isEqualTo(replaced.getId());
        assertThat(flow.getEditorType()).isEqualTo("mapper");
    }

    /** Imports empty-flow.xml, which has an error handler Step and no editor type, with the given Steps added. */
    private Flow importOldExport(String... steps) throws Exception {
        String dil = readFixture("empty-flow.xml").replace("</steps>", String.join("", steps) + "</steps>");
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", dil);
        return flowRepository.findByName("EmptyFlow").orElseThrow();
    }

    private static String step(String type, String uri) {
        return "<step><id>" + type + "-" + uri + "</id><type>" + type + "</type><uri>" + uri + "</uri></step>";
    }

    /** Imports empty-flow.xml with its {@code <type>esb</type>} replaced by the given elements. */
    private Flow importFixture(String typeElements) throws Exception {
        String dil = readFixture("empty-flow.xml").replace("<type>esb</type>", typeElements);
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", dil);
        return flowRepository.findByName("EmptyFlow").orElseThrow();
    }

    private Flow reimport(Flow flow, String xml) throws Exception {
        flowRepository.delete(flow);
        flowRepository.flush();
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);
        return flowRepository.findByName("EmptyFlow").orElseThrow();
    }

    private Document parse(String xml) throws Exception {
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(xml)));
    }

    private String readFixture(String fixture) throws Exception {
        try (InputStream in = getClass().getResourceAsStream("/dil/" + fixture)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).trim();
        }
    }
}
