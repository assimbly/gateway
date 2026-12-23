package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import javax.xml.transform.OutputKeys;
import javax.xml.transform.Transformer;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.w3c.dom.Document;
import org.xml.sax.SAXParseException;

class SecureXmlParserTest {

    @Test
    void parsesValidXmlAndNamespaceAwareXml() throws Exception {
        Document doc = SecureXmlParser.parse("<dil><id>1</id></dil>");
        assertThat(doc.getDocumentElement().getTagName()).isEqualTo("dil");
        assertThat(doc.getElementsByTagName("id").item(0).getTextContent()).isEqualTo("1");

        Document nsDoc = SecureXmlParser.parseNamespaceAware("<camel:route xmlns:camel=\"http://camel.apache.org/schema/spring\"/>");
        assertThat(nsDoc.getDocumentElement().getLocalName()).isEqualTo("route");
        assertThat(nsDoc.getDocumentElement().getNamespaceURI()).isEqualTo("http://camel.apache.org/schema/spring");
    }

    @Test
    void rejectsExternalGeneralEntityFileReference(@TempDir Path tempDir) throws Exception {
        Path secretFile = tempDir.resolve("secret.txt");
        Files.writeString(secretFile, "top-secret-value");

        String xml =
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" +
            "<!DOCTYPE dil [ <!ENTITY xxe SYSTEM \"" +
            secretFile.toUri() +
            "\"> ]>" +
            "<dil><value>&xxe;</value></dil>";

        assertThatThrownBy(() -> SecureXmlParser.parse(xml)).isInstanceOf(SAXParseException.class);
        assertThatThrownBy(() -> SecureXmlParser.parseNamespaceAware(xml)).isInstanceOf(SAXParseException.class);
    }

    @Test
    void rejectsExternalParameterEntityAndInternalEntityExpansion() {
        String parameterEntityXml =
            "<?xml version=\"1.0\"?>" + "<!DOCTYPE dil [ <!ENTITY % dtd SYSTEM \"http://127.0.0.1:1/evil.dtd\"> %dtd; ]>" + "<dil/>";

        String entityExpansionXml =
            "<?xml version=\"1.0\"?>" + "<!DOCTYPE dil [ <!ENTITY a \"aaaaaaaaaa\"> <!ENTITY b \"&a;&a;&a;\"> ]>" + "<dil>&b;</dil>";

        assertThatThrownBy(() -> SecureXmlParser.parse(parameterEntityXml)).isInstanceOf(SAXParseException.class);
        assertThatThrownBy(() -> SecureXmlParser.parse(entityExpansionXml)).isInstanceOf(SAXParseException.class);
    }

    @Test
    void rejectsEmptyXml() {
        assertThatThrownBy(() -> SecureXmlParser.parse(null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> SecureXmlParser.parse("   ")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void createsWorkingHardenedTransformerFactory() throws Exception {
        Document doc = SecureXmlParser.parse("<route id=\"r1\"/>");
        Transformer transformer = SecureXmlParser.newTransformerFactory().newTransformer();
        transformer.setOutputProperty(OutputKeys.OMIT_XML_DECLARATION, "yes");

        StringWriter writer = new StringWriter();
        transformer.transform(new DOMSource(doc.getDocumentElement()), new StreamResult(writer));

        assertThat(writer.toString()).contains("<route id=\"r1\"/>");
    }
}
