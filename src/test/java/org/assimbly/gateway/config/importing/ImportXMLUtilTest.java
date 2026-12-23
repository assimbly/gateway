package org.assimbly.gateway.config.importing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.w3c.dom.Document;

class ImportXMLUtilTest {

    @Test
    void parsesValidXmlDocument() {
        Document doc = ImportXMLUtil.getDocument("application/xml", "<dil><core><connections/></core></dil>");

        assertThat(doc.getDocumentElement().getTagName()).isEqualTo("dil");
    }

    @Test
    void rejectsXmlDocumentContainingDoctype(@TempDir Path tempDir) throws Exception {
        Path secretFile = tempDir.resolve("secret.txt");
        Files.writeString(secretFile, "secret");

        String xxeDil =
            "<?xml version=\"1.0\"?>" +
            "<!DOCTYPE dil [ <!ENTITY xxe SYSTEM \"" +
            secretFile.toUri() +
            "\"> ]>" +
            "<dil><core>&xxe;</core></dil>";

        assertThatThrownBy(() -> ImportXMLUtil.getDocument("application/xml", xxeDil)).isInstanceOf(IllegalArgumentException.class);
    }
}
