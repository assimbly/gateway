package org.assimbly.gateway.service.impl;

import static org.assimbly.gateway.service.CanvasChecks.checkCoordinates;
import static org.assimbly.gateway.service.CanvasChecks.orEmpty;

import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.assimbly.gateway.domain.DataMapping;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Link;
import org.assimbly.gateway.domain.Script;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.repository.ApiRepository;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.LinkRepository;
import org.assimbly.gateway.repository.ScriptRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.FlowService;
import org.assimbly.gateway.service.IntegrationChannels;
import org.assimbly.gateway.service.IntegrationChannels.ChannelFlow;
import org.assimbly.gateway.service.IntegrationChannels.ChannelStep;
import org.assimbly.gateway.service.IntegrationService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.api.ApiService;
import org.assimbly.gateway.service.api.HandlerFlows;
import org.assimbly.gateway.service.dto.ApiDTO;
import org.assimbly.gateway.service.dto.ApiOperationDTO;
import org.assimbly.gateway.service.dto.ChangedFlowDTO;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.FlowPositionDTO;
import org.assimbly.gateway.service.dto.FlowRoleDTO;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.KeyedLinkDTO;
import org.assimbly.gateway.service.dto.KeyedStepDTO;
import org.assimbly.gateway.service.dto.NewApiDTO;
import org.assimbly.gateway.service.dto.NewFlowDTO;
import org.assimbly.gateway.service.mapper.FlowMapper;
import org.assimbly.gateway.service.mapper.IntegrationMapper;
import org.assimbly.gateway.service.mapper.StepMapper;
import org.assimbly.integrationrest.IntegrationRuntime;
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

    private final FlowMapper flowMapper;

    private final EntityManager entityManager;

    private final ApiService apiService;

    private final HandlerFlows handlerFlows;

    private final ApiRepository apiRepository;

    private final FlowService flowService;

    private final IntegrationRuntime integrationRuntime;

    private final DataMappingRepository dataMappingRepository;

    private final ScriptRepository scriptRepository;

    private final EnvironmentVariablesRepository environmentVariablesRepository;

    /** The status words of the runtime for a Flow that runs or is paused, as the Flows list reads them (flow-status.ts). */
    private static final Set<String> RUNNING = Set.of("started", "starting", "resumed", "restarted", "restarting");

    private static final Set<String> PAUSED = Set.of("suspended", "suspending", "paused");

    /** The editor types a Flow added on the canvas can have: those built on the canvas from the Steps it starts with. */
    private static final Set<String> CANVAS_EDITOR_TYPES = Set.of("visual", "mapper");

    private static final String NEW_FLOW = "The new Flow";

    public IntegrationServiceImpl(
        IntegrationRepository integrationRepository,
        IntegrationMapper integrationMapper,
        FlowRepository flowRepository,
        StepRepository stepRepository,
        StepMapper stepMapper,
        LinkRepository linkRepository,
        ExternalSystemService externalSystemService,
        FlowMapper flowMapper,
        EntityManager entityManager,
        ApiService apiService,
        HandlerFlows handlerFlows,
        ApiRepository apiRepository,
        FlowService flowService,
        IntegrationRuntime integrationRuntime,
        DataMappingRepository dataMappingRepository,
        ScriptRepository scriptRepository,
        EnvironmentVariablesRepository environmentVariablesRepository
    ) {
        this.integrationRepository = integrationRepository;
        this.integrationMapper = integrationMapper;
        this.flowRepository = flowRepository;
        this.stepRepository = stepRepository;
        this.stepMapper = stepMapper;
        this.linkRepository = linkRepository;
        this.externalSystemService = externalSystemService;
        this.flowMapper = flowMapper;
        this.entityManager = entityManager;
        this.apiService = apiService;
        this.handlerFlows = handlerFlows;
        this.apiRepository = apiRepository;
        this.flowService = flowService;
        this.integrationRuntime = integrationRuntime;
        this.dataMappingRepository = dataMappingRepository;
        this.scriptRepository = scriptRepository;
        this.environmentVariablesRepository = environmentVariablesRepository;
    }

    /**
     * Save a integration. Its Gateway settings are not changed here, as they hold for every Integration and only
     * {@link #saveGatewaySettings} writes them: an update changes the name and description, and a new one takes over
     * the settings of the existing Integrations. Only the first Integration keeps the settings it is given, with those
     * first start uses for the ones it leaves empty. Refused when the one to update doesn't exist, or when the
     * description is too long.
     *
     * @param integrationDTO the entity to save
     * @return the persisted entity
     */
    @Override
    public IntegrationDTO save(IntegrationDTO integrationDTO) {
        log.debug("Request to save Integration : {}", integrationDTO);

        String description = integrationDTO.getDescription();
        IntegrationService.checkDescription(description);
        Long id = integrationDTO.getId();
        Integration integration = id == null ? newIntegration(integrationDTO) : existingIntegration(id);
        integration.setName(integrationDTO.getName());
        integration.setDescription(description);
        return toDto(integrationRepository.save(integration));
    }

    private Integration existingIntegration(Long id) {
        return integrationRepository.findById(id).orElseThrow(() -> new ApiRuleException("Integration " + id + " doesn't exist."));
    }

    private Integration newIntegration(IntegrationDTO integrationDTO) {
        Integration integration = integrationMapper.toEntity(integrationDTO);
        integrationRepository
            .findFirstByOrderByIdAsc()
            .map(GatewaySettingsDTO::of)
            .orElseGet(() -> orFirstStart(GatewaySettingsDTO.of(integration)))
            .applyTo(integration);
        return integration;
    }

    private IntegrationDTO toDto(Integration integration) {
        return toDto(integration, externalSystemService.countPlacements(integration.getId()), defaultIntegrationId());
    }

    private IntegrationDTO toDto(Integration integration, long systemCount, Long defaultIntegrationId) {
        IntegrationDTO dto = integrationMapper.toDto(integration);
        dto.setSystemCount(systemCount);
        dto.setStandalone(Objects.equals(integration.getId(), defaultIntegrationId));
        return dto;
    }

    // The Default Integration is the oldest one. It is not stored: it can't be deleted, so which one it is never changes.
    private Long defaultIntegrationId() {
        return integrationRepository.findFirstByOrderByIdAsc().map(Integration::getId).orElse(null);
    }

    // Every export and Flow start reads the type and stage, so the first Integration can't leave them empty
    private static GatewaySettingsDTO orFirstStart(GatewaySettingsDTO settings) {
        GatewaySettingsDTO defaults = GatewaySettingsDTO.FIRST_START;
        return new GatewaySettingsDTO(
            orElse(settings.type(), defaults.type()),
            orElse(settings.stage(), defaults.stage()),
            orElse(settings.environmentName(), defaults.environmentName()),
            orElse(settings.connectorType(), defaults.connectorType()),
            orElse(settings.defaultFromComponentType(), defaults.defaultFromComponentType()),
            orElse(settings.defaultToComponentType(), defaults.defaultToComponentType()),
            orElse(settings.defaultErrorComponentType(), defaults.defaultErrorComponentType())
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
        Map<Long, Long> systemCounts = externalSystemService.countPlacements();
        List<Integration> integrations = integrationRepository.findAll();
        // The oldest of the list, so listing them takes no query more
        Long defaultIntegrationId = integrations.stream().map(Integration::getId).min(Long::compare).orElse(null);
        return integrations
            .stream()
            .map(integration -> toDto(integration, systemCounts.getOrDefault(integration.getId(), 0L), defaultIntegrationId))
            .collect(Collectors.toCollection(LinkedList::new));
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
        checkNotTheOnlyOne(id);
        checkNotTheDefault(id);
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
        // An API without Operations has no Flow. It can't be moved to another Integration, so that isn't suggested.
        long apis = apiRepository.countByIntegrationId(id);
        if (apis > 0) {
            throw new ApiRuleException(
                "This Integration still has " + apis + (apis == 1 ? " API. Delete it first." : " APIs. Delete them first.")
            );
        }
        externalSystemService.deletePlacements(id);
        moveGatewayWideParts(id);
        integrationRepository.deleteById(id);
    }

    @Override
    public void deleteWithFlows(Long id) {
        log.debug("Request to delete Integration {} with its Flows", id);
        checkNotTheOnlyOne(id);
        checkNotTheDefault(id);
        checkNoFlowRuns(flowRepository.findAllByIntegrationId(id), "Stop these Flows first, then delete the Integration with its Flows: ");
        // An API goes first: its Handler Flows are deleted with its Operations, never on their own
        apiRepository.findAllByIntegrationId(id).forEach(api -> apiService.deleteApi(api.getId()));
        flowRepository.findAllByIntegrationId(id).forEach(flow -> flowService.delete(flow.getId()));
        externalSystemService.deletePlacements(id);
        moveGatewayWideParts(id);
        integrationRepository.deleteById(id);
    }

    // The Gateway settings live on the Integrations, so without one they would be lost.
    // Checked first: when the Flows are gone, this is the reason that still holds.
    private void checkNotTheOnlyOne(Long id) {
        if (integrationRepository.count() == 1 && integrationRepository.existsById(id)) {
            throw new ApiRuleException(
                "This is the Gateway's only Integration. A Gateway keeps at least one, because it holds the Gateway settings."
            );
        }
    }

    // The Standalone Flows always need a place
    private void checkNotTheDefault(Long id) {
        if (id.equals(defaultIntegrationId())) {
            throw new ApiRuleException("This is the Default Integration, which holds the Standalone Flows. It can't be deleted.");
        }
    }

    // Mappers, Scripts and environment variables are used Gateway-wide: a Mapper or code Step in any Integration names
    // its Mapper or Script, and every Flow is exported with all the variables. So they stay, with the oldest
    // Integration that remains.
    private void moveGatewayWideParts(Long id) {
        List<DataMapping> mappers = dataMappingRepository.findAllByIntegrationId(id);
        List<Script> scripts = scriptRepository.findAllByIntegrationId(id);
        List<EnvironmentVariables> variables = environmentVariablesRepository.findAllByIntegrationId(id);
        if (mappers.isEmpty() && scripts.isEmpty() && variables.isEmpty()) {
            return;
        }
        Integration remaining = integrationRepository.findFirstByIdNotOrderByIdAsc(id).orElseThrow();
        mappers.forEach(mapper -> mapper.setIntegration(remaining));
        scripts.forEach(script -> script.setIntegration(remaining));
        variables.forEach(variable -> variable.setIntegration(remaining));
        dataMappingRepository.saveAll(mappers);
        scriptRepository.saveAll(scripts);
        environmentVariablesRepository.saveAll(variables);
    }

    // A Flow that runs or is paused lives on in the runtime, so deleting it would leave it running without its design
    private void checkNoFlowRuns(List<Flow> flows, String stopFirst) {
        List<String> busy = new LinkedList<>();
        for (Flow flow : flows) {
            String status = flowStatus(flow);
            if (RUNNING.contains(status)) {
                busy.add("\"" + flow.getName() + "\" (running)");
            } else if (PAUSED.contains(status)) {
                busy.add("\"" + flow.getName() + "\" (paused)");
            }
        }
        if (!busy.isEmpty()) {
            throw new ApiRuleException(stopFirst + String.join(", ", busy) + ".");
        }
    }

    private String flowStatus(Flow flow) {
        try {
            return integrationRuntime.getIntegration().getFlowStatus(flow.getId().toString());
        } catch (Exception e) {
            log.error("Could not read the status of Flow {} from the runtime", flow.getId(), e);
            throw new ApiRuleException(
                "The runtime could not say whether Flow \"" +
                    flow.getName() +
                    "\" is running, so nothing was deleted. Try again once the runtime has started."
            );
        }
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<GatewaySettingsDTO> findGatewaySettings() {
        return integrationRepository.findFirstByOrderByIdAsc().map(GatewaySettingsDTO::of);
    }

    @Override
    public GatewaySettingsDTO saveGatewaySettings(GatewaySettingsDTO settings) {
        log.debug("Request to save the Gateway settings : {}", settings);
        // Every export and every Flow start reads the type and stage of each Integration
        if (settings.type() == null || settings.stage() == null) {
            throw new ApiRuleException("The Gateway settings need both a type and a stage.");
        }
        List<Integration> integrations = integrationRepository.findAll();
        integrations.forEach(settings::applyTo);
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
        List<FlowRoleDTO> roles = orEmpty(canvas.roles());
        Set<Long> deleted = new LinkedHashSet<>(orEmpty(canvas.deletedFlows()));
        Map<Long, Flow> flows = flowRepository
            .findAllByIntegrationId(integrationId)
            .stream()
            .collect(Collectors.toMap(Flow::getId, Function.identity()));

        // Everything is checked before anything is written, so a refused canvas leaves every Flow as it was
        checkPositions(positions, flows);
        checkRoles(roles, flows);
        Map<Long, Flow> changedFlows = checkChangedFlows(changes);
        checkDeletedFlows(deleted, flows, positions, roles, changes);
        // A line to a Flow that goes is refused like any line to a Flow outside this Integration
        Set<Long> kept = new HashSet<>(flows.keySet());
        kept.removeAll(deleted);
        // The Default Integration holds the Standalone Flows, so it is the one Integration that needn't be one whole
        if (!integrationId.equals(defaultIntegrationId())) {
            List<ChannelFlow> afterSave = keptAfterSave(kept, flows, changes, roles);
            checkNoRouteFlows(afterSave);
            checkOneWhole(afterSave);
            checkEveryFlowFed(afterSave);
        }
        // Last, because it writes its part as soon as that is checked; the positions and changed Flows are checked by now
        if (canvas.systems() != null) {
            externalSystemService.saveCanvas(integrationId, canvas.systems(), kept);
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
        List<Flow> withRole = roles
            .stream()
            .map(role -> {
                Flow flow = flows.get(role.id());
                flow.setType(role.type());
                return flow;
            })
            .toList();
        flowRepository.saveAll(withRole);
        changes.forEach(change -> saveChangedFlow(changedFlows.get(change.id()), change));
        // After the changed Flows, so their hand-overs to a deleted Flow have gone first. As the Flows list deletes one:
        // with its lines to Systems and the Routes no other Flow uses.
        deleted.forEach(flowService::delete);
        return true;
    }

    @Override
    public Optional<FlowDTO> createFlow(Long integrationId, NewFlowDTO newFlow) {
        log.debug("Request to create a Flow in Integration {} : {}", integrationId, newFlow);
        Optional<Integration> integration = integrationRepository.findById(integrationId);
        if (integration.isEmpty()) {
            return Optional.empty();
        }
        // Written as the canvas save writes a changed Flow, which a new Flow is with only new Steps
        ChangedFlowDTO change = new ChangedFlowDTO(null, null, newFlow.steps(), null, newFlow.links());

        // Everything is checked before anything is written, so a refused Flow leaves nothing behind
        checkNewFlow(newFlow);
        Set<String> keys = checkSteps(NEW_FLOW, Set.of(), change);
        checkLinks(NEW_FLOW, orEmpty(change.links()), keys);

        Flow flow = flowRepository.save(newFlow(newFlow, integration.get()));
        saveChangedFlow(flow, change);
        // The Steps and Links were saved on their own, so the Flow in memory doesn't hold them: read it back whole
        entityManager.flush();
        entityManager.clear();
        return flowRepository.findById(flow.getId()).map(flowMapper::toDto);
    }

    @Override
    public Optional<FlowDTO> createApi(Long integrationId, NewApiDTO newApi) {
        log.debug("Request to create an API in Integration {} : {}", integrationId, newApi);
        if (!integrationRepository.existsById(integrationId)) {
            return Optional.empty();
        }
        if ((newApi.x() == null) != (newApi.y() == null)) {
            throw new ApiRuleException("The new API needs both an x and a y, or neither.");
        }
        checkCoordinates("The new API", newApi.x(), newApi.y());
        // Its Handler Flow takes the API's name, which a DIL import finds the Flow by
        if (newApi.name() != null && flowRepository.findFirstByNameOrderByIdAsc(newApi.name().strip()).isPresent()) {
            throw new ApiRuleException("There already is a Flow named \"" + newApi.name().strip() + "\". Choose another name.");
        }
        // As the API designer creates an API and adds its first Operation; a rule either breaks rolls back both
        ApiDTO api = apiService.createApi(new ApiDTO(null, newApi.name(), newApi.basePath(), "1.0", null, integrationId, 0, null));
        ApiOperationDTO operation = apiService.createOperation(
            api.id(),
            new ApiOperationDTO(null, null, "POST", "/", null, null, null, null, null, null, null, List.of(), List.of(), null, null, null)
        );

        Flow handlerFlow = flowRepository.findById(operation.handlerFlowId()).orElseThrow();
        handlerFlows.rename(handlerFlow, api.name());
        handlerFlow.setType("source");
        handlerFlow.setCoordinateX(newApi.x());
        handlerFlow.setCoordinateY(newApi.y());
        flowRepository.save(handlerFlow);
        // Its Steps and Links were saved on their own: read it back whole, as createFlow does
        entityManager.flush();
        entityManager.clear();
        return flowRepository.findById(handlerFlow.getId()).map(flowMapper::toDto);
    }

    private void checkNewFlow(NewFlowDTO newFlow) {
        if (newFlow.name() == null || newFlow.name().isBlank()) {
            throw new ApiRuleException(NEW_FLOW + " needs a name.");
        }
        // A DIL import finds the Flow it replaces by its name
        String name = newFlow.name().strip();
        if (flowRepository.findFirstByNameOrderByIdAsc(name).isPresent()) {
            throw new ApiRuleException("There already is a Flow named \"" + name + "\". Choose another name.");
        }
        if (newFlow.type() != null && !Flow.ROLES.contains(newFlow.type())) {
            throw new ApiRuleException(NEW_FLOW + " needs a role of source, action or sink.");
        }
        if (newFlow.editorType() != null && !CANVAS_EDITOR_TYPES.contains(newFlow.editorType())) {
            throw new ApiRuleException(
                "A Flow added on the canvas is a Visual or Mapper Flow. A Script, Camel route or API Flow is made in its editor."
            );
        }
        if ((newFlow.x() == null) != (newFlow.y() == null)) {
            throw new ApiRuleException(NEW_FLOW + " needs both an x and a y, or neither.");
        }
        checkCoordinates(NEW_FLOW, newFlow.x(), newFlow.y());
    }

    // As the Flow editor starts a new Flow (startNewFlow in flow-editor-esb.component.ts). saveChangedFlow then gives it
    // version 1 and its last-modified date.
    private static Flow newFlow(NewFlowDTO newFlow, Integration integration) {
        Flow flow = new Flow()
            .name(newFlow.name().strip())
            .editorType(orElse(newFlow.editorType(), "visual"))
            .type(newFlow.type())
            .notes("")
            .autoStart(false)
            .parallelProcessing(false)
            .maximumRedeliveries(0)
            .redeliveryDelay(3000)
            .logLevel(LogLevelType.OFF)
            .created(Instant.now())
            .integration(integration);
        flow.setCoordinateX(newFlow.x());
        flow.setCoordinateY(newFlow.y());
        return flow;
    }

    private static void checkPositions(List<FlowPositionDTO> positions, Map<Long, Flow> flows) {
        for (FlowPositionDTO position : positions) {
            if (!flows.containsKey(position.id())) {
                throw new ApiRuleException("Flow " + position.id() + " is not in this Integration.");
            }
            if (position.x() == null || position.y() == null) {
                throw new ApiRuleException("Flow " + position.id() + " needs both an x and a y.");
            }
            checkCoordinates("Flow " + position.id(), position.x(), position.y());
        }
    }

    private static void checkRoles(List<FlowRoleDTO> roles, Map<Long, Flow> flows) {
        for (FlowRoleDTO role : roles) {
            if (!flows.containsKey(role.id())) {
                throw new ApiRuleException("Flow " + role.id() + " is not in this Integration.");
            }
            if (role.type() == null || !Flow.ROLES.contains(role.type())) {
                throw new ApiRuleException("Flow " + role.id() + " needs a role of source, action or sink.");
            }
        }
    }

    // The canvas reads a Camel route but never rewrites it, so it can't keep the route joined (ADR 0007)
    private static void checkNoRouteFlows(List<ChannelFlow> flows) {
        List<ChannelFlow> routes = flows.stream().filter(ChannelFlow::route).toList();
        if (!routes.isEmpty()) {
            String what =
                routes.size() == 1
                    ? " is a Camel route Flow, which is a Standalone Flow. Move it"
                    : " are Camel route Flows, which are Standalone Flows. Move them";
            throw new ApiRuleException(listOf(routes) + what + " to the Default Integration.");
        }
    }

    private static void checkOneWhole(List<ChannelFlow> flows) {
        List<ChannelFlow> loose = IntegrationChannels.looseFlows(flows);
        if (!loose.isEmpty()) {
            String what =
                loose.size() == 1
                    ? " is not connected to the other Flows of this Integration. Draw a Channel to it, or move it"
                    : " are not connected to the other Flows of this Integration. Draw a Channel to them, or move them";
            throw new ApiRuleException(listOf(loose) + what + " to the Default Integration.");
        }
    }

    // An Action or Sink that no Flow sends to never gets a message, as when its Source was deleted
    private static void checkEveryFlowFed(List<ChannelFlow> flows) {
        List<ChannelFlow> unfed = IntegrationChannels.unfedFlows(flows);
        if (!unfed.isEmpty()) {
            String which = unfed.size() == 1 ? "it" : "them";
            throw new ApiRuleException(
                "Nothing sends to " +
                    listOf(unfed) +
                    ": an Action or Sink Flow needs a Flow before it. Add a Source Flow before " +
                    which +
                    ", or draw a Channel to " +
                    which +
                    "."
            );
        }
    }

    // As the canvas lists them: "A, B and C"
    private static String listOf(List<ChannelFlow> flows) {
        List<String> names = flows.stream().map(ChannelFlow::nameOrId).toList();
        return names.size() == 1 ? names.getFirst() : String.join(", ", names.subList(0, names.size() - 1)) + " and " + names.getLast();
    }

    // The kept Flows of this Integration with the roles and Steps they will have once this save is written
    private List<ChannelFlow> keptAfterSave(Set<Long> kept, Map<Long, Flow> flows, List<ChangedFlowDTO> changes, List<FlowRoleDTO> roles) {
        Map<Long, ChangedFlowDTO> changed = changes.stream().collect(Collectors.toMap(ChangedFlowDTO::id, Function.identity()));
        Map<Long, String> newRoles = roles.stream().collect(Collectors.toMap(FlowRoleDTO::id, FlowRoleDTO::type, (_, last) -> last));
        Map<Long, Long> apiIds = apiIdsOfHandlerFlows(kept);
        return kept
            .stream()
            .sorted()
            .map(id -> {
                Flow flow = flows.get(id);
                String role = newRoles.getOrDefault(id, flow.getType());
                return ChannelFlow.of(flow, apiIds.get(id), role, stepsAfterSave(flow, changed.get(id)));
            })
            .toList();
    }

    // As saveChangedFlow writes them: the stored Steps the change names in neither list stay as they are
    private static List<ChannelStep> stepsAfterSave(Flow flow, ChangedFlowDTO change) {
        if (change == null) {
            return flow.getSteps().stream().map(ChannelStep::of).toList();
        }
        Set<Long> named = new HashSet<>(orEmpty(change.deletedStepIds()));
        orEmpty(change.steps()).forEach(keyed -> named.add(keyed.step().getId()));
        return Stream.concat(
            flow
                .getSteps()
                .stream()
                .filter(step -> !named.contains(step.getId()))
                .map(ChannelStep::of),
            orEmpty(change.steps())
                .stream()
                .map(keyed -> ChannelStep.of(keyed.step()))
        ).toList();
    }

    // The API of each Handler Flow among these Flows, in one query whatever their number
    private Map<Long, Long> apiIdsOfHandlerFlows(Set<Long> flowIds) {
        if (flowIds.isEmpty()) {
            return Map.of();
        }
        return entityManager
            .createQuery("select o.handlerFlow.id, o.api.id from ApiOperation o where o.handlerFlow.id in :flowIds", Object[].class)
            .setParameter("flowIds", flowIds)
            .getResultList()
            .stream()
            .collect(Collectors.toMap(row -> (Long) row[0], row -> (Long) row[1]));
    }

    // A Flow is deleted on its own Integration's canvas, and only while it is stopped: a running Flow would live on in
    // the runtime without its design
    private void checkDeletedFlows(
        Set<Long> deleted,
        Map<Long, Flow> flows,
        List<FlowPositionDTO> positions,
        List<FlowRoleDTO> roles,
        List<ChangedFlowDTO> changes
    ) {
        Set<Long> written = new HashSet<>();
        positions.forEach(position -> written.add(position.id()));
        roles.forEach(role -> written.add(role.id()));
        changes.forEach(change -> written.add(change.id()));
        for (Long id : deleted) {
            if (!flows.containsKey(id)) {
                throw new ApiRuleException("Flow " + id + " is not in this Integration, so it can't be deleted on its canvas.");
            }
            if (written.contains(id)) {
                throw new ApiRuleException("Flow " + id + " is deleted, so it can't also move, get a role or change.");
            }
            apiService.checkFlowDeletable(id);
        }
        List<Flow> deletedFlows = deleted.stream().map(flows::get).toList();
        checkNoFlowRuns(deletedFlows, "Stop these Flows first, then delete them: ");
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
            Set<Long> stepIds = stepRepository.findByFlowId(flow.getId()).stream().map(Step::getId).collect(Collectors.toSet());
            Set<String> keys = checkSteps("Flow " + flow.getId(), stepIds, change);
            checkLinks("Flow " + flow.getId(), orEmpty(change.links()), keys);
        }
        return flows;
    }

    /** Checks the Steps of a changed Flow, which has the Steps {@code stepIds}, and returns their keys. */
    private static Set<String> checkSteps(String flow, Set<Long> stepIds, ChangedFlowDTO change) {
        List<Long> deleted = orEmpty(change.deletedStepIds());
        Set<String> keys = new HashSet<>();
        for (KeyedStepDTO keyed : orEmpty(change.steps())) {
            Long id = keyed.step() == null ? null : keyed.step().getId();
            if (keyed.key() == null || keyed.key().isBlank()) {
                throw new ApiRuleException(flow + " has a Step without a key.");
            }
            if (!keys.add(keyed.key())) {
                throw new ApiRuleException(flow + " has two Steps with the key \"" + keyed.key() + "\".");
            }
            if (keyed.step() == null || keyed.step().getStepType() == null) {
                throw new ApiRuleException(flow + " needs a Step type for Step \"" + keyed.key() + "\".");
            }
            String what = "Step \"" + keyed.key() + "\" of " + flow;
            checkCoordinates(what, keyed.step().getCoordinateX(), keyed.step().getCoordinateY());
            if (id != null && !stepIds.contains(id)) {
                throw new ApiRuleException(flow + " has no Step " + id + ".");
            }
            if (id != null && deleted.contains(id)) {
                throw new ApiRuleException(flow + " both changes and deletes Step " + id + ".");
            }
        }
        deleted
            .stream()
            .filter(id -> !stepIds.contains(id))
            .findFirst()
            .ifPresent(id -> {
                throw new ApiRuleException(flow + " has no Step " + id + " to delete.");
            });
        return keys;
    }

    private static void checkLinks(String flow, List<KeyedLinkDTO> links, Set<String> keys) {
        for (KeyedLinkDTO link : links) {
            String end = !keys.contains(link.from()) ? "from \"" + link.from() : !keys.contains(link.to()) ? "to \"" + link.to() : null;
            if (end != null) {
                throw new ApiRuleException(flow + " has a Link " + end + "\", which is not the key of one of its Steps.");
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
}
