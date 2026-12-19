package org.assimbly.gateway.config.importing;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpressionException;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.domain.ExternalSystem;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.enumeration.LineDirection;
import org.assimbly.gateway.repository.ExternalSystemRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.assimbly.gateway.service.dto.ExternalSystemLineDTO;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * The Systems on an Integration's canvas, from {@code <integration><properties><systems>} (docs/specs/integrations.md,
 * story 38). A file without that element leaves the canvas's Systems as they are.
 */
@Service
@Transactional
public class ImportXMLSystems {

    private final Logger log = LoggerFactory.getLogger(ImportXMLSystems.class);

    @Autowired
    private ExternalSystemService externalSystemService;

    @Autowired
    private ExternalSystemRepository externalSystemRepository;

    @Autowired
    private FlowRepository flowRepository;

    /**
     * Makes the Systems on the canvas match the file. A System is global, so one with the same name in any case is
     * placed and keeps its description and url; any other is created. What the file gets wrong is skipped with a warning.
     *
     * @param flows the Flows imported from this file by their id in the file, which is what a line names
     */
    public void setSystemsFromXML(Document doc, Long integrationId, Map<String, Flow> flows) throws XPathExpressionException {
        XPath xPath = XPathFactory.newInstance().newXPath();
        Node systemsNode = (Node) xPath.evaluate("//integrations/integration/properties/systems", doc, XPathConstants.NODE);
        if (systemsNode == null) {
            return;
        }
        log.info("Importing systems");

        List<ExternalSystemPlacementDTO> wanted = new ArrayList<>();
        Set<String> names = new HashSet<>();
        NodeList systems = (NodeList) xPath.evaluate("system", systemsNode, XPathConstants.NODESET);
        for (int i = 0; i < systems.getLength(); i++) {
            Node system = systems.item(i);
            String name = xPath.evaluate("name", system).trim();
            if (name.isEmpty()) {
                log.warn("Skipped a System without a name.");
            } else if (!names.add(name.toLowerCase(Locale.ROOT))) {
                log.warn("Skipped System {}: the file has it twice and the first one is imported.", name);
            } else {
                placement(xPath, system, name, flows).ifPresent(wanted::add);
            }
        }

        Set<Long> flowIds = flowRepository.findAllByIntegrationId(integrationId).stream().map(Flow::getId).collect(Collectors.toSet());
        externalSystemService.saveCanvas(integrationId, wanted, flowIds);

        log.info("Importing systems finished");
    }

    /** The System on the canvas; empty when it doesn't exist yet and can't be created. */
    private Optional<ExternalSystemPlacementDTO> placement(
        XPath xPath,
        Node system,
        String name,
        Map<String, Flow> flows
    ) throws XPathExpressionException {
        String description = xPath.evaluate("description", system);
        String url = xPath.evaluate("url", system);
        Optional<Long> existing = externalSystemRepository.findFirstByNameIgnoreCase(name).map(ExternalSystem::getId);
        if (existing.isEmpty() && !fits(name, description)) {
            return Optional.empty();
        }
        Long systemId = existing.orElseGet(() ->
            externalSystemService.create(new ExternalSystemDTO(null, name, description, checkedUrl(url, name))).id()
        );
        Double x = ImportXMLUtil.parseCoordinate(xPath.evaluate("coordinates/x", system));
        Double y = ImportXMLUtil.parseCoordinate(xPath.evaluate("coordinates/y", system));
        // The export writes both coordinates or neither
        if (x == null || y == null) {
            x = null;
            y = null;
        }
        return Optional.of(new ExternalSystemPlacementDTO(null, systemId, name, null, null, x, y, lines(xPath, system, name, flows)));
    }

    private boolean fits(String name, String description) {
        try {
            ExternalSystemService.checkLengths(name, description);
            return true;
        } catch (ApiRuleException e) {
            log.warn("Skipped System {}: {}", name, e.getMessage());
            return false;
        }
    }

    // The url itself is not logged: it may hold a user name and password
    private String checkedUrl(String url, String name) {
        try {
            return ExternalSystemService.checkUrl(url);
        } catch (ApiRuleException e) {
            log.warn("Skipped the url of System {}: {}", name, e.getMessage());
            return null;
        }
    }

    private List<ExternalSystemLineDTO> lines(
        XPath xPath,
        Node system,
        String name,
        Map<String, Flow> flows
    ) throws XPathExpressionException {
        List<ExternalSystemLineDTO> lines = new ArrayList<>();
        Set<String> keys = new HashSet<>();
        NodeList lineNodes = (NodeList) xPath.evaluate("lines/line", system, XPathConstants.NODESET);
        for (int i = 0; i < lineNodes.getLength(); i++) {
            String flowId = xPath.evaluate("flow", lineNodes.item(i)).trim();
            String direction = xPath.evaluate("direction", lineNodes.item(i)).trim();
            Flow flow = flows.get(flowId);
            LineDirection lineDirection = parseDirection(direction);
            if (flow == null) {
                log.warn("Skipped the line of System {} to flow {}: no Flow with that id was imported from this file.", name, flowId);
            } else if (lineDirection == null) {
                log.warn("Skipped the line of System {} to flow {}: \"{}\" is not a direction.", name, flowId, direction);
            } else if (!keys.add(flowId + " " + lineDirection)) {
                log.warn("Skipped the line of System {} to flow {}: the file has it twice.", name, flowId);
            } else {
                lines.add(new ExternalSystemLineDTO(null, flow.getId(), lineDirection));
            }
        }
        return lines;
    }

    private static LineDirection parseDirection(String direction) {
        try {
            return LineDirection.valueOf(direction);
        } catch (IllegalArgumentException _) {
            return null;
        }
    }
}
