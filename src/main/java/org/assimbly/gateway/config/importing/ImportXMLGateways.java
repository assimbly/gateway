package org.assimbly.gateway.config.importing;

import java.util.Map;
import java.util.Optional;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Node;

@Service
// Spring only rolls back on unchecked exceptions by default, and the import methods throw checked ones
@Transactional(rollbackFor = Exception.class)
public class ImportXMLGateways {

    private final Logger log = LoggerFactory.getLogger(ImportXMLGateways.class);

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private ImportXMLFlows importXMLFlows;

    @Autowired
    private ImportXMLMessages importXMLMessages;

    @Autowired
    private ImportXMLRoutes importXMLRoutes;

    @Autowired
    private ImportXMLConnections importXMLConnections;

    @Autowired
    private ImportXMLEnvironmentVariables importXMLEnvironmentVariables;

    @Autowired
    private ImportXMLApis importXMLApis;

    @Autowired
    private ImportXMLSystems importXMLSystems;

    public void setGatewayFromXML(Document doc, Long integrationIdLong) throws Exception {
        XPath xPath = XPathFactory.newInstance().newXPath();
        String integrationId = xPath.evaluate("//integrations/integration/id", doc);
        String name = xPath.evaluate("//integrations/integration/name", doc);
        String type = xPath.evaluate("//integrations/integration/type", doc);
        String environmentName = xPath.evaluate("//integrations/integration/options/environment", doc);
        String stage = xPath.evaluate("//integrations/integration/options/stage", doc);
        String defaultFromComponentType = xPath.evaluate("//integrations/integration/options/defaultFromComponentType", doc);
        String defaultToComponentType = xPath.evaluate("//integrations/integration/options/defaultToComponentType", doc);
        String defaultErrorComponentType = xPath.evaluate("//integrations/integration/options/defaultErrorComponentType", doc);

        if (defaultFromComponentType.isEmpty()) {
            defaultFromComponentType = "file";
        }
        if (defaultToComponentType.isEmpty()) {
            defaultToComponentType = "file";
        }
        if (defaultErrorComponentType.isEmpty()) {
            defaultErrorComponentType = "file";
        }

        log.info("IntegrationId=" + integrationId);

        if (!integrationId.isEmpty()) {
            log.info("Importing integration: " + name);

            Optional<Integration> integrationOptional = integrationRepository.findById(integrationIdLong);

            Integration integration;
            if (integrationOptional.isEmpty()) {
                integration = new Integration();
            } else {
                integration = integrationOptional.get();
            }

            if (type == null || type.isEmpty()) {
                type = "FULL";
            } else {
                try {
                    GatewayType.valueOf(type);
                } catch (Exception _) {
                    type = "FULL";
                }
            }

            integration.setId(integrationIdLong);
            integration.setName(name);
            integration.setEnvironmentName(environmentName);
            integration.setType(GatewayType.valueOf(type));
            integration.setStage(EnvironmentType.valueOf(stage));
            integration.setDefaultFromComponentType(defaultFromComponentType);
            integration.setDefaultToComponentType(defaultToComponentType);
            integration.setDefaultErrorComponentType(defaultErrorComponentType);

            // An older export has no notes, and then the Integration keeps its description
            Node notes = (Node) xPath.evaluate("//integrations/integration/notes", doc, XPathConstants.NODE);
            if (notes != null) {
                String description = notes.getTextContent();
                integration.setDescription(description.isBlank() ? null : description);
            }

            // create environment variables
            importXMLEnvironmentVariables.setEnvironmentVariablesFromXML(doc, integration);

            integrationRepository.save(integration);

            log.info("Importing integrations finished");

            importXMLMessages.setMessagesFromXML(doc);

            importXMLRoutes.setRoutesFromXML(doc, "routes");

            importXMLRoutes.setRoutesFromXML(doc, "routeConfigurations");

            importXMLConnections.setConnectionsFromXML(doc);

            Map<String, Flow> flows = importXMLFlows.setFlowsFromXML(doc, integrationIdLong);

            importXMLSystems.setSystemsFromXML(doc, integrationIdLong, flows);

            importXMLApis.setApisFromXML(doc, integrationIdLong);

            log.info("Importing finished");
        } else {
            log.error("Can't import integration. No valid integration id found.");
            throw new Exception("Can't import integration. No valid integration id found.");
        }
    }
}
