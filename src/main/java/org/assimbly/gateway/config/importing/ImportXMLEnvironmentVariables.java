package org.assimbly.gateway.config.importing;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

@Service
@Transactional
public class ImportXMLEnvironmentVariables {

    private final Logger log = LoggerFactory.getLogger(ImportXMLEnvironmentVariables.class);

    @Autowired
    private EnvironmentVariablesRepository environmentVariablesRepository;

    /**
     * Imports the Variables of {@code <core><environmentVariables>}. Variables are Gateway-wide (the export writes all
     * of them), so one with the same key is updated wherever it belongs, and only a new one is given to
     * {@code integration}. Each value is read by its element's name: the export writes the DIL on one line, without
     * the whitespace between elements that reading by position needed.
     */
    public void setEnvironmentVariablesFromXML(Document doc, Integration integration) throws Exception {
        XPath xPath = XPathFactory.newInstance().newXPath();

        Map<String, EnvironmentVariables> existing = new HashMap<>();
        for (EnvironmentVariables variable : environmentVariablesRepository.findAll()) {
            existing.putIfAbsent(variable.getKey(), variable);
        }

        NodeList nodes = (NodeList) xPath.evaluate("/dil/core/environmentVariables/*", doc, XPathConstants.NODESET);
        List<EnvironmentVariables> imported = new ArrayList<>();

        for (int i = 0; i < nodes.getLength(); i++) {
            Node node = nodes.item(i);
            String key = xPath.evaluate("key", node).strip();
            if (key.isEmpty()) {
                log.warn("Skipped a Variable without a key.");
                continue;
            }

            EnvironmentVariables variable = existing.get(key);
            if (variable == null) {
                variable = new EnvironmentVariables();
                variable.setKey(key);
                integration.addEnvironmentVariables(variable);
                existing.put(key, variable);
            }
            variable.setValue(xPath.evaluate("value", node));
            variable.setEncrypted(xPath.evaluate("encrypted", node).strip().equalsIgnoreCase("true"));
            imported.add(variable);
        }

        environmentVariablesRepository.saveAll(imported);
    }
}
