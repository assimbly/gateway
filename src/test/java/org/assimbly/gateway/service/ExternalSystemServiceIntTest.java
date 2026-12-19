package org.assimbly.gateway.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.assimbly.gateway.domain.enumeration.LineDirection.ENRICH;
import static org.assimbly.gateway.domain.enumeration.LineDirection.FROM_FLOW;
import static org.assimbly.gateway.domain.enumeration.LineDirection.TO_FLOW;

import jakarta.persistence.EntityManager;
import java.util.List;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.LineDirection;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.ChangedFlowDTO;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.assimbly.gateway.service.dto.ExternalSystemDTO.PlacedOn;
import org.assimbly.gateway.service.dto.ExternalSystemLineDTO;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.FlowPositionDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.KeyedStepDTO;
import org.assimbly.gateway.service.dto.StepDTO;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * Systems: defining them, placing them on an Integration's canvas with lines to its Flows, and what happens to those
 * when a Flow or Integration goes (docs/specs/integrations.md, slice 7).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ExternalSystemServiceIntTest {

    @Autowired
    private ExternalSystemService externalSystemService;

    @Autowired
    private IntegrationService integrationService;

    @Autowired
    private FlowService flowService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private LinkRepository linkRepository;

    @Autowired
    private EntityManager entityManager;

    @Test
    void aSystemIsCreatedAndRenamedWithATrimmedName() {
        ExternalSystemDTO created = externalSystemService.create(new ExternalSystemDTO(null, "  SAP ", "Orders and invoices", null));

        assertThat(created.name()).isEqualTo("SAP");
        assertThat(created.description()).isEqualTo("Orders and invoices");

        ExternalSystemDTO renamed = externalSystemService
            .update(created.id(), new ExternalSystemDTO(null, "SAP S/4", null, null))
            .orElseThrow();

        assertThat(renamed).isEqualTo(new ExternalSystemDTO(created.id(), "SAP S/4", null, null));
        assertThat(externalSystemService.findOne(created.id())).contains(renamed);
        assertThat(externalSystemService.update(-1L, renamed)).as("an unknown System").isEmpty();
    }

    @Test
    void aNameIsRequiredAndUniqueInAnyCase() {
        ExternalSystemDTO sap = system("SAP");
        ExternalSystemDTO shop = system("Shop");

        assertThatThrownBy(() -> externalSystemService.create(new ExternalSystemDTO(null, " ", null, null)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A System needs a name.");
        assertThatThrownBy(() -> externalSystemService.create(new ExternalSystemDTO(null, "sap ", null, null)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("There is already a System named \"SAP\".");
        assertThatThrownBy(() -> externalSystemService.update(shop.id(), new ExternalSystemDTO(null, "Sap", null, null)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("There is already a System named \"SAP\".");
        assertThatThrownBy(() -> externalSystemService.create(new ExternalSystemDTO(null, "Exact", "x".repeat(2001), null)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A System's description has at most 2000 characters.");
        assertThatThrownBy(() -> {
            externalSystemService.create(new ExternalSystemDTO(null, "x".repeat(256), null, null));
            entityManager.flush();
        })
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A System's name has at most 255 characters.");
        assertThat(system("x".repeat(255)).name()).hasSize(255);

        assertThat(externalSystemService.update(sap.id(), new ExternalSystemDTO(null, "sap", null, null)))
            .as("a System may change the case of its own name")
            .map(ExternalSystemDTO::name)
            .contains("sap");
    }

    @Test
    void aSystemKeepsItsWebsiteTrimmedAndOnItsPlacements() {
        ExternalSystemDTO created = externalSystemService.create(
            new ExternalSystemDTO(null, "SAP", null, "  https://sap.example.com/orders?view=all ")
        );

        assertThat(created.url()).isEqualTo("https://sap.example.com/orders?view=all");
        assertThat(externalSystemService.findOne(created.id()).orElseThrow().url()).isEqualTo("https://sap.example.com/orders?view=all");

        Integration orders = integration("Order");
        save(orders, placements(placement(null, created, 10.0, 20.0)));
        assertThat(placementsOf(orders))
            .extracting(ExternalSystemPlacementDTO::url)
            .containsExactly("https://sap.example.com/orders?view=all");

        ExternalSystemDTO updated = externalSystemService
            .update(created.id(), new ExternalSystemDTO(null, "SAP", null, "HTTP://sap.example.com:8080"))
            .orElseThrow();
        assertThat(updated.url()).isEqualTo("HTTP://sap.example.com:8080");

        assertThat(externalSystemService.update(created.id(), new ExternalSystemDTO(null, "SAP", null, "  ")))
            .as("a blank url is none")
            .map(ExternalSystemDTO::url)
            .isEmpty();
        assertThat(externalSystemService.findOne(created.id()).orElseThrow().url()).isNull();
    }

    @Test
    void aWebsiteIsAnAbsoluteHttpOrHttpsUrlOfAtMost2048Characters() {
        String notAWebsite = "A System's website is an http or https url, such as https://www.example.com.";
        for (String url : List.of(
            "ftp://files.example.com",
            "javascript:alert(1)",
            "/orders",
            "www.example.com",
            "https://",
            "https:///orders",
            "mailto:sales@example.com",
            "https://exa mple.com"
        )) {
            assertThatThrownBy(() -> externalSystemService.create(new ExternalSystemDTO(null, "Shop", null, url)))
                .as(url)
                .isInstanceOf(ApiRuleException.class)
                .hasMessage(notAWebsite);
        }
        String tooLong = "https://example.com/" + "x".repeat(2049 - "https://example.com/".length());
        assertThatThrownBy(() -> externalSystemService.create(new ExternalSystemDTO(null, "Shop", null, tooLong)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A System's website has at most 2048 characters.");

        ExternalSystemDTO shop = system("Shop");
        assertThatThrownBy(() -> externalSystemService.update(shop.id(), new ExternalSystemDTO(null, "Shop", null, "javascript:alert(1)")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(notAWebsite);
        assertThat(externalSystemService.create(new ExternalSystemDTO(null, "Exact", null, tooLong.substring(0, 2048))))
            .as("2048 characters")
            .extracting(ExternalSystemDTO::url)
            .asString()
            .hasSize(2048);
    }

    @Test
    void aPlacedSystemIsNotDeletedAndTheMessageNamesItsIntegrations() {
        ExternalSystemDTO sap = system("SAP");
        Integration orders = integration("Order");
        Integration invoices = integration("Invoice");
        save(orders, placements(placement(null, sap, 10.0, 20.0)));
        save(invoices, placements(placement(null, sap, 10.0, 20.0)));

        assertThatThrownBy(() -> externalSystemService.delete(sap.id()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("SAP is on the canvas of Invoice and Order. Remove it there first.");
        assertThat(externalSystemService.findOne(sap.id())).isPresent();
    }

    @Test
    void aSystemListsTheIntegrationsItIsPlacedOnByName() {
        ExternalSystemDTO sap = system("SAP");
        ExternalSystemDTO shop = system("Shop");
        Integration orders = integration("Order");
        Integration invoices = integration("Invoice");
        save(orders, placements(placement(null, sap, 10.0, 20.0)));
        save(invoices, placements(placement(null, sap, 10.0, 20.0)));
        List<PlacedOn> placedOn = List.of(new PlacedOn(invoices.getId(), "Invoice"), new PlacedOn(orders.getId(), "Order"));

        assertThat(externalSystemService.findOne(sap.id()).orElseThrow().integrations()).isEqualTo(placedOn);
        assertThat(externalSystemService.findAll())
            .filteredOn(dto -> dto.id().equals(sap.id()))
            .singleElement()
            .extracting(ExternalSystemDTO::integrations)
            .isEqualTo(placedOn);
        assertThat(externalSystemService.findOne(shop.id()).orElseThrow().integrations()).isEmpty();
        assertThat(
            externalSystemService.update(sap.id(), new ExternalSystemDTO(null, "SAP", null, null, List.of(new PlacedOn(-1L, "Other"))))
        )
            .as("ignored on update")
            .map(ExternalSystemDTO::integrations)
            .contains(placedOn);
    }

    @Test
    void aSystemThatIsNotPlacedIsDeleted() {
        ExternalSystemDTO sap = system("SAP");

        assertThat(externalSystemService.delete(sap.id())).isTrue();

        assertThat(externalSystemService.findOne(sap.id())).isEmpty();
        assertThat(externalSystemService.delete(sap.id())).as("a System that is gone").isFalse();
    }

    @Test
    void systemsAreListedByName() {
        system("Warehouse");
        system("Billing");

        assertThat(externalSystemService.findAll()).extracting(ExternalSystemDTO::name).containsSubsequence("Billing", "Warehouse");
    }

    @Test
    void aCanvasSavePlacesSystemsWithTheirLines() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        Flow send = calling(flow(orders), receive);
        ExternalSystemDTO sap = system("SAP");
        ExternalSystemDTO shop = system("Shop");

        save(
            orders,
            placements(placement(null, sap, 10.0, 20.0, line(receive, TO_FLOW), line(send, FROM_FLOW)), placement(null, shop, 30.0, 40.0))
        );

        assertThat(picture(orders)).containsExactly(
            "SAP 10.0,20.0 " + receive.getId() + " TO_FLOW, " + send.getId() + " FROM_FLOW",
            "Shop 30.0,40.0 "
        );
    }

    @Test
    void aCanvasSaveKeepsALineThatEnrichesNextToTheLinesEachWay() {
        Integration orders = integration("Orders");
        Flow enrich = flow(orders);
        ExternalSystemDTO rates = system("Rates");

        save(orders, placements(placement(null, rates, 10.0, 20.0, line(enrich, TO_FLOW), line(enrich, ENRICH), line(enrich, FROM_FLOW))));

        assertThat(picture(orders)).containsExactly(
            "Rates 10.0,20.0 " + enrich.getId() + " TO_FLOW, " + enrich.getId() + " ENRICH, " + enrich.getId() + " FROM_FLOW"
        );
        assertRefused(
            orders,
            "Rates has two lines to Flow " + enrich.getId() + " in the same direction.",
            placement(null, rates, 1.0, 1.0, line(enrich, ENRICH), line(enrich, ENRICH))
        );
    }

    @Test
    void aCanvasSaveMovesReplacesAndRemoves() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        Flow send = calling(flow(orders), receive);
        ExternalSystemDTO sap = system("SAP");
        ExternalSystemDTO shop = system("Shop");
        save(
            orders,
            placements(placement(null, sap, 10.0, 20.0, line(receive, TO_FLOW), line(send, FROM_FLOW)), placement(null, shop, 30.0, 40.0))
        );
        ExternalSystemPlacementDTO placedSap = placementsOf(orders).get(0);
        Long keptLine = placedSap.lines().get(0).id();

        // SAP moves, keeps one line and gets another; Shop is left out
        save(orders, placements(placement(placedSap.id(), sap, 50.0, 60.0, line(receive, TO_FLOW), line(receive, FROM_FLOW))));

        assertThat(picture(orders)).containsExactly("SAP 50.0,60.0 " + receive.getId() + " TO_FLOW, " + receive.getId() + " FROM_FLOW");
        ExternalSystemPlacementDTO movedSap = placementsOf(orders).get(0);
        assertThat(movedSap.id()).isEqualTo(placedSap.id());
        assertThat(movedSap.lines().get(0).id()).as("a line that stays is kept").isEqualTo(keptLine);
        assertThat(externalSystemService.countPlacements(orders.getId())).isEqualTo(1);
    }

    @Test
    void aSystemTakenOffAndPutBackInOneSaveKeepsItsPlacement() {
        Integration orders = integration("Orders");
        ExternalSystemDTO sap = system("SAP");
        save(orders, placements(placement(null, sap, 10.0, 20.0)));
        Long placementId = placementsOf(orders).get(0).id();

        save(orders, placements(placement(null, sap, 70.0, 80.0)));

        assertThat(placementsOf(orders))
            .extracting(ExternalSystemPlacementDTO::id, ExternalSystemPlacementDTO::x)
            .containsExactly(tuple(placementId, 70.0));
    }

    @Test
    void aCanvasWithoutSystemsLeavesThemAsTheyAre() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        ExternalSystemDTO sap = system("SAP");
        save(orders, placements(placement(null, sap, 10.0, 20.0, line(receive, TO_FLOW))));
        List<String> before = picture(orders);

        save(orders, new IntegrationCanvasDTO(List.of(new FlowPositionDTO(receive.getId(), 1.0, 2.0)), null, null));

        assertThat(picture(orders)).isEqualTo(before);
        assertThat(flowRepository.findById(receive.getId()).orElseThrow().getCoordinateX()).isEqualTo(1.0);
    }

    @Test
    void anEmptyListTakesEverySystemOffTheCanvas() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        save(orders, placements(placement(null, system("SAP"), 10.0, 20.0, line(receive, TO_FLOW))));

        save(orders, placements());

        assertThat(picture(orders)).isEmpty();
    }

    @Test
    void anInvalidSystemsPartLeavesPositionsChangedFlowsAndSystemsAsTheyWere() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        Step source = step(receive);
        Flow invoice = flow(integration("Invoices"));
        ExternalSystemDTO sap = system("SAP");
        save(orders, placements(placement(null, sap, 10.0, 20.0, line(receive, TO_FLOW))));
        List<String> systemsBefore = picture(orders);

        StepDTO changed = new StepDTO();
        changed.setId(source.getId());
        changed.setStepType(StepType.SOURCE);
        changed.setComponentType("timer");
        IntegrationCanvasDTO canvas = new IntegrationCanvasDTO(
            List.of(new FlowPositionDTO(receive.getId(), 400.0, 160.0)),
            List.of(new ChangedFlowDTO(receive.getId(), null, List.of(new KeyedStepDTO("a", changed)), null, null)),
            List.of(placement(null, sap, 99.0, 99.0, line(invoice, FROM_FLOW)))
        );

        assertThatThrownBy(() -> integrationService.saveCanvas(orders.getId(), canvas))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("SAP has a line to Flow " + invoice.getId() + ", which is not in this Integration.");

        assertThat(picture(orders)).isEqualTo(systemsBefore);
        Flow found = flowRepository.findById(receive.getId()).orElseThrow();
        assertThat(found.getCoordinateX()).isNull();
        assertThat(found.getVersion()).isNull();
        assertThat(stepRepository.findById(source.getId()).orElseThrow().getComponentType()).isEqualTo("once");
    }

    @Test
    void invalidSystemsAreRefusedWithTheReason() {
        Integration orders = integration("Orders");
        Integration invoices = integration("Invoices");
        Flow receive = flow(orders);
        ExternalSystemDTO sap = system("SAP");
        save(invoices, placements(placement(null, sap, 10.0, 20.0)));
        Long invoicesPlacement = placementsOf(invoices).get(0).id();

        assertRefused(orders, "System -1 does not exist.", new ExternalSystemPlacementDTO(null, -1L, null, null, null, 1.0, 1.0, null));
        assertRefused(orders, "System null does not exist.", new ExternalSystemPlacementDTO(null, null, null, null, null, 1.0, 1.0, null));
        assertRefused(orders, "SAP is on this canvas twice.", placement(null, sap, 1.0, 1.0), placement(null, sap, 2.0, 2.0));
        assertRefused(
            orders,
            "Placement " + invoicesPlacement + " is not the placement of SAP on this canvas.",
            placement(invoicesPlacement, sap, 1.0, 1.0)
        );
        assertRefused(
            orders,
            "SAP has two lines to Flow " + receive.getId() + " in the same direction.",
            placement(null, sap, 1.0, 1.0, line(receive, TO_FLOW), line(receive, TO_FLOW))
        );
        assertRefused(
            orders,
            "SAP's line to Flow " + receive.getId() + " has no direction.",
            placement(null, sap, 1.0, 1.0, new ExternalSystemLineDTO(null, receive.getId(), null))
        );
        assertRefused(
            orders,
            "SAP has a line to Flow -1, which is not in this Integration.",
            placement(null, sap, 1.0, 1.0, new ExternalSystemLineDTO(null, -1L, TO_FLOW))
        );
        assertThat(picture(orders)).isEmpty();
    }

    @Test
    void theSystemsOfAnUnknownIntegrationAreEmpty() {
        assertThat(externalSystemService.findPlacements(-1L)).isEmpty();
    }

    @Test
    void deletingAFlowRemovesItsLines() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        Flow send = calling(flow(orders), receive);
        save(orders, placements(placement(null, system("SAP"), 10.0, 20.0, line(receive, TO_FLOW), line(send, FROM_FLOW))));

        flowService.delete(receive.getId());

        assertThat(picture(orders)).containsExactly("SAP 10.0,20.0 " + send.getId() + " FROM_FLOW");
    }

    @Test
    void movingAFlowToAnotherIntegrationDropsItsLines() {
        Integration orders = integration("Orders");
        Integration invoices = integration("Invoices");
        Flow receive = flow(orders);
        Flow send = calling(flow(orders), receive);
        save(orders, placements(placement(null, system("SAP"), 10.0, 20.0, line(receive, TO_FLOW), line(send, FROM_FLOW))));

        FlowDTO moved = flowService.findOne(receive.getId()).orElseThrow();
        moved.setIntegrationId(invoices.getId());
        flowService.save(moved);

        assertThat(picture(orders)).containsExactly("SAP 10.0,20.0 " + send.getId() + " FROM_FLOW");
    }

    @Test
    void savingAFlowInItsOwnIntegrationKeepsItsLines() {
        Integration orders = integration("Orders");
        Flow receive = flow(orders);
        save(orders, placements(placement(null, system("SAP"), 10.0, 20.0, line(receive, TO_FLOW))));
        List<String> before = picture(orders);

        flowService.save(flowService.findOne(receive.getId()).orElseThrow());

        assertThat(picture(orders)).isEqualTo(before);
    }

    @Test
    void deletingAnIntegrationTakesItsSystemsOffItsCanvas() {
        integration("Invoices");
        Integration orders = integration("Orders");
        ExternalSystemDTO sap = system("SAP");
        save(orders, placements(placement(null, sap, 10.0, 20.0)));

        integrationService.delete(orders.getId());
        entityManager.flush();

        assertThat(integrationRepository.findById(orders.getId())).isEmpty();
        assertThat(externalSystemService.delete(sap.id())).as("SAP is no longer placed").isTrue();
    }

    @Test
    void anIntegrationCountsTheSystemsOnItsCanvas() {
        Integration orders = integration("Orders");
        Integration invoices = integration("Invoices");
        save(orders, placements(placement(null, system("SAP"), 10.0, 20.0), placement(null, system("Shop"), 30.0, 40.0)));

        assertThat(integrationService.findOne(orders.getId()).orElseThrow().getSystemCount()).isEqualTo(2);
        assertThat(integrationService.findOne(invoices.getId()).orElseThrow().getSystemCount()).isZero();
        assertThat(integrationService.findAll())
            .filteredOn(dto -> dto.getId().equals(orders.getId()))
            .singleElement()
            .extracting(IntegrationDTO::getSystemCount)
            .isEqualTo(2L);
    }

    @Test
    void readingACanvasTakesAsManyQueriesForThreeSystemsAsForOneAndLoadsNoFlows() {
        Integration invoices = integration("Invoices");
        save(invoices, placements(placement(null, system("Bank"), 10.0, 20.0, line(flowWithLink(invoices), TO_FLOW))));
        Integration orders = integration("Orders");
        // Each Flow with a line calls this one, so that the Integration is one whole
        Flow called = flowWithLink(orders);
        ExternalSystemPlacementDTO[] wanted = Stream.of("CRM", "SAP", "Shop")
            .map(name ->
                placement(
                    null,
                    system(name),
                    10.0,
                    20.0,
                    line(calling(flowWithLink(orders), called), TO_FLOW),
                    line(calling(flowWithLink(orders), called), FROM_FLOW)
                )
            )
            .toArray(ExternalSystemPlacementDTO[]::new);
        save(orders, placements(wanted));

        // Whether the Integration exists, its placements with their Systems, and their lines
        assertThat(List.of(queries(() -> placementsOf(invoices)), queries(() -> placementsOf(orders)))).containsExactly(3L, 3L);
        assertThat(List.of(loaded(Flow.class), loaded(Step.class), loaded(Link.class)))
            .as("loaded Flows, Steps and Links")
            .containsExactly(0L, 0L, 0L);
    }

    @Test
    void listingIntegrationsTakesAsManyQueriesForManyAsForFew() {
        save(integration("Orders"), placements(placement(null, system("SAP"), 10.0, 20.0)));
        long few = queries(integrationService::findAll);
        save(integration("Invoices"), placements(placement(null, system("Bank"), 10.0, 20.0)));
        save(integration("Returns"), placements(placement(null, system("Shop"), 10.0, 20.0)));

        // The Integrations, and the number of Systems on each
        assertThat(List.of(few, queries(integrationService::findAll))).containsExactly(2L, 2L);
    }

    // The number of queries "read" sends to the database from a fresh persistence context
    private long queries(Supplier<?> read) {
        entityManager.flush();
        entityManager.clear();
        Statistics statistics = statistics();
        boolean enabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        statistics.clear();
        try {
            read.get();
            return statistics.getPrepareStatementCount();
        } finally {
            statistics.setStatisticsEnabled(enabled);
        }
    }

    // How many "entity" rows the last call of queries() loaded
    private long loaded(Class<?> entity) {
        return statistics().getEntityStatistics(entity.getName()).getLoadCount();
    }

    private Statistics statistics() {
        return entityManager.getEntityManagerFactory().unwrap(SessionFactory.class).getStatistics();
    }

    private void assertRefused(Integration integration, String message, ExternalSystemPlacementDTO... wanted) {
        assertThatThrownBy(() -> integrationService.saveCanvas(integration.getId(), placements(wanted)))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(message);
    }

    // Each System on the canvas as "name x,y flowId direction, ...", as the database holds them
    private List<String> picture(Integration integration) {
        return placementsOf(integration)
            .stream()
            .map(
                placement ->
                    placement.name() +
                    " " +
                    placement.x() +
                    "," +
                    placement.y() +
                    " " +
                    String.join(
                        ", ",
                        placement
                            .lines()
                            .stream()
                            .map(line -> line.flowId() + " " + line.direction())
                            .toList()
                    )
            )
            .toList();
    }

    private List<ExternalSystemPlacementDTO> placementsOf(Integration integration) {
        entityManager.flush();
        entityManager.clear();
        return externalSystemService.findPlacements(integration.getId()).orElseThrow();
    }

    // Saves as a request does: from a fresh persistence context, and written to the database before anything is read back
    private void save(Integration integration, IntegrationCanvasDTO canvas) {
        entityManager.flush();
        entityManager.clear();
        assertThat(integrationService.saveCanvas(integration.getId(), canvas)).isTrue();
        entityManager.flush();
        entityManager.clear();
    }

    private static IntegrationCanvasDTO placements(ExternalSystemPlacementDTO... placements) {
        return new IntegrationCanvasDTO(List.of(), null, List.of(placements));
    }

    private static ExternalSystemPlacementDTO placement(
        Long id,
        ExternalSystemDTO system,
        Double x,
        Double y,
        ExternalSystemLineDTO... lines
    ) {
        return new ExternalSystemPlacementDTO(id, system.id(), null, null, null, x, y, List.of(lines));
    }

    private static ExternalSystemLineDTO line(Flow flow, LineDirection direction) {
        return new ExternalSystemLineDTO(null, flow.getId(), direction);
    }

    private ExternalSystemDTO system(String name) {
        return externalSystemService.create(new ExternalSystemDTO(null, name, null, null));
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private Flow flow(Integration integration) {
        Flow flow = new Flow();
        flow.setName("Receive orders");
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flowRepository.save(flow);
    }

    private Flow flowWithLink(Integration integration) {
        Flow flow = flow(integration);
        linkRepository.save(new Link().name("orders").bound("out").transport("sync").step(step(flow)));
        return flow;
    }

    // The sender gets a Call Flow Sink to the receiver, so that the two are joined (ADR 0007)
    private Flow calling(Flow sender, Flow receiver) {
        Step sink = new Step();
        sink.setStepType(StepType.SINK);
        sink.setComponentType("flowlink");
        sink.setOptions("targetFlowId=" + receiver.getId());
        sender.addStep(sink);
        stepRepository.save(sink);
        return sender;
    }

    private Step step(Flow flow) {
        Step step = new Step();
        step.setStepType(StepType.SOURCE);
        step.setComponentType("once");
        flow.addStep(step);
        return stepRepository.save(step);
    }
}
