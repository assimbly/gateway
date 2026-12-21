package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import java.io.StringReader;
import java.time.Instant;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Header;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Message;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.HeaderRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.MessageRepository;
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
 * A Message attached to a setheaders or setmessage Step exports in the layout the runtime reads: the Step's uri
 * names the message, its headers are header elements and its body has content and language.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class MessageStepDilExportIntTest {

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

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private HeaderRepository headerRepository;

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;

    @BeforeEach
    void createIntegration() {
        integration = new Integration();
        integration.setName("messages");
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration = integrationRepository.save(integration);
    }

    @Test
    void aSetheadersStepExportsItsMessageByNameWithHeaderElements() throws Exception {
        Flow flow = flow("HeadersFlow");
        step(flow, StepType.ACTION, "setheaders", null, orderHeaders());

        Document dil = export(flow);

        assertThat(xPath.evaluate("//flow/steps/step[type='action']/uri", dil)).isEqualTo("setheaders:message:order headers");
        Element message = message(dil, "order headers");
        assertThat(message).isNotNull();
        NodeList headers = (NodeList) xPath.evaluate("headers/header", message, XPathConstants.NODESET);
        assertThat(headers.getLength()).isEqualTo(2);
        assertThat(text(message, "headers/header[name='Accept']/value")).isEqualTo("application/json");
        assertThat(text(message, "headers/header[name='Accept']/language")).isEqualTo("constant");
        assertThat(text(message, "headers/header[name='Accept']/type")).isEqualTo("header");
        assertThat(text(message, "headers/header[name='X-Order']/value")).isEqualTo("${header.orderId}");
        assertThat(text(message, "headers/header[name='X-Order']/language")).isEqualTo("simple");
        assertThat(text(message, "headers/header[name='X-Order']/type")).isEqualTo("header");
    }

    @Test
    void aSetheadersStepWithoutAMessageKeepsItsUri() throws Exception {
        Flow flow = flow("NoMessageFlow");
        step(flow, StepType.ACTION, "setheaders", "message:other headers", null);
        step(flow, StepType.SINK, "setheaders", null, null);

        Document dil = export(flow);

        assertThat(xPath.evaluate("//flow/steps/step[type='action']/uri", dil)).isEqualTo("setheaders:message:other headers");
        assertThat(xPath.evaluate("//flow/steps/step[type='sink']/uri", dil)).isEqualTo("setheaders");
    }

    @Test
    void aSetmessageStepExportsItsUriAsTheBodyOfItsMessage() throws Exception {
        Flow flow = flow("BodyFlow");
        Message message = orderHeaders();
        message.setLanguage("simple");
        step(flow, StepType.SINK, "setmessage", "Order ${header.orderId}", message);

        Document dil = export(flow);

        assertThat(xPath.evaluate("//flow/steps/step[type='sink']/uri", dil)).isEqualTo("setmessage:message:order headers");
        Element exported = message(dil, "order headers");
        assertThat(text(exported, "body/content")).isEqualTo("Order ${header.orderId}");
        assertThat(text(exported, "body/language")).isEqualTo("simple");
    }

    @Test
    void aMessageWithoutALanguageExportsAConstantBody() throws Exception {
        Flow flow = flow("ConstantBodyFlow");
        step(flow, StepType.SINK, "setmessage", "fixed", orderHeaders());

        Element exported = message(export(flow), "order headers");

        assertThat(text(exported, "body/content")).isEqualTo("fixed");
        assertThat(text(exported, "body/language")).isEqualTo("constant");
    }

    @Test
    void headersAndBodySurviveExportAndImport() throws Exception {
        Flow flow = flow("RoundTripFlow");
        Message message = orderHeaders();
        step(flow, StepType.SINK, "setmessage", "Order ${header.orderId}", message);
        String xml = dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);

        // Without the Flow and the Message, the import has to create both from the export
        flowRepository.delete(flow);
        messageRepository.delete(message);
        flowRepository.flush();

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);

        Message imported = messageRepository.findByName("order headers").orElseThrow();
        assertThat(imported.getHeaders())
            .extracting(Header::getKey, Header::getValue, Header::getLanguage, Header::getType)
            .containsExactlyInAnyOrder(
                tuple("Accept", "application/json", "constant", "header"),
                tuple("X-Order", "${header.orderId}", "simple", "header")
            );
        Flow importedFlow = flowRepository.findByName("RoundTripFlow").orElseThrow();
        Step sink = importedFlow
            .getSteps()
            .stream()
            .filter(s -> s.getStepType() == StepType.SINK)
            .findFirst()
            .orElseThrow();
        assertThat(sink.getComponentType()).isEqualTo("setmessage");
        assertThat(sink.getUri()).isEqualTo("Order ${header.orderId}");
        assertThat(sink.getMessage().getName()).isEqualTo("order headers");
    }

    @Test
    void headersInTheOldAttributeLayoutStillImport() throws Exception {
        String xml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <dil>
          <integrations>
            <integration>
              <id>1</id>
              <name>messages</name>
              <type>FULL</type>
              <options>
                <environment>test</environment>
                <stage>TEST</stage>
              </options>
              <flows>
                <flow>
                  <id>legacy-flow</id>
                  <name>LegacyFlow</name>
                  <type>esb</type>
                  <steps>
                    <step>
                      <id>headers</id>
                      <type>action</type>
                      <uri>setheaders:message:7</uri>
                      <blocks>
                        <block>
                          <id>7</id>
                          <type>message</type>
                        </block>
                      </blocks>
                    </step>
                  </steps>
                </flow>
              </flows>
            </integration>
          </integrations>
          <core>
            <messages>
              <message>
                <id>7</id>
                <name>legacy headers</name>
                <headers>
                  <Accept type="header" language="constant">application/json</Accept>
                  <X-Order language="simple">${header.orderId}</X-Order>
                </headers>
              </message>
            </messages>
          </core>
        </dil>""";

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", xml);

        Message imported = messageRepository.findByName("legacy headers").orElseThrow();
        assertThat(imported.getHeaders())
            .extracting(Header::getKey, Header::getValue, Header::getLanguage, Header::getType)
            .containsExactlyInAnyOrder(
                tuple("Accept", "application/json", "constant", "header"),
                tuple("X-Order", "${header.orderId}", "simple", "header")
            );
    }

    private Message orderHeaders() {
        Message message = messageRepository.save(new Message().name("order headers"));
        header(message, "Accept", "application/json", "constant");
        header(message, "X-Order", "${header.orderId}", "simple");
        return message;
    }

    private void header(Message message, String key, String value, String language) {
        Header header = new Header().key(key).value(value).type("header").language(language);
        message.addHeaders(header);
        headerRepository.save(header);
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

    private void step(Flow flow, StepType type, String componentType, String uri, Message message) {
        Step step = new Step();
        step.setStepType(type);
        step.setComponentType(componentType);
        step.setUri(uri);
        step.setMessage(message);
        flow.addStep(step);
        stepRepository.save(step);
    }

    private Document export(Flow flow) throws Exception {
        String xml = dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false);
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(xml)));
    }

    private Element message(Document dil, String name) throws Exception {
        return (Element) xPath.evaluate("/dil/core/messages/message[name='" + name + "']", dil, XPathConstants.NODE);
    }

    private String text(Element element, String path) throws Exception {
        return xPath.evaluate(path, element);
    }
}
