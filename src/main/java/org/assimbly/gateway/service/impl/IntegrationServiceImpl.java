package org.assimbly.gateway.service.impl;

import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.IntegrationService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.ChangedFlowDTO;
import org.assimbly.gateway.service.dto.FlowPositionDTO;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.KeyedLinkDTO;
import org.assimbly.gateway.service.dto.KeyedStepDTO;
import org.assimbly.gateway.service.mapper.IntegrationMapper;
import org.assimbly.gateway.service.mapper.StepMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service Implementation for managing Integration.
 */
@Service
@Transactional
public class IntegrationServiceImpl implements IntegrationService {

    private final Logger log = LoggerFactory.getLogger(IntegrationServiceImpl.class);

    private final IntegrationRepository integrationRepository;

    private final IntegrationMapper integrationMapper;

    private final FlowRepository flowRepository;

    private final StepRepository stepRepository;

    private final StepMapper stepMapper;

    private final LinkRepository linkRepository;

    private final ExternalSystemService externalSystemService;

    public IntegrationServiceImpl(
        IntegrationRepository integrationRepository,
        IntegrationMapper integrationMapper,
        FlowRepository flowRepository,
        StepRepository stepRepository,
        StepMapper stepMapper,
        LinkRepository linkRepository,
        ExternalSystemService externalSystemService
    ) {
        this.integrationRepository = integrationRepository;
        this.integrationMapper = integrationMapper;
        this.flowRepository = flowRepository;
        this.stepRepository = stepRepository;
        this.stepMapper = stepMapper;
        this.linkRepository = linkRepository;
        this.externalSystemService = externalSystemService;
    }

    /**
     * Save a integration. A new one takes over each Gateway setting it leaves empty from the existing Integrations,
     * or, as the first, from the settings first start uses.
     *
     * @param integrationDTO the entity to save
     * @return the persisted entity
     */
    @Override
    public IntegrationDTO save(IntegrationDTO integrationDTO) {
        log.debug("Request to save Integration : {}", integrationDTO);

        Integration integration = integrationMapper.toEntity(integrationDTO);
        if (integration.getId() == null) {
            GatewaySettingsDTO settings = integrationRepository
                .findFirstByOrderByIdAsc()
                .map(IntegrationServiceImpl::settingsOf)
                .orElse(GatewaySettingsDTO.FIRST_START);
            takeOverGatewaySettings(integration, settings);
        }
        return toDto(integrationRepository.save(integration));
    }

    private IntegrationDTO toDto(Integration integration) {
        IntegrationDTO dto = integrationMapper.toDto(integration);
        dto.setSystemCount(externalSystemService.countPlacements(integration.getId()));
        return dto;
    }

    // The Gateway settings hold for every Integration, and every export and Flow start reads its type and stage,
    // so a new one starts with them rather than with nothing
    private static void takeOverGatewaySettings(Integration integration, GatewaySettingsDTO settings) {
        integration.setType(orElse(integration.getType(), settings.type()));
        integration.setStage(orElse(integration.getStage(), settings.stage()));
        integration.setEnvironmentName(orElse(integration.getEnvironmentName(), settings.environmentName()));
        integration.setConnectorType(orElse(integration.getConnectorType(), settings.connectorType()));
        integration.setDefaultFromComponentType(orElse(integration.getDefaultFromComponentType(), settings.defaultFromComponentType()));
        integration.setDefaultToComponentType(orElse(integration.getDefaultToComponentType(), settings.defaultToComponentType()));
        integration.setDefaultErrorComponentType(orElse(integration.getDefaultErrorComponentType(), settings.defaultErrorComponentType()));
    }

    private static GatewaySettingsDTO settingsOf(Integration integration) {
        return new GatewaySettingsDTO(
            integration.getType(),
            integration.getStage(),
            integration.getEnvironmentName(),
            integration.getConnectorType(),
            integration.getDefaultFromComponentType(),
            integration.getDefaultToComponentType(),
            integration.getDefaultErrorComponentType()
        );
    }

    private static <T> T orElse(T value, T fallback) {
        boolean empty = value == null || (value instanceof String text && text.isBlank());
        return empty ? fallback : value;
    }

    /**
     * Get all the integrations.
     *
     * @return the list of entities
     */
    @Override
    @Transactional(readOnly = true)
    public List<IntegrationDTO> findAll() {
        log.debug("Request to get all Integrations");
        return integrationRepository.findAll().stream().map(this::toDto).collect(Collectors.toCollection(LinkedList::new));
    }

    /**
     * Get one integration by id.
     *
     * @param id the id of the entity
     * @return the entity
     */
    @Override
    @Transactional(readOnly = true)
    public Optional<IntegrationDTO> findOne(Long id) {
        log.debug("Request to get Integration : {}", id);
        return integrationRepository.findById(id).map(this::toDto);
    }

    /**
     * Delete the integration by id.
     *
     * @param id the id of the entity
     */
    @Override
    public void delete(Long id) {
        log.debug("Request to delete Integration : {}", id);
        // The Gateway settings live on the Integrations, so without one they would be lost.
        // Checked first: when the Flows are gone, this is the reason that still holds.
        if (integrationRepository.count() == 1 && integrationRepository.existsById(id)) {
            throw new ApiRuleException(
                "This is the Gateway's only Integration. A Gateway keeps at least one, because it holds the Gateway settings."
            );
        }
        // Deleting an Integration must never take a process's Flows with it by accident
        long flows = flowRepository.countByIntegrationId(id);
        if (flows > 0) {
            throw new ApiRuleException(
                "This Integration still has " +
                    flows +
                    (flows == 1 ? " Flow" : " Flows") +
                    ". Move them to another Integration or delete them first."
            );
        }
        externalSystemService.deletePlacements(id);
        integrationRepository.deleteById(id);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<GatewaySettingsDTO> findGatewaySettings() {
        return integrationRepository.findFirstByOrderByIdAsc().map(IntegrationServiceImpl::settingsOf);
    }

    @Override
    public GatewaySettingsDTO saveGatewaySettings(GatewaySettingsDTO settings) {
        log.debug("Request to save the Gateway settings : {}", settings);
        // Every export and every Flow start reads the type and stage of each Integration
        if (settings.type() == null || settings.stage() == null) {
            throw new ApiRuleException("The Gateway settings need both a type and a stage.");
        }
        List<Integration> integrations = integrationRepository.findAll();
        integrations.forEach(integration -> {
            integration.setType(settings.type());
            integration.setStage(settings.stage());
            integration.setEnvironmentName(settings.environmentName());
            integration.setConnectorType(settings.connectorType());
            integration.setDefaultFromComponentType(settings.defaultFromComponentType());
            integration.setDefaultToComponentType(settings.defaultToComponentType());
            integration.setDefaultErrorComponentType(settings.defaultErrorComponentType());
        });
        integrationRepository.saveAll(integrations);
        return settings;
    }

    @Override
    public boolean saveCanvas(Long integrationId, IntegrationCanvasDTO canvas) {
        log.debug("Request to save the canvas of Integration {} : {}", integrationId, canvas);
        if (!integrationRepository.existsById(integrationId)) {
            return false;
        }
        List<FlowPositionDTO> positions = orEmpty(canvas.flows());
        List<ChangedFlowDTO> changes = orEmpty(canvas.changedFlows());
        Map<Long, Flow> flows = flowRepository
            .findAllByIntegrationId(integrationId)
            .stream()
            .collect(Collectors.toMap(Flow::getId, Function.identity()));

        // Everything is checked before anything is written, so a refused canvas leaves every Flow as it was
        checkPositions(positions, flows);
        Map<Long, Flow> changedFlows = checkChangedFlows(changes);
        // Last, because it writes its part as soon as that is checked; the positions and changed Flows are checked by now
        if (canvas.systems() != null) {
            externalSystemService.saveCanvas(integrationId, canvas.systems(), flows.keySet());
        }

        List<Flow> moved = positions
            .stream()
            .map(position -> {
                Flow flow = flows.get(position.id());
                flow.setCoordinateX(position.x());
                flow.setCoordinateY(position.y());
                return flow;
            })
            .toList();
        flowRepository.saveAll(moved);
        changes.forEach(change -> saveChangedFlow(changedFlows.get(change.id()), change));
        return true;
    }

    private static void checkPositions(List<FlowPositionDTO> positions, Map<Long, Flow> flows) {
        for (FlowPositionDTO position : positions) {
            if (!flows.containsKey(position.id())) {
                throw new ApiRuleException("Flow " + position.id() + " is not in this Integration.");
            }
            if (position.x() == null || position.y() == null) {
                throw new ApiRuleException("Flow " + position.id() + " needs both an x and a y.");
            }
        }
    }

    // A changed Flow may be in another Integration: changing a Channel's kind rewrites every sender
    private Map<Long, Flow> checkChangedFlows(List<ChangedFlowDTO> changes) {
        Map<Long, Flow> flows = new HashMap<>();
        for (ChangedFlowDTO change : changes) {
            Flow flow = Optional.ofNullable(change.id())
                .flatMap(flowRepository::findById)
                .orElseThrow(() -> new ApiRuleException("Flow " + change.id() + " does not exist."));
            if (flows.put(flow.getId(), flow) != null) {
                throw new ApiRuleException("Flow " + flow.getId() + " is changed twice in one save.");
            }
            Set<String> keys = checkSteps(flow.getId(), change);
            checkLinks(flow.getId(), orEmpty(change.links()), keys);
        }
        return flows;
    }

    /** Checks the Steps of a changed Flow and returns their keys. */
    private Set<String> checkSteps(Long flowId, ChangedFlowDTO change) {
        Set<Long> stepIds = stepRepository.findByFlowId(flowId).stream().map(Step::getId).collect(Collectors.toSet());
        List<Long> deleted = orEmpty(change.deletedStepIds());
        Set<String> keys = new HashSet<>();
        for (KeyedStepDTO keyed : orEmpty(change.steps())) {
            Long id = keyed.step() == null ? null : keyed.step().getId();
            if (keyed.key() == null || keyed.key().isBlank()) {
                throw new ApiRuleException("Flow " + flowId + " has a Step without a key.");
            }
            if (!keys.add(keyed.key())) {
                throw new ApiRuleException("Flow " + flowId + " has two Steps with the key \"" + keyed.key() + "\".");
            }
            if (keyed.step() == null || keyed.step().getStepType() == null) {
                throw new ApiRuleException("Flow " + flowId + " needs a Step type for Step \"" + keyed.key() + "\".");
            }
            if (id != null && !stepIds.contains(id)) {
                throw new ApiRuleException("Flow " + flowId + " has no Step " + id + ".");
            }
            if (id != null && deleted.contains(id)) {
                throw new ApiRuleException("Flow " + flowId + " both changes and deletes Step " + id + ".");
            }
        }
        deleted
            .stream()
            .filter(id -> !stepIds.contains(id))
            .findFirst()
            .ifPresent(id -> {
                throw new ApiRuleException("Flow " + flowId + " has no Step " + id + " to delete.");
            });
        return keys;
    }

    private static void checkLinks(Long flowId, List<KeyedLinkDTO> links, Set<String> keys) {
        for (KeyedLinkDTO link : links) {
            String end = !keys.contains(link.from()) ? "from \"" + link.from() : !keys.contains(link.to()) ? "to \"" + link.to() : null;
            if (end != null) {
                throw new ApiRuleException("Flow " + flowId + " has a Link " + end + "\", which is not the key of one of its Steps.");
            }
        }
    }

    // Steps of the Flow that the change names in neither list, such as its error handler Step, keep their Links
    private void saveChangedFlow(Flow flow, ChangedFlowDTO change) {
        // A Draft can't run, so it is never started automatically, as when the Flow editor saves one
        if (Boolean.TRUE.equals(change.draft())) {
            flow.setAutoStart(false);
        }
        // A new version, as when the Flow editor saves the Flow: the Flows list and the DIL export show both
        flow.setVersion(flow.getVersion() == null ? 1 : flow.getVersion() + 1);
        flow.setLastModified(Instant.now());
        List<KeyedStepDTO> keyedSteps = orEmpty(change.steps());
        List<Long> deleted = orEmpty(change.deletedStepIds());
        keyedSteps
            .stream()
            .map(keyed -> keyed.step().getId())
            .filter(Objects::nonNull)
            .forEach(linkRepository::deleteByStepId);

        Map<String, Step> steps = new HashMap<>();
        for (KeyedStepDTO keyed : keyedSteps) {
            Step step = stepMapper.toEntity(keyed.step());
            step.setFlow(flow);
            steps.put(keyed.key(), stepRepository.save(step));
        }
        // A deleted Step takes its Links along. Deleting them first would leave the loaded Step holding Links that are
        // already gone, and deleting the Step then fails on them once two or more Steps go.
        deleted.forEach(stepRepository::deleteById);
        orEmpty(change.links()).forEach(link -> saveLink(flow, link, steps));
    }

    // Mirrors linksToSave in src/main/webapp/app/entities/flow/designer/flow-graph.ts, which the Flow editor saves
    // through the Link resource: keep the two in step. Like there, a blank pattern, rule, language or expression is left out.
    private void saveLink(Flow flow, KeyedLinkDTO link, Map<String, Step> steps) {
        Step from = steps.get(link.from());
        Step to = steps.get(link.to());
        String name = flow.getId() + "-" + to.getId();
        Link out = new Link()
            .name(name)
            .bound("out")
            .transport(link.transport())
            .step(from)
            .pattern(orElse(link.pattern(), null))
            .rule(orElse(link.rule(), null))
            .language(orElse(link.language(), null))
            .expression(orElse(link.expression(), null));
        Link in = new Link().name(name).bound("in").transport(link.transport()).step(to);
        linkRepository.saveAll(List.of(out, in));
    }

    private static <T> List<T> orEmpty(List<T> list) {
        return list == null ? List.of() : list;
    }
}
