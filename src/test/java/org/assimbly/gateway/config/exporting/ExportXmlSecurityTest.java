package org.assimbly.gateway.config.exporting;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import org.assimbly.gateway.config.ApplicationProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.w3c.dom.Document;
import org.xml.sax.SAXParseException;

class ExportXmlSecurityTest {

    @Test
    void resolveFlowVariablesResolvesValidXmlAndRejectsDoctype(@TempDir Path tempDir) throws Exception {
        Export export = new Export();

        String validXml =
            "<dil><integrations><integration><flows><flow>" +
            "<variables><variable><key>host</key><value>api.example.com</value></variable></variables>" +
            "<steps><step><uri>https://@{host}/orders</uri></step></steps>" +
            "</flow></flows></integration></integrations></dil>";

        String resolved = export.resolveFlowVariables(validXml);
        assertThat(resolved).contains("https://api.example.com/orders").doesNotContain("<variables>");

        Path secretFile = tempDir.resolve("secret.txt");
        Files.writeString(secretFile, "secret");
        String xxeXml =
            "<?xml version=\"1.0\"?>" +
            "<!DOCTYPE dil [ <!ENTITY xxe SYSTEM \"" +
            secretFile.toUri() +
            "\"> ]>" +
            "<dil><flows><flow><name>&xxe;</name></flow></flows></dil>";

        assertThatThrownBy(() -> export.resolveFlowVariables(xxeXml)).isInstanceOf(SAXParseException.class);
    }

    @Test
    void getRouteDocumentParsesValidRouteAndRejectsDoctype(@TempDir Path tempDir) throws Exception {
        ExportXML exportXML = new ExportXML(new ApplicationProperties());

        Document routeDoc = exportXML.getRouteDocument(
            "<routes><route><from uri=\"direct:start\"/><to uri=\"log:out\"/></route></routes>",
            "step-42"
        );
        assertThat(routeDoc.getElementsByTagName("route").item(0).getAttributes().getNamedItem("id").getNodeValue()).isEqualTo("step-42");

        Path secretFile = tempDir.resolve("secret.txt");
        Files.writeString(secretFile, "secret");
        String xxeRoute =
            "<?xml version=\"1.0\"?>" +
            "<!DOCTYPE route [ <!ENTITY xxe SYSTEM \"" +
            secretFile.toUri() +
            "\"> ]>" +
            "<route><from uri=\"direct:&xxe;\"/></route>";

        assertThatThrownBy(() -> exportXML.getRouteDocument(xxeRoute, "step-42")).isInstanceOf(SAXParseException.class);
    }
}
