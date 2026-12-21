package org.assimbly.gateway.service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Route;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.service.IntegrationChannels.ChannelFlow;
import org.assimbly.gateway.service.IntegrationChannels.ChannelStep;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.FlowRuntimeDTO;
import org.assimbly.gateway.service.dto.IntegrationActionResultDTO;
import org.assimbly.gateway.service.dto.IntegrationActionResultDTO.FailedFlow;
import org.assimbly.gateway.service.dto.IntegrationActionResultDTO.FlowOutcome;
import org.assimbly.gateway.service.dto.IntegrationRuntimeDTO;
import org.assimbly.gateway.service.mapper.FlowMapper;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Aggregates live Flow runtime status and alert counts per Integration and orchestrates Integration-level lifecycle
 * actions ({@code start}, {@code stop}, {@code pause}, {@code resume}, {@code restart}) in channel dependency order.
 */
@Service
public class IntegrationRuntimeService {

    private static final Logger log = LoggerFactory.getLogger(IntegrationRuntimeService.class);

    private static final long DEFAULT_FLOW_TIMEOUT_MS = 3000L;

    private static final Set<String> ACTIONS = Set.of("start", "stop", "pause", "resume", "restart");

    private static final Set<String> ACTIVE_STATUSES = Set.of("started", "start", "resumed", "resume", "restarted", "restart");

    private static final Set<String> PAUSED_STATUSES = Set.of("suspended", "suspend", "paused", "pause");

    private static final String DEFAULT_FAILURE = "The Flow could not be started.";

    private final IntegrationRepository integrationRepository;
    private final FlowRepository flowRepository;
    private final RouteRepository routeRepository;
    private final FlowMapper flowMapper;
    private final IntegrationRuntime integrationRuntime;
    private final FlowAlertLogService flowAlertLogService;
    private final Export confExport;
    private final ObjectMapper objectMapper;

    public IntegrationRuntimeService(
        IntegrationRepository integrationRepository,
        FlowRepository flowRepository,
        RouteRepository routeRepository,
        FlowMapper flowMapper,
        IntegrationRuntime integrationRuntime,
        FlowAlertLogService flowAlertLogService,
        Export confExport,
        ObjectMapper objectMapper
    ) {
        this.integrationRepository = integrationRepository;
        this.flowRepository = flowRepository;
        this.routeRepository = routeRepository;
        this.flowMapper = flowMapper;
        this.integrationRuntime = integrationRuntime;
        this.flowAlertLogService = flowAlertLogService;
        this.confExport = confExport;
        this.objectMapper = objectMapper;
    }

    /**
     * Runtime summary for every Integration in the Gateway: each Integration's Flows with their live status and alert
     * count, replacing per-Flow N+1 polling on the Integrations overview.
     */
    @Transactional(readOnly = true)
    public List<IntegrationRuntimeDTO> allRuntimes() {
        List<Integration> integrations = integrationRepository.findAll();
        Map<Long, List<FlowDTO>> flowsByIntegration = new LinkedHashMap<>();
        for (Integration integration : integrations) {
            flowsByIntegration.put(integration.getId(), new ArrayList<>());
        }
        for (Flow flow : flowRepository.findAll()) {
            if (flow.getIntegration() != null && flow.getIntegration().getId() != null) {
                flowsByIntegration.computeIfAbsent(flow.getIntegration().getId(), ignored -> new ArrayList<>()).add(flowMapper.toDto(flow));
            }
        }
        List<IntegrationRuntimeDTO> result = new ArrayList<>(integrations.size());
        for (Integration integration : integrations) {
            List<FlowDTO> dtos = flowsByIntegration.getOrDefault(integration.getId(), List.of());
            result.add(new IntegrationRuntimeDTO(integration.getId(), dtos.stream().map(this::toRuntimeDto).toList()));
        }
        return result;
    }

    /**
     * Runtime summary for one Integration, or empty when no such Integration exists.
     */
    @Transactional(readOnly = true)
    public Optional<IntegrationRuntimeDTO> runtime(Long integrationId) {
        if (!integrationRepository.existsById(integrationId)) {
            return Optional.empty();
        }
        List<FlowRuntimeDTO> flows = flowRepository
            .findAllByIntegrationId(integrationId)
            .stream()
            .map(flowMapper::toDto)
            .map(this::toRuntimeDto)
            .toList();
        return Optional.of(new IntegrationRuntimeDTO(integrationId, flows));
    }

    /**
     * Runs {@code action} ({@code start}, {@code stop}, {@code pause}, {@code resume}, {@code restart}) across the
     * Flows of {@code integrationId} in channel dependency order (receivers before senders for start/resume/restart;
     * senders before receivers for stop/pause). A failure on one Flow is recorded as an Alert and does not stop the
     * remaining Flows.
     */
    public Optional<IntegrationActionResultDTO> runAction(Long integrationId, String action, List<Long> draftFlowIds) {
        if (action == null || !ACTIONS.contains(action)) {
            throw new ApiRuleException("Unknown Integration action \"" + action + "\".");
        }
        if (!integrationRepository.existsById(integrationId)) {
            return Optional.empty();
        }
        List<Flow> flows = flowRepository.findAllByIntegrationId(integrationId);
        if (flows.isEmpty()) {
            return Optional.of(new IntegrationActionResultDTO(List.of(), List.of(), List.of()));
        }

        boolean runs = !"stop".equals(action) && !"pause".equals(action);
        Set<Long> drafts = draftFlowIds == null ? Set.of() : new HashSet<>(draftFlowIds);
        if (runs && !drafts.isEmpty()) {
            List<FlowOutcome> skipped = flows
                .stream()
                .filter(flow -> drafts.contains(flow.getId()))
                .map(IntegrationRuntimeService::outcomeOf)
                .toList();
            if (!skipped.isEmpty()) {
                return Optional.of(new IntegrationActionResultDTO(List.of(), List.of(), skipped));
            }
        }

        List<Flow> ordered = orderFlows(flows, runs);
        List<FlowOutcome> done = new ArrayList<>();
        List<FailedFlow> failed = new ArrayList<>();

        for (Flow flow : ordered) {
            String currentStatus = readFlowStatus(flow.getId());
            boolean outdated = "start".equals(action) && isOutdated(flow, currentStatus);
            String call = callFor(action, currentStatus, outdated);
            if (call == null) {
                continue;
            }
            Optional<String> failure = executeFlowCall(flow, call);
            if (failure.isPresent()) {
                failed.add(new FailedFlow(flow.getId(), flow.getName(), flow.getEditorType(), failure.get()));
            } else {
                done.add(outcomeOf(flow));
            }
        }
        return Optional.of(new IntegrationActionResultDTO(done, failed, List.of()));
    }

    private List<Flow> orderFlows(List<Flow> flows, boolean receiversFirst) {
        Map<Long, String> routeXml = loadRouteXml(flows);
        List<ChannelFlow> channelFlows = flows
            .stream()
            .map(flow -> toChannelFlow(flow, routeXml))
            .toList();
        List<Long> order = new ArrayList<>(IntegrationChannels.startOrder(channelFlows));
        if (!receiversFirst) {
            Collections.reverse(order);
        }
        Map<Long, Flow> byId = flows.stream().collect(Collectors.toMap(Flow::getId, Function.identity()));
        return order.stream().map(byId::get).filter(Objects::nonNull).toList();
    }

    private Map<Long, String> loadRouteXml(List<Flow> flows) {
        Set<Long> routeIds = new HashSet<>();
        for (Flow flow : flows) {
            if ("route".equals(flow.getEditorType()) && flow.getSteps() != null) {
                for (Step step : flow.getSteps()) {
                    if (step.getStepType() == StepType.ROUTE && step.getRouteId() != null) {
                        routeIds.add(step.getRouteId().longValue());
                    }
                }
            }
        }
        if (routeIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, String> xmlById = new HashMap<>();
        for (Route route : routeRepository.findAllById(routeIds)) {
            if (route.getId() != null && route.getContent() != null) {
                xmlById.put(route.getId(), route.getContent());
            }
        }
        return xmlById;
    }

    private static ChannelFlow toChannelFlow(Flow flow, Map<Long, String> routeXml) {
        boolean isRoute = "route".equals(flow.getEditorType());
        List<ChannelStep> steps = new ArrayList<>();
        if (flow.getSteps() != null) {
            if (isRoute) {
                for (Step step : flow.getSteps()) {
                    if (step.getStepType() == StepType.ROUTE && step.getRouteId() != null) {
                        String xml = routeXml.get(step.getRouteId().longValue());
                        if (xml != null) {
                            steps.addAll(IntegrationChannels.routeSteps(xml));
                        }
                    }
                }
            } else {
                flow.getSteps().stream().map(ChannelStep::of).forEach(steps::add);
            }
        }
        return ChannelFlow.of(flow, null, flow.getType(), steps);
    }

    private FlowRuntimeDTO toRuntimeDto(FlowDTO flow) {
        String status = readFlowStatus(flow.getId());
        int alerts = readAlertsCount(flow.getId());
        return new FlowRuntimeDTO(flow, status, alerts);
    }

    private String readFlowStatus(Long flowId) {
        try {
            org.assimbly.integration.Integration runtime = integrationRuntime.getIntegration();
            if (runtime == null) {
                return "unconfigured";
            }
            String status = runtime.getFlowStatus(flowId.toString());
            return status == null ? "unconfigured" : status;
        } catch (Exception e) {
            log.debug("Could not read runtime status for Flow {}", flowId, e);
            return "unconfigured";
        }
    }

    private int readAlertsCount(Long flowId) {
        try {
            return flowAlertLogService.page(flowId, 0, 0).getTotal();
        } catch (Exception e) {
            log.debug("Could not read alerts count for Flow {}", flowId, e);
            return 0;
        }
    }

    private boolean isOutdated(Flow flow, String status) {
        if (flow.getLastModified() == null || (!ACTIVE_STATUSES.contains(status) && !PAUSED_STATUSES.contains(status))) {
            return false;
        }
        try {
            org.assimbly.integration.Integration runtime = integrationRuntime.getIntegration();
            if (runtime == null) {
                return false;
            }
            String statsJson = runtime.getFlowStats(flow.getId().toString(), false, false, false, MediaType.APPLICATION_JSON_VALUE);
            if (statsJson == null || statsJson.isBlank()) {
                return false;
            }
            JsonNode uptimeNode = objectMapper.readTree(statsJson).path("flow").path("uptimeMillis");
            if (!uptimeNode.isNumber()) {
                return false;
            }
            long uptimeMillis = uptimeNode.asLong();
            return flow.getLastModified().isAfter(Instant.now().minusMillis(uptimeMillis));
        } catch (Exception e) {
            log.debug("Could not read stats to check whether Flow {} is outdated", flow.getId(), e);
            return false;
        }
    }

    private static String callFor(String action, String status, boolean outdated) {
        boolean active = ACTIVE_STATUSES.contains(status);
        boolean paused = PAUSED_STATUSES.contains(status);
        return switch (action) {
            case "start" -> {
                if (outdated && (active || paused)) {
                    yield "restart";
                }
                yield paused ? "resume" : !active ? "start" : null;
            }
            case "resume" -> paused ? "resume" : null;
            case "stop" -> active || paused ? "stop" : null;
            default -> active ? action : null;
        };
    }

    private Optional<String> executeFlowCall(Flow flow, String call) {
        org.assimbly.integration.Integration runtime = integrationRuntime.getIntegration();
        if (runtime == null) {
            String message = "The integration runtime is not available.";
            recordFailureAlert(flow.getId(), call, List.of("Failed to " + call + ": " + message));
            return Optional.of(message);
        }
        String flowId = flow.getId().toString();
        try {
            if ("start".equals(call) || "restart".equals(call) || "resume".equals(call)) {
                Optional<String> configError = configureFlow(runtime, flow);
                if (configError.isPresent()) {
                    return configError;
                }
            }
            if ("start".equals(call) || "restart".equals(call)) {
                applyTrace(runtime, flow);
            }
            if ("stop".equals(call)) {
                removeCollectorQuietly(runtime, flowId);
            }
            String answer = switch (call) {
                case "start" -> runtime.startFlow(flowId, DEFAULT_FLOW_TIMEOUT_MS);
                case "restart" -> runtime.restartFlow(flowId, DEFAULT_FLOW_TIMEOUT_MS);
                case "resume" -> runtime.resumeFlow(flowId);
                case "pause" -> runtime.pauseFlow(flowId);
                case "stop" -> runtime.stopFlow(flowId, DEFAULT_FLOW_TIMEOUT_MS);
                default -> throw new IllegalStateException("Unexpected call: " + call);
            };
            ParsedFailure parsed = parseFailure(answer);
            if (parsed != null) {
                recordFailureAlert(flow.getId(), call, parsed.alertLines(call));
                return Optional.of(parsed.reason());
            }
            return Optional.empty();
        } catch (Exception e) {
            String message = e.getMessage() != null && !e.getMessage().isBlank() ? e.getMessage() : DEFAULT_FAILURE;
            recordFailureAlert(flow.getId(), call, List.of("Failed to " + call + ": " + message));
            return Optional.of(message);
        }
    }

    private Optional<String> configureFlow(org.assimbly.integration.Integration runtime, Flow flow) {
        try {
            String xml = confExport.convertDBToFlowConfiguration(flow.getId(), MediaType.APPLICATION_XML_VALUE, true);
            if (xml == null || xml.startsWith("Error") || xml.startsWith("Warning")) {
                String message = xml == null || xml.isBlank() ? "Could not build configuration for Flow " + flow.getId() : xml;
                recordFailureAlert(flow.getId(), "configure", List.of("Failed to configure: " + message));
                return Optional.of(message);
            }
            runtime.setFlowConfiguration(flow.getId().toString(), MediaType.APPLICATION_XML_VALUE, xml);
            return Optional.empty();
        } catch (Exception e) {
            String message = e.getMessage() != null && !e.getMessage().isBlank() ? e.getMessage() : "Could not configure the Flow.";
            recordFailureAlert(flow.getId(), "configure", List.of("Failed to configure: " + message));
            return Optional.of(message);
        }
    }

    private void applyTrace(org.assimbly.integration.Integration runtime, Flow flow) {
        String flowId = flow.getId().toString();
        try {
            if (flow.getLogLevel() == LogLevelType.TRACE) {
                List<Map<String, String>> filters =
                    flow.getSteps() == null
                        ? List.of()
                        : flow
                              .getSteps()
                              .stream()
                              .filter(step -> step.getStepType() != StepType.ERROR && step.getId() != null)
                              .map(step -> Map.of("id", step.getId().toString(), "filter", step.getId().toString()))
                              .toList();
                Map<String, Object> collector = Map.of(
                    "id",
                    flowId,
                    "type",
                    "step",
                    "flowId",
                    flowId,
                    "flowVersion",
                    flow.getVersion() == null ? "" : flow.getVersion().toString(),
                    "events",
                    List.of("StepCompleted", "StepFailed"),
                    "stores",
                    List.of(Map.of("type", "console")),
                    "filters",
                    filters
                );
                runtime.addCollectorConfiguration(flowId, MediaType.APPLICATION_JSON_VALUE, objectMapper.writeValueAsString(collector));
            } else {
                runtime.removeCollectorConfiguration(flowId);
            }
        } catch (Exception e) {
            // Tracing never prevents a Flow from starting
            log.debug("Could not apply trace collector for Flow {}", flow.getId(), e);
        }
    }

    private void removeCollectorQuietly(org.assimbly.integration.Integration runtime, String flowId) {
        try {
            runtime.removeCollectorConfiguration(flowId);
        } catch (Exception e) {
            log.debug("Could not remove collector for Flow {}", flowId, e);
        }
    }

    private void recordFailureAlert(Long flowId, String verb, List<String> lines) {
        try {
            flowAlertLogService.add(flowId, lines);
        } catch (Exception e) {
            log.warn("Could not write {} failure alert for Flow {}", verb, flowId, e);
        }
    }

    private record FailedStep(String uri, String message) {}

    private record ParsedFailure(String summary, List<FailedStep> steps) {
        String reason() {
            return steps.isEmpty() ? summary : steps.stream().map(FailedStep::message).collect(Collectors.joining(" "));
        }

        List<String> alertLines(String verb) {
            String title = "Failed to " + verb;
            if (steps.isEmpty()) {
                return List.of(title + ": " + summary);
            }
            return steps
                .stream()
                .map(step -> title + (step.uri() != null && !step.uri().isEmpty() ? " [" + step.uri() + "]" : "") + ": " + step.message())
                .toList();
        }
    }

    private ParsedFailure parseFailure(String answer) {
        if (answer == null || answer.isBlank()) {
            return null;
        }
        JsonNode root;
        try {
            root = objectMapper.readTree(answer);
        } catch (Exception _) {
            // Non-JSON answers from runtime lifecycle methods (e.g., plain status words like "started") are not failures
            // unless they begin with "Error" or "Failed"
            String trimmed = answer.strip();
            if (trimmed.startsWith("Error") || trimmed.startsWith("Failed")) {
                return new ParsedFailure(trimmed, List.of());
            }
            return null;
        }
        JsonNode flowNode = root.get("flow");
        if (flowNode == null || !flowNode.isObject()) {
            return null;
        }
        List<FailedStep> failedSteps = new ArrayList<>();
        JsonNode stepsNode = flowNode.get("steps");
        if (stepsNode != null && stepsNode.isArray()) {
            for (JsonNode step : stepsNode) {
                if ("error".equals(step.path("status").asText())) {
                    String uri = step.path("uri").asText(null);
                    String msg = step.path("message").asText("Failed.");
                    failedSteps.add(new FailedStep(uri, msg));
                }
            }
        }
        String status = flowNode.path("status").asText("");
        JsonNode installed = flowNode.path("installed");
        int failedCount = installed.path("failed").asInt(0);
        boolean failed = "failed".equals(status) || "error".equals(status) || !failedSteps.isEmpty() || failedCount > 0;
        if (!failed) {
            return null;
        }
        String summary;
        if (installed.has("total") && installed.has("failed")) {
            summary = failedCount + " of " + installed.path("total").asInt(0) + " Steps failed to start.";
        } else {
            summary = flowNode.path("message").asText(DEFAULT_FAILURE);
        }
        return new ParsedFailure(summary, failedSteps);
    }

    private static FlowOutcome outcomeOf(Flow flow) {
        return new FlowOutcome(flow.getId(), flow.getName(), flow.getEditorType());
    }
}
