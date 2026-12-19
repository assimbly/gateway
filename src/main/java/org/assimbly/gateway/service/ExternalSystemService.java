package org.assimbly.gateway.service;

import static org.assimbly.gateway.service.CanvasChecks.checkCoordinates;
import static org.assimbly.gateway.service.CanvasChecks.orEmpty;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.assimbly.gateway.domain.ExternalSystem;
import org.assimbly.gateway.domain.ExternalSystemLine;
import org.assimbly.gateway.domain.ExternalSystemPlacement;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.LineDirection;
import org.assimbly.gateway.repository.ExternalSystemLineRepository;
import org.assimbly.gateway.repository.ExternalSystemPlacementRepository;
import org.assimbly.gateway.repository.ExternalSystemPlacementRepository.IntegrationCount;
import org.assimbly.gateway.repository.ExternalSystemRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.assimbly.gateway.service.dto.ExternalSystemLineDTO;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Systems, their placements on Integration canvases and their lines to Flows (docs/specs/integrations.md, slice 7).
 */
@Service
@Transactional
public class ExternalSystemService {

    private static final int MAX_NAME = 255;

    private static final int MAX_DESCRIPTION = 2000;

    private static final int MAX_URL = 2048;

    private static final String NOT_A_WEBSITE = "A System's website is an http or https url, such as https://www.example.com.";

    private final Logger log = LoggerFactory.getLogger(ExternalSystemService.class);

    private final ExternalSystemRepository systemRepository;

    private final ExternalSystemPlacementRepository placementRepository;

    private final ExternalSystemLineRepository lineRepository;

    private final IntegrationRepository integrationRepository;

    private final FlowRepository flowRepository;

    public ExternalSystemService(
        ExternalSystemRepository systemRepository,
        ExternalSystemPlacementRepository placementRepository,
        ExternalSystemLineRepository lineRepository,
        IntegrationRepository integrationRepository,
        FlowRepository flowRepository
    ) {
        this.systemRepository = systemRepository;
        this.placementRepository = placementRepository;
        this.lineRepository = lineRepository;
        this.integrationRepository = integrationRepository;
        this.flowRepository = flowRepository;
    }

    /** Every System by name, each with the Integrations it is placed on. */
    @Transactional(readOnly = true)
    public List<ExternalSystemDTO> findAll() {
        Map<Long, List<ExternalSystemPlacement>> placements = placementRepository
            .findAll()
            .stream()
            .collect(Collectors.groupingBy(placement -> placement.getSystem().getId()));
        return systemRepository
            .findAllByOrderByNameAsc()
            .stream()
            .map(system -> toDto(system, placements.getOrDefault(system.getId(), List.of())))
            .toList();
    }

    @Transactional(readOnly = true)
    public Optional<ExternalSystemDTO> findOne(Long id) {
        return systemRepository.findById(id).map(this::toDto);
    }

    /**
     * Creates a System. Refused without a name, with a name another System has in any case, with a too long name or
     * description, or with a url {@link #checkUrl} refuses.
     */
    public ExternalSystemDTO create(ExternalSystemDTO dto) {
        log.debug("Request to create System : {}", dto);
        return write(new ExternalSystem(), dto);
    }

    /** Updates the "id" System, refused as {@link #create} is; empty when there is no such System. */
    public Optional<ExternalSystemDTO> update(Long id, ExternalSystemDTO dto) {
        log.debug("Request to update System {} : {}", id, dto);
        return systemRepository.findById(id).map(system -> write(system, dto));
    }

    private ExternalSystemDTO write(ExternalSystem system, ExternalSystemDTO dto) {
        String name = dto.name() == null ? "" : dto.name().trim();
        if (name.isEmpty()) {
            throw new ApiRuleException("A System needs a name.");
        }
        // The name is how a System is told apart on every canvas, so "SAP" and "sap" can't both exist
        systemRepository
            .findFirstByNameIgnoreCase(name)
            .filter(other -> !other.getId().equals(system.getId()))
            .ifPresent(other -> {
                throw new ApiRuleException("There is already a System named \"" + other.getName() + "\".");
            });
        String description = dto.description() == null || dto.description().isBlank() ? null : dto.description();
        checkLengths(name, description);
        String url = checkUrl(dto.url());
        system.setName(name);
        system.setDescription(description);
        system.setUrl(url);
        return toDto(systemRepository.save(system));
    }

    /**
     * Refuses a System's name of more than 255 and description of more than 2000 characters. An import checks this
     * before it creates a System, as a refusal by {@link #create} would undo the whole import.
     */
    public static void checkLengths(String name, String description) {
        if (name.length() > MAX_NAME) {
            throw new ApiRuleException("A System's name has at most " + MAX_NAME + " characters.");
        }
        if (description != null && description.length() > MAX_DESCRIPTION) {
            throw new ApiRuleException("A System's description has at most " + MAX_DESCRIPTION + " characters.");
        }
    }

    /**
     * A System's url as it is stored: null when blank, else trimmed. Refused unless it is an absolute http or https url
     * with a host, of at most 2048 characters, as the canvas opens nothing else.
     */
    public static String checkUrl(String url) {
        if (url == null || url.isBlank()) {
            return null;
        }
        String trimmed = url.trim();
        if (trimmed.length() > MAX_URL) {
            throw new ApiRuleException("A System's website has at most " + MAX_URL + " characters.");
        }
        URI uri;
        try {
            uri = new URI(trimmed);
        } catch (URISyntaxException _) {
            throw new ApiRuleException(NOT_A_WEBSITE);
        }
        String scheme = uri.getScheme();
        boolean web = "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
        if (!web || uri.getHost() == null) {
            throw new ApiRuleException(NOT_A_WEBSITE);
        }
        return trimmed;
    }

    /**
     * Deletes the "id" System. Refused while it is on any Integration's canvas, naming those Integrations.
     *
     * @return false when there is no such System
     */
    public boolean delete(Long id) {
        log.debug("Request to delete System : {}", id);
        Optional<ExternalSystem> system = systemRepository.findById(id);
        if (system.isEmpty()) {
            return false;
        }
        // Deleting it there would take it and its lines off a canvas the user isn't looking at
        List<String> integrations = placementRepository
            .findAllBySystemId(id)
            .stream()
            .map(placement -> nameOf(placement.getIntegration()))
            .sorted()
            .toList();
        if (!integrations.isEmpty()) {
            throw new ApiRuleException(
                system.get().getName() + " is on the canvas of " + joined(integrations) + ". Remove it there first."
            );
        }
        systemRepository.delete(system.get());
        return true;
    }

    /** The Systems on the canvas of the "integrationId" Integration, by name; empty when there is no such Integration. */
    @Transactional(readOnly = true)
    public Optional<List<ExternalSystemPlacementDTO>> findPlacements(Long integrationId) {
        if (!integrationRepository.existsById(integrationId)) {
            return Optional.empty();
        }
        List<ExternalSystemPlacement> placements = placementRepository.findAllByIntegrationIdOrderBySystemNameAsc(integrationId);
        Map<Long, List<ExternalSystemLine>> lines = lineRepository
            .findAllByPlacementIntegrationIdOrderByIdAsc(integrationId)
            .stream()
            .collect(Collectors.groupingBy(line -> line.getPlacement().getId()));
        return Optional.of(
            placements
                .stream()
                .map(placement -> toDto(placement, lines.getOrDefault(placement.getId(), List.of())))
                .toList()
        );
    }

    @Transactional(readOnly = true)
    public long countPlacements(Long integrationId) {
        return placementRepository.countByIntegrationId(integrationId);
    }

    /** The number of Systems on the canvas of each Integration, by its id; one without Systems is left out. */
    @Transactional(readOnly = true)
    public Map<Long, Long> countPlacements() {
        return placementRepository
            .countPerIntegration()
            .stream()
            .collect(Collectors.toMap(IntegrationCount::getIntegrationId, IntegrationCount::getPlacements));
    }

    /**
     * Makes the Systems on the canvas of the "integrationId" Integration match {@code wanted}, the complete wanted
     * state: new placements are made, placed ones move and get exactly the wanted lines, and those left out go with
     * their lines. Everything is checked before anything is written. Refused for an unknown System, the same System
     * twice, a placement id that is not that System's placement on this canvas, a coordinate that is not a finite
     * number, a null entry in a list, a line without a direction or twice the same line, and a line to a Flow that is
     * not in this Integration.
     * <p>
     * The canvas also draws the Flows of other Integrations that exchange messages with its own, but only their Steps
     * tell which ones those are, and only the frontend reads Channels from Steps. So a line to such a Flow is refused
     * for now.
     *
     * @param flowIds the ids of the Flows of this Integration
     */
    public void saveCanvas(Long integrationId, List<ExternalSystemPlacementDTO> wanted, Set<Long> flowIds) {
        Map<Long, ExternalSystemPlacement> stored = placementRepository
            .findAllByIntegrationIdOrderBySystemNameAsc(integrationId)
            .stream()
            .collect(Collectors.toMap(placement -> placement.getSystem().getId(), Function.identity()));
        Map<Long, ExternalSystem> systems = checkPlacements(wanted, stored, flowIds);

        Integration integration = integrationRepository.getReferenceById(integrationId);
        for (ExternalSystemPlacementDTO dto : wanted) {
            // A System is on a canvas at most once, so one placed again in the same save keeps its placement
            ExternalSystemPlacement placement = Optional.ofNullable(stored.remove(dto.systemId())).orElseGet(ExternalSystemPlacement::new);
            placement.setSystem(systems.get(dto.systemId()));
            placement.setIntegration(integration);
            placement.setCoordinateX(dto.x());
            placement.setCoordinateY(dto.y());
            saveLines(placementRepository.save(placement), orEmpty(dto.lines()));
        }
        stored.values().forEach(this::deletePlacement);
    }

    private Map<Long, ExternalSystem> checkPlacements(
        List<ExternalSystemPlacementDTO> wanted,
        Map<Long, ExternalSystemPlacement> stored,
        Set<Long> flowIds
    ) {
        Map<Long, ExternalSystem> systems = new HashMap<>();
        for (ExternalSystemPlacementDTO placement : orEmpty(wanted)) {
            ExternalSystem system = Optional.ofNullable(placement.systemId())
                .flatMap(systemRepository::findById)
                .orElseThrow(() -> new ApiRuleException("System " + placement.systemId() + " does not exist."));
            if (systems.put(system.getId(), system) != null) {
                throw new ApiRuleException(system.getName() + " is on this canvas twice.");
            }
            ExternalSystemPlacement own = stored.get(system.getId());
            if (placement.id() != null && (own == null || !own.getId().equals(placement.id()))) {
                throw new ApiRuleException(
                    "Placement " + placement.id() + " is not the placement of " + system.getName() + " on this canvas."
                );
            }
            checkCoordinates(system.getName(), placement.x(), placement.y());
            checkLines(system, orEmpty(placement.lines()), flowIds);
        }
        return systems;
    }

    private static void checkLines(ExternalSystem system, List<ExternalSystemLineDTO> lines, Set<Long> flowIds) {
        Set<String> keys = new HashSet<>();
        for (ExternalSystemLineDTO line : lines) {
            if (!flowIds.contains(line.flowId())) {
                throw new ApiRuleException(
                    system.getName() + " has a line to Flow " + line.flowId() + ", which is not in this Integration."
                );
            }
            if (line.direction() == null) {
                throw new ApiRuleException(system.getName() + "'s line to Flow " + line.flowId() + " has no direction.");
            }
            if (!keys.add(key(line.flowId(), line.direction()))) {
                throw new ApiRuleException(system.getName() + " has two lines to Flow " + line.flowId() + " in the same direction.");
            }
        }
    }

    // Lines that stay are left as they are: Hibernate inserts before it deletes, so writing one again would break the unique constraint
    private void saveLines(ExternalSystemPlacement placement, List<ExternalSystemLineDTO> wanted) {
        Set<String> wantedKeys = wanted
            .stream()
            .map(line -> key(line.flowId(), line.direction()))
            .collect(Collectors.toSet());
        Set<String> kept = new HashSet<>();
        for (ExternalSystemLine line : lineRepository.findAllByPlacementIdOrderByIdAsc(placement.getId())) {
            String key = key(line.getFlow().getId(), line.getDirection());
            if (wantedKeys.contains(key)) {
                kept.add(key);
            } else {
                lineRepository.delete(line);
            }
        }
        wanted
            .stream()
            .filter(dto -> !kept.contains(key(dto.flowId(), dto.direction())))
            .forEach(dto -> {
                ExternalSystemLine line = new ExternalSystemLine();
                line.setPlacement(placement);
                line.setFlow(flowRepository.getReferenceById(dto.flowId()));
                line.setDirection(dto.direction());
                lineRepository.save(line);
            });
    }

    /** Deletes the placements on the "integrationId" Integration's canvas, with their lines. */
    public void deletePlacements(Long integrationId) {
        placementRepository.findAllByIntegrationIdOrderBySystemNameAsc(integrationId).forEach(this::deletePlacement);
    }

    /** Deletes the lines of the "flowId" Flow, which must go before the Flow does. */
    public void deleteLines(Long flowId) {
        lineRepository.deleteByFlowId(flowId);
    }

    /** Deletes the lines of the "flowId" Flow on the "integrationId" Integration's canvas, which it is leaving. */
    public void deleteLines(Long flowId, Long integrationId) {
        lineRepository.deleteByFlowIdAndPlacementIntegrationId(flowId, integrationId);
    }

    private void deletePlacement(ExternalSystemPlacement placement) {
        lineRepository.deleteByPlacementId(placement.getId());
        placementRepository.delete(placement);
    }

    private static ExternalSystemPlacementDTO toDto(ExternalSystemPlacement placement, List<ExternalSystemLine> lines) {
        ExternalSystem system = placement.getSystem();
        return new ExternalSystemPlacementDTO(
            placement.getId(),
            system.getId(),
            system.getName(),
            system.getDescription(),
            system.getUrl(),
            placement.getCoordinateX(),
            placement.getCoordinateY(),
            lines
                .stream()
                .map(line -> new ExternalSystemLineDTO(line.getId(), line.getFlow().getId(), line.getDirection()))
                .toList()
        );
    }

    private ExternalSystemDTO toDto(ExternalSystem system) {
        return toDto(system, placementRepository.findAllBySystemId(system.getId()));
    }

    private static ExternalSystemDTO toDto(ExternalSystem system, List<ExternalSystemPlacement> placements) {
        List<ExternalSystemDTO.PlacedOn> integrations = placements
            .stream()
            .map(ExternalSystemPlacement::getIntegration)
            .map(integration -> new ExternalSystemDTO.PlacedOn(integration.getId(), nameOf(integration)))
            .sorted(Comparator.comparing(ExternalSystemDTO.PlacedOn::name, String.CASE_INSENSITIVE_ORDER))
            .toList();
        return new ExternalSystemDTO(system.getId(), system.getName(), system.getDescription(), system.getUrl(), integrations);
    }

    private static String nameOf(Integration integration) {
        return Objects.requireNonNullElse(integration.getName(), "Integration " + integration.getId());
    }

    // "Order", "Invoice and Order", "Invoice, Order and Shipping"
    private static String joined(List<String> names) {
        int last = names.size() - 1;
        return last == 0 ? names.getFirst() : String.join(", ", names.subList(0, last)) + " and " + names.get(last);
    }

    private static String key(Long flowId, LineDirection direction) {
        return flowId + " " + direction;
    }
}
