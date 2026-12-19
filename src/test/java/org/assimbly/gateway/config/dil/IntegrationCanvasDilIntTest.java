package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.StringReader;
import java.io.StringWriter;
import java.time.Instant;
import java.util.List;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.TransformerFactory;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.stream.StreamResult;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.ExternalSystem;
import org.assimbly.gateway.domain.ExternalSystemLine;
import org.assimbly.gateway.domain.ExternalSystemPlacement;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LineDirection;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.repository.ExternalSystemLineRepository;
import org.assimbly.gateway.repository.ExternalSystemPlacementRepository;
import org.assimbly.gateway.repository.ExternalSystemRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * An Integration's export carries what its canvas shows: the description, each Flow's position and the placed
 * Systems with their lines, and its import restores them (docs/specs/integrations.md, story 38, seam D).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class IntegrationCanvasDilIntTest {

    @Autowired
    private Export dilExport;

    @Autowired
    private Import dilImport;

    @Autowired
    private ExternalSystemService externalSystemService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private ExternalSystemRepository externalSystemRepository;

    @Autowired
    private ExternalSystemPlacementRepository placementRepository;

    @Autowired
    private ExternalSystemLineRepository lineRepository;

    private final XPath xPath = XPathFactory.newInstance().newXPath();

    private Integration integration;
    private Flow positioned;
    private Flow unpositioned;

    @BeforeEach
    void createIntegrationWithFlowsAndSystems() {
        integration = integration("orders");

        positioned = flow("receive", 120.5, 80.0);
        unpositioned = flow("deliver", null, null);

        // Saved in reverse name order, so the export has to sort them.
        place(system("Warehouse", null, null), null, null);
        ExternalSystemPlacement shop = place(system("Shop", "The web shop", "https://shop.example.com"), 155.0, 198.25);
        line(shop, unpositioned, LineDirection.FROM_FLOW);
        line(shop, positioned, LineDirection.TO_FLOW);
    }

    @Test
    void theDescriptionIsTheIntegrationsNotes() throws Exception {
        Document dil = exportIntegration();

        assertThat(xPath.evaluate("/dil/integrations/integration/notes", dil)).isEqualTo("Orders from the shop to the warehouse");
    }

    @Test
    void aFlowWithAPositionCarriesItsCoordinatesAndOneWithoutNone() throws Exception {
        Document dil = exportIntegration();

        Element receive = flowElement(dil, positioned);
        assertThat(xPath.evaluate("coordinates/x", receive)).isEqualTo("120.5");
        assertThat(xPath.evaluate("coordinates/y", receive)).isEqualTo("80");
        assertThat(xPath.evaluate("coordinates", flowElement(dil, unpositioned), XPathConstants.NODE)).isNull();
    }

    @Test
    void theSystemsAreTheIntegrationsPropertiesByNameWithTheirLinesByFlow() throws Exception {
        Document dil = exportIntegration();

        NodeList systems = (NodeList) xPath.evaluate(
            "/dil/integrations/integration/properties/systems/system",
            dil,
            XPathConstants.NODESET
        );
        assertThat(systems.getLength()).isEqualTo(2);

        Element shop = (Element) systems.item(0);
        assertThat(xPath.evaluate("name", shop)).isEqualTo("Shop");
        assertThat(xPath.evaluate("description", shop)).isEqualTo("The web shop");
        assertThat(xPath.evaluate("url", shop)).isEqualTo("https://shop.example.com");
        assertThat(xPath.evaluate("name(description/following-sibling::*[1])", shop))
            .as("the url follows the description")
            .isEqualTo("url");
        assertThat(xPath.evaluate("coordinates/x", shop)).isEqualTo("155");
        assertThat(xPath.evaluate("coordinates/y", shop)).isEqualTo("198.25");
        NodeList lines = (NodeList) xPath.evaluate("lines/line", shop, XPathConstants.NODESET);
        assertThat(lines.getLength()).isEqualTo(2);
        // The Flows were saved in this order, so their ids are too.
        assertLine((Element) lines.item(0), positioned, "TO_FLOW");
        assertLine((Element) lines.item(1), unpositioned, "FROM_FLOW");

        Element warehouse = (Element) systems.item(1);
        assertThat(xPath.evaluate("name", warehouse)).isEqualTo("Warehouse");
        assertThat(xPath.evaluate("description", warehouse, XPathConstants.NODE)).isNull();
        assertThat(xPath.evaluate("url", warehouse, XPathConstants.NODE)).isNull();
        assertThat(xPath.evaluate("coordinates", warehouse, XPathConstants.NODE)).isNull();
        assertThat(xPath.evaluate("lines", warehouse, XPathConstants.NODE)).isNull();
    }

    @Test
    void theDilAFlowStartsWithHasItsPositionButNotTheCanvas() throws Exception {
        Document dil = parse(dilExport.convertDBToFlowConfiguration(positioned.getId(), "application/xml", false));

        assertThat(xPath.evaluate("/dil/integrations/integration/notes", dil, XPathConstants.NODE)).isNull();
        assertThat(xPath.evaluate("/dil/integrations/integration/properties", dil, XPathConstants.NODE)).isNull();
        Element receive = flowElement(dil, positioned);
        assertThat(xPath.evaluate("coordinates/x", receive)).isEqualTo("120.5");
        assertThat(xPath.evaluate("coordinates/y", receive)).isEqualTo("80");
    }

    @Test
    void anImportRestoresTheDescriptionThePositionsAndTheSystemsWithTheirLines() throws Exception {
        String backup = exportIntegrationAsXml();
        integration.setDescription(null);
        externalSystemService.deletePlacements(integration.getId());
        externalSystemRepository.deleteAll(externalSystemRepository.findAll());
        // The Flows come back with new ids, so the lines can only find them through the file's ids
        flowRepository.deleteAll(List.of(positioned, unpositioned));

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", backup);

        assertThat(integrationRepository.findById(integration.getId()).orElseThrow().getDescription()).isEqualTo(
            "Orders from the shop to the warehouse"
        );
        Flow receive = importedFlow("receive");
        assertThat(receive.getId()).isNotEqualTo(positioned.getId());
        assertThat(receive.getCoordinateX()).isEqualTo(120.5);
        assertThat(receive.getCoordinateY()).isEqualTo(80.0);
        Flow deliver = importedFlow("deliver");
        assertThat(deliver.getCoordinateX()).isNull();
        assertThat(deliver.getCoordinateY()).isNull();

        List<ExternalSystemPlacementDTO> placements = placements();
        assertThat(placements).extracting(ExternalSystemPlacementDTO::name).containsExactly("Shop", "Warehouse");
        ExternalSystemPlacementDTO shop = placements.getFirst();
        assertThat(shop.description()).isEqualTo("The web shop");
        assertThat(shop.url()).isEqualTo("https://shop.example.com");
        assertThat(shop.x()).isEqualTo(155.0);
        assertThat(shop.y()).isEqualTo(198.25);
        assertThat(linesByFlowName(shop)).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
        ExternalSystemPlacementDTO warehouse = placements.get(1);
        assertThat(warehouse.description()).isNull();
        assertThat(warehouse.url()).as("its System has no url in the file").isNull();
        assertThat(warehouse.x()).isNull();
        assertThat(warehouse.y()).isNull();
        assertThat(warehouse.lines()).isEmpty();
    }

    @Test
    void aLineThatEnrichesIsExportedWithItsDirectionAndImportedAgain() throws Exception {
        ExternalSystemPlacement shop = placementRepository
            .findAll()
            .stream()
            .filter(placement -> placement.getSystem().getName().equals("Shop"))
            .findFirst()
            .orElseThrow();
        line(shop, positioned, LineDirection.ENRICH);

        Document dil = exportIntegration();
        NodeList lines = (NodeList) xPath.evaluate(
            "/dil/integrations/integration/properties/systems/system[name='Shop']/lines/line",
            dil,
            XPathConstants.NODESET
        );
        assertThat(lines.getLength()).isEqualTo(3);
        assertLine((Element) lines.item(1), positioned, "ENRICH");

        externalSystemService.deletePlacements(integration.getId());
        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

        assertThat(linesByFlowName(placements().getFirst())).containsExactlyInAnyOrder(
            "receive TO_FLOW",
            "receive ENRICH",
            "deliver FROM_FLOW"
        );
    }

    @Test
    void anOlderExportWithoutNotesSystemsOrPositionsLeavesThemAlone() throws Exception {
        Document dil = exportIntegration();
        remove(dil, "/dil/integrations/integration/notes");
        remove(dil, "/dil/integrations/integration/properties");
        remove(dil, "//flows/flow/coordinates");
        positioned.setCoordinateX(1.0);
        positioned.setCoordinateY(2.0);

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

        assertThat(integrationRepository.findById(integration.getId()).orElseThrow().getDescription()).isEqualTo(
            "Orders from the shop to the warehouse"
        );
        Flow receive = flowRepository.findById(positioned.getId()).orElseThrow();
        assertThat(receive.getCoordinateX()).isEqualTo(1.0);
        assertThat(receive.getCoordinateY()).isEqualTo(2.0);
        List<ExternalSystemPlacementDTO> placements = placements();
        assertThat(placements).extracting(ExternalSystemPlacementDTO::name).containsExactly("Shop", "Warehouse");
        assertThat(linesByFlowName(placements.getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
    }

    @Test
    void anExistingSystemIsPlacedWithItsOwnDescriptionAndUrlAndAMissingOneIsCreated() throws Exception {
        String backup = exportIntegrationAsXml();
        externalSystemService.deletePlacements(integration.getId());
        ExternalSystem shop = externalSystemRepository.findFirstByNameIgnoreCase("Shop").orElseThrow();
        shop.setName("SHOP");
        shop.setDescription("Our own shop");
        shop.setUrl(null);
        externalSystemRepository.delete(externalSystemRepository.findFirstByNameIgnoreCase("Warehouse").orElseThrow());

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", backup);

        List<ExternalSystemPlacementDTO> placements = placements();
        assertThat(placements).extracting(ExternalSystemPlacementDTO::name).containsExactly("SHOP", "Warehouse");
        assertThat(placements.getFirst().systemId()).isEqualTo(shop.getId());
        assertThat(placements.getFirst().description()).isEqualTo("Our own shop");
        assertThat(placements.getFirst().url()).as("the file's url is not taken over").isNull();
        assertThat(linesByFlowName(placements.getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
        assertThat(externalSystemRepository.findAll()).extracting(ExternalSystem::getName).containsExactlyInAnyOrder("SHOP", "Warehouse");
    }

    @Test
    void whatTheFileGetsWrongAboutItsSystemsIsSkippedAndTheRestImported() throws Exception {
        Document dil = exportIntegration();
        Element systems = (Element) xPath.evaluate("/dil/integrations/integration/properties/systems", dil, XPathConstants.NODE);
        Element shopLines = (Element) xPath.evaluate("system[name='Shop']/lines", systems, XPathConstants.NODE);
        addLine(shopLines, "not-a-flow", "TO_FLOW");
        addLine(shopLines, positioned.getId().toString(), "SIDEWAYS");
        addLine(shopLines, positioned.getId().toString(), "TO_FLOW");
        Element secondShop = addElement(systems, "system", null);
        addElement(secondShop, "name", "shop");
        addLine(addElement(secondShop, "lines", null), unpositioned.getId().toString(), "TO_FLOW");
        addElement(addElement(systems, "system", null), "description", "No name");
        externalSystemService.deletePlacements(integration.getId());

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

        List<ExternalSystemPlacementDTO> placements = placements();
        assertThat(placements).extracting(ExternalSystemPlacementDTO::name).containsExactly("Shop", "Warehouse");
        assertThat(linesByFlowName(placements.getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
        assertThat(externalSystemRepository.findAll()).extracting(ExternalSystem::getName).containsExactlyInAnyOrder("Shop", "Warehouse");
    }

    @Test
    void aUrlThatIsNotAWebsiteIsSkippedAndItsSystemImported() throws Exception {
        Document dil = exportIntegration();
        Element warehouse = (Element) xPath.evaluate(
            "/dil/integrations/integration/properties/systems/system[name='Warehouse']",
            dil,
            XPathConstants.NODE
        );
        addElement(warehouse, "url", "javascript:alert(1)");
        externalSystemService.deletePlacements(integration.getId());
        externalSystemRepository.deleteAll(externalSystemRepository.findAll());

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

        List<ExternalSystemPlacementDTO> placements = placements();
        assertThat(placements).extracting(ExternalSystemPlacementDTO::name).containsExactly("Shop", "Warehouse");
        assertThat(placements).extracting(ExternalSystemPlacementDTO::url).containsExactly("https://shop.example.com", null);
    }

    @Test
    void aFlowImportedOnItsOwnKeepsItsPosition() throws Exception {
        String flowDil = dilExport.convertDBToFlowConfiguration(positioned.getId(), "application/xml", false);
        positioned.setCoordinateX(1.0);
        positioned.setCoordinateY(2.0);

        dilImport.importFlow(integration.getId(), "application/xml", flowDil, false);

        Flow receive = flowRepository.findById(positioned.getId()).orElseThrow();
        assertThat(receive.getCoordinateX()).isEqualTo(1.0);
        assertThat(receive.getCoordinateY()).isEqualTo(2.0);
        assertThat(linesByFlowName(placements().getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
    }

    @Test
    void aFlowImportedIntoAnotherIntegrationLeavesItsPositionAndLinesBehind() throws Exception {
        String flowDil = dilExport.convertDBToFlowConfiguration(positioned.getId(), "application/xml", false);

        dilImport.importFlow(integration("invoices").getId(), "application/xml", flowDil, false);

        Flow receive = flowRepository.findById(positioned.getId()).orElseThrow();
        assertThat(receive.getIntegration().getName()).isEqualTo("invoices");
        assertThat(linesByFlowName(placements().getFirst())).containsExactly("deliver FROM_FLOW");
        assertThat(receive.getCoordinateX()).isNull();
        assertThat(receive.getCoordinateY()).isNull();
    }

    @Test
    void aBackupImportedIntoAnotherIntegrationTakesItsFlowsWithThePositionsAndLinesOfTheFile() throws Exception {
        String backup = exportIntegrationAsXml();
        positioned.setCoordinateX(1.0);
        unpositioned.setCoordinateX(1.0);
        unpositioned.setCoordinateY(2.0);
        Integration orders = integration;
        integration = integration("invoices");

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", backup);

        assertThat(importedFlow("receive").getCoordinateX()).isEqualTo(120.5);
        assertThat(importedFlow("deliver").getCoordinateX()).as("the old canvas's, as the file has none").isNull();
        assertThat(linesByFlowName(placements().getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
        integration = orders;
        assertThat(placements()).allSatisfy(placement -> assertThat(placement.lines()).isEmpty());
    }

    // Without the test's own transaction, so that the import's transaction really commits or rolls back
    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void aSystemWithATooLongNameOrDescriptionIsSkippedAndTheRestImported() throws Exception {
        try {
            Document dil = exportIntegration();
            Element systems = (Element) xPath.evaluate("/dil/integrations/integration/properties/systems", dil, XPathConstants.NODE);
            Element crm = addElement(systems, "system", null);
            addElement(crm, "name", "CRM");
            addElement(crm, "description", "x".repeat(2001));
            addElement(addElement(systems, "system", null), "name", "x".repeat(256));
            setText(dil, "/dil/integrations/integration/notes", "From the file");
            externalSystemService.deletePlacements(integration.getId());

            dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

            assertThat(integrationRepository.findById(integration.getId()).orElseThrow().getDescription()).isEqualTo("From the file");
            assertThat(placements()).extracting(ExternalSystemPlacementDTO::name).containsExactly("Shop", "Warehouse");
            assertThat(linesByFlowName(placements().getFirst())).containsExactlyInAnyOrder("receive TO_FLOW", "deliver FROM_FLOW");
            assertThat(externalSystemRepository.findAll())
                .extracting(ExternalSystem::getName)
                .containsExactlyInAnyOrder("Shop", "Warehouse");
        } finally {
            externalSystemService.deletePlacements(integration.getId());
            externalSystemRepository.deleteAll();
            flowRepository.deleteAll(flowRepository.findAllByIntegrationId(integration.getId()));
            integrationRepository.deleteById(integration.getId());
        }
    }

    @Test
    void notesOfMoreThan2000CharactersAreRefusedWithTheReason() throws Exception {
        Document dil = exportIntegration();
        setText(dil, "/dil/integrations/integration/notes", "x".repeat(2001));

        assertThatThrownBy(() -> dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("An Integration's description has at most 2000 characters.");
    }

    @Test
    void aCoordinateThatIsNotAFiniteNumberCountsAsNone() throws Exception {
        Document dil = exportIntegration();
        setText(dil, "//flows/flow[name='receive']/coordinates/x", "NaN");
        setText(dil, "//systems/system[name='Shop']/coordinates/y", "1e999");

        dilImport.convertConfigurationToDB(integration.getId(), "application/xml", toXml(dil));

        assertThat(importedFlow("receive").getCoordinateX()).as("it keeps the position it has").isEqualTo(120.5);
        assertThat(placements().getFirst().x()).isNull();
        assertThat(placements().getFirst().y()).isNull();
    }

    private Flow importedFlow(String name) {
        return flowRepository
            .findAllByIntegrationId(integration.getId())
            .stream()
            .filter(flow -> flow.getName().equals(name))
            .findFirst()
            .orElseThrow();
    }

    private List<ExternalSystemPlacementDTO> placements() {
        return externalSystemService.findPlacements(integration.getId()).orElseThrow();
    }

    private List<String> linesByFlowName(ExternalSystemPlacementDTO placement) {
        return placement
            .lines()
            .stream()
            .map(line -> flowRepository.findById(line.flowId()).orElseThrow().getName() + " " + line.direction())
            .toList();
    }

    private void remove(Document dil, String expression) throws Exception {
        NodeList nodes = (NodeList) xPath.evaluate(expression, dil, XPathConstants.NODESET);
        assertThat(nodes.getLength()).isPositive();
        for (int i = 0; i < nodes.getLength(); i++) {
            Node node = nodes.item(i);
            node.getParentNode().removeChild(node);
        }
    }

    private void setText(Document dil, String expression, String text) throws Exception {
        ((Node) xPath.evaluate(expression, dil, XPathConstants.NODE)).setTextContent(text);
    }

    private static void addLine(Element lines, String flowId, String direction) {
        Element line = addElement(lines, "line", null);
        addElement(line, "flow", flowId);
        addElement(line, "direction", direction);
    }

    private static Element addElement(Element parent, String name, String text) {
        Element element = parent.getOwnerDocument().createElement(name);
        if (text != null) {
            element.setTextContent(text);
        }
        parent.appendChild(element);
        return element;
    }

    private static String toXml(Document dil) throws Exception {
        StringWriter xml = new StringWriter();
        TransformerFactory.newInstance().newTransformer().transform(new DOMSource(dil), new StreamResult(xml));
        return xml.toString();
    }

    private void assertLine(Element line, Flow flow, String direction) throws Exception {
        assertThat(xPath.evaluate("flow", line)).isEqualTo(flow.getId().toString());
        assertThat(xPath.evaluate("direction", line)).isEqualTo(direction);
    }

    private Integration integration(String name) {
        Integration created = new Integration();
        created.setName(name);
        created.setType(GatewayType.FULL);
        created.setStage(EnvironmentType.TEST);
        created.setDescription("Orders from the shop to the warehouse");
        return integrationRepository.save(created);
    }

    private Flow flow(String name, Double x, Double y) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        flow.setVersion(1);
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        flow.setCoordinateX(x);
        flow.setCoordinateY(y);
        return flowRepository.save(flow);
    }

    private ExternalSystem system(String name, String description, String url) {
        ExternalSystem system = new ExternalSystem();
        system.setName(name);
        system.setDescription(description);
        system.setUrl(url);
        return externalSystemRepository.save(system);
    }

    private ExternalSystemPlacement place(ExternalSystem system, Double x, Double y) {
        ExternalSystemPlacement placement = new ExternalSystemPlacement();
        placement.setSystem(system);
        placement.setIntegration(integration);
        placement.setCoordinateX(x);
        placement.setCoordinateY(y);
        return placementRepository.save(placement);
    }

    private void line(ExternalSystemPlacement placement, Flow flow, LineDirection direction) {
        ExternalSystemLine line = new ExternalSystemLine();
        line.setPlacement(placement);
        line.setFlow(flow);
        line.setDirection(direction);
        lineRepository.save(line);
    }

    private Document exportIntegration() throws Exception {
        return parse(exportIntegrationAsXml());
    }

    private String exportIntegrationAsXml() throws Exception {
        return dilExport.convertDBToConfiguration(integration.getId(), "application/xml", false);
    }

    private Element flowElement(Document dil, Flow flow) throws Exception {
        return (Element) xPath.evaluate("//flows/flow[id='" + flow.getId() + "']", dil, XPathConstants.NODE);
    }

    private static Document parse(String xml) throws Exception {
        return DocumentBuilderFactory.newInstance()
            .newDocumentBuilder()
            .parse(new InputSource(new StringReader(xml)));
    }
}
