package org.assimbly.gateway.service.impl;

import java.util.HashMap;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.FlowService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.api.ApiService;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.mapper.FlowMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service Implementation for managing Flow.
 */
@Service
@Transactional
public class FlowServiceImpl implements FlowService {

    private final Logger log = LoggerFactory.getLogger(FlowServiceImpl.class);

    private static final String ROUTE = "route";

    private final FlowRepository flowRepository;

    private final FlowMapper flowMapper;

    private final ApiService apiService;

    private final StepRepository stepRepository;

    private final RouteRepository routeRepository;

    private final ExternalSystemService externalSystemService;

    private final IntegrationRepository integrationRepository;

    public FlowServiceImpl(
        FlowRepository flowRepository,
        FlowMapper flowMapper,
        ApiService apiService,
        StepRepository stepRepository,
        RouteRepository routeRepository,
        ExternalSystemService externalSystemService,
        IntegrationRepository integrationRepository
    ) {
        this.flowRepository = flowRepository;
        this.flowMapper = flowMapper;
        this.apiService = apiService;
        this.stepRepository = stepRepository;
        this.routeRepository = routeRepository;
        this.externalSystemService = externalSystemService;
        this.integrationRepository = integrationRepository;
    }

    /**
     * Save a flow.
     *
     * @param flowDTO the entity to save
     * @return the persisted entity
     */
    @Override
    public FlowDTO save(FlowDTO flowDTO) {
        log.debug("Request to save Flow : {}", flowDTO);

        Flow flow = flowMapper.toEntity(flowDTO);
        // Only the Integration's canvas places a Flow: the Flow editor sends back the position it read, which may be stale
        flow.setCoordinateX(null);
        flow.setCoordinateY(null);
        Optional<Flow> stored = flow.getId() == null ? Optional.empty() : flowRepository.findById(flow.getId());
        checkRouteFlowInDefault(flow, stored);
        stored.ifPresent(saved -> {
            if (flowDTO.getVariables() == null) {
                // A client that doesn't send the Flow's Variables leaves them as they are, rather than removing them
                flow.setVariables(new HashMap<>(saved.getVariables()));
            }
            keepPositionOnSameCanvas(flow, saved);
            if (!Objects.equals(integrationIdOf(flow), integrationIdOf(saved))) {
                // Its lines to Systems are drawn on the old canvas too
                externalSystemService.deleteLines(saved.getId(), integrationIdOf(saved));
            }
        });
        return flowMapper.toDto(flowRepository.save(flow));
    }

    // A Camel route Flow is a Standalone Flow (ADR 0007). One that already sits in another Integration stays until it is moved.
    private void checkRouteFlowInDefault(Flow flow, Optional<Flow> stored) {
        Long integrationId = integrationIdOf(flow);
        if (!ROUTE.equals(flow.getEditorType()) || integrationId == null) {
            return;
        }
        if (stored.filter(saved -> ROUTE.equals(saved.getEditorType()) && integrationId.equals(integrationIdOf(saved))).isPresent()) {
            return;
        }
        Integration defaultIntegration = integrationRepository.findFirstByOrderByIdAsc().orElseThrow();
        if (!integrationId.equals(defaultIntegration.getId())) {
            throw new ApiRuleException(
                "A Camel route Flow is a Standalone Flow: it can only be in the Default Integration, \"" +
                    defaultIntegration.getName() +
                    "\"."
            );
        }
    }

    // A Flow moved to another Integration loses its position: the old one belongs to the other canvas
    private static void keepPositionOnSameCanvas(Flow flow, Flow saved) {
        if (Objects.equals(integrationIdOf(flow), integrationIdOf(saved))) {
            flow.setCoordinateX(saved.getCoordinateX());
            flow.setCoordinateY(saved.getCoordinateY());
        }
    }

    private static Long integrationIdOf(Flow flow) {
        return flow.getIntegration() == null ? null : flow.getIntegration().getId();
    }

    /**
     * Get all the flows.
     *
     * @param pageable the pagination information
     * @return the list of entities
     */
    @Override
    @Transactional(readOnly = true)
    public Page<FlowDTO> findAll(Pageable pageable) {
        log.debug("Request to get all Flows");
        return flowRepository.findAll(pageable).map(flowMapper::toDto);
    }

    /**
     * Get all the flows.
     *
     * @param pageable the pagination information
     * @return the list of entities
     */
    @Override
    @Transactional(readOnly = true)
    public Page<FlowDTO> findAllByIntegrationId(Pageable pageable, Long integrationId) {
        log.debug("Request to get all Flows");
        return flowRepository.findAllByIntegrationId(pageable, integrationId).map(flowMapper::toDto);
    }

    /**
     * Get one flow by id.
     *
     * @param id the id of the entity
     * @return the entity
     */
    @Override
    @Transactional(readOnly = true)
    public Optional<FlowDTO> findOne(Long id) {
        log.debug("Request to get Flow : {}", id);
        return flowRepository.findById(id).map(flowMapper::toDto);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<FlowDTO> findByName(String name) {
        return findFlowByName(name, false);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<FlowDTO> findByName(String name, boolean ignoreCase) {
        return findFlowByName(name, ignoreCase);
    }

    private Optional<FlowDTO> findFlowByName(String name, boolean ignoreCase) {
        log.debug("Request to get Flow by name : {}", name);
        Optional<Flow> flow = flowRepository.findFirstByNameOrderByIdAsc(name);
        if (flow.isEmpty() && ignoreCase) {
            flow = flowRepository.findFirstByNameIgnoreCaseOrderByIdAsc(name);
        }
        return flow.map(flowMapper::toDto);
    }

    /**
     * Delete the flow by id, with its lines to Systems and the Routes its Steps run that no other Flow uses.
     * A Handler Flow is refused: it is deleted with its Operation.
     *
     * @param id the id of the entity
     */
    @Override
    public void delete(Long id) {
        log.debug("Request to delete Flow : {}", id);
        apiService.checkFlowDeletable(id);

        List<Integer> routeIds = stepRepository
            .findByFlowId(id)
            .stream()
            .map(Step::getRouteId)
            .filter(Objects::nonNull)
            .distinct()
            .filter(routeId -> !stepRepository.existsByRouteIdAndFlowIdNot(routeId, id))
            .toList();

        externalSystemService.deleteLines(id);
        flowRepository.deleteById(id);

        routeIds.forEach(routeId -> {
            log.debug("Request to delete Route {} of Flow {}", routeId, id);
            routeRepository.deleteById(routeId.longValue());
        });
    }
}
