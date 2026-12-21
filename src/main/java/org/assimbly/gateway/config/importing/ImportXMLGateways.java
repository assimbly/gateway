package org.assimbly.gateway.config.importing;

import java.util.Map;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpressionException;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.IntegrationService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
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

        log.info("IntegrationId=" + integrationId);

        if (!integrationId.isEmpty()) {
            log.info("Importing integration: " + name);

            Integration integration = integrationRepository
                .findById(integrationIdLong)
                .orElseThrow(() -> new ApiRuleException("Integration " + integrationIdLong + " doesn't exist."));

            integration.setName(name);
            // The settings hold for the whole Gateway, so a file can't change them for the other Integrations
            if (integrationRepository.findFirstByIdNotOrderByIdAsc(integrationIdLong).isEmpty()) {
                settingsFromXML(doc, integration).applyTo(integration);
            }

            // An older export has no notes, and then the Integration keeps its description
            Node notes = (Node) xPath.evaluate("//integrations/integration/notes", doc, XPathConstants.NODE);
            if (notes != null) {
                String description = notes.getTextContent().isBlank() ? null : notes.getTextContent();
                IntegrationService.checkDescription(description);
                integration.setDescription(description);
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

    private static GatewaySettingsDTO settingsFromXML(Document doc, Integration integration) throws XPathExpressionException {
        XPath xPath = XPathFactory.newInstance().newXPath();
        String options = "//integrations/integration/options/";
        return new GatewaySettingsDTO(
            typeOf(xPath.evaluate("//integrations/integration/type", doc)),
            EnvironmentType.valueOf(xPath.evaluate(options + "stage", doc)),
            xPath.evaluate(options + "environment", doc),
            // not in the file
            integration.getConnectorType(),
            orFile(xPath.evaluate(options + "defaultFromComponentType", doc)),
            orFile(xPath.evaluate(options + "defaultToComponentType", doc)),
            orFile(xPath.evaluate(options + "defaultErrorComponentType", doc))
        );
    }

    private static GatewayType typeOf(String type) {
        try {
            return GatewayType.valueOf(type);
        } catch (IllegalArgumentException _) {
            return GatewayType.FULL;
        }
    }

    private static String orFile(String componentType) {
        return componentType.isEmpty() ? "file" : componentType;
    }
}
