package org.assimbly.gateway.service.impl;

import java.util.Comparator;
import java.util.LinkedList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.repository.StepRepository.StepUse;
import org.assimbly.gateway.service.StepService;
import org.assimbly.gateway.service.dto.StepDTO;
import org.assimbly.gateway.service.dto.StepUseDTO;
import org.assimbly.gateway.service.mapper.StepMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Service Implementation for managing Step.
 */
@Service
@Transactional
public class StepServiceImpl implements StepService {

    private final Logger log = LoggerFactory.getLogger(StepServiceImpl.class);

    private static final Comparator<String> BY_NAME = Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER);

    // The Flow's id keeps the Steps of two Flows with the same name apart
    private static final Comparator<StepUseDTO> USE_ORDER = Comparator.comparing(StepUseDTO::integrationName, BY_NAME)
        .thenComparing(StepUseDTO::flowName, BY_NAME)
        .thenComparing(StepUseDTO::flowId)
        .thenComparing(StepUseDTO::id);

    private final StepRepository stepRepository;

    private final StepMapper stepMapper;

    public StepServiceImpl(StepRepository stepRepository, StepMapper stepMapper) {
        this.stepRepository = stepRepository;
        this.stepMapper = stepMapper;
    }

    /**
     * Save a step.
     *
     * @param stepDTO the entity to save
     * @return the persisted entity
     */
    @Override
    public StepDTO save(StepDTO stepDTO) {
        log.debug("Request to save Step : {}", stepDTO);

        Step step = stepMapper.toEntity(stepDTO);
        step = stepRepository.save(step);
        return stepMapper.toDto(step);
    }

    /**
     * Get all the steps.
     *
     * @return the list of entities
     */
    @Override
    @Transactional(readOnly = true)
    public List<StepDTO> findAll() {
        log.debug("Request to get all Steps");
        return stepRepository.findAll().stream().map(stepMapper::toDto).collect(Collectors.toCollection(LinkedList::new));
    }

    /**
     * Get one step by id.
     *
     * @param id the id of the entity
     * @return the entity
     */
    @Override
    @Transactional(readOnly = true)
    public Optional<StepDTO> findOne(Long id) {
        log.debug("Request to get Step by id: {}", id);
        return stepRepository.findById(id).map(stepMapper::toDto);
    }

    @Override
    public List<Step> findByFlowId(Long id) {
        log.debug("Request to get Step : {}", id);
        return stepRepository.findByFlowId(id);
    }

    @Override
    @Transactional(readOnly = true)
    public List<StepUseDTO> findUses(String component) {
        log.debug("Request to get the Steps that use Component : {}", component);
        boolean all = component == null || component.isBlank();
        return stepRepository
            .findAllStepUses()
            .stream()
            .map(StepServiceImpl::toUse)
            .filter(use -> all || component.equals(use.component()))
            .sorted(USE_ORDER)
            .toList();
    }

    /** A Step's Component: its stored Component, or else the part of its path before the first ':' (imported Steps). */
    private static String component(String componentType, String uri) {
        if (componentType != null && !componentType.isBlank()) {
            return componentType;
        }
        int colon = uri != null ? uri.indexOf(':') : -1;
        String scheme = colon > 0 ? uri.substring(0, colon).strip() : "";
        return scheme.isEmpty() ? null : scheme;
    }

    private static StepUseDTO toUse(StepUse use) {
        return new StepUseDTO(
            use.getStepId(),
            use.getStepName(),
            use.getStepType(),
            component(use.getComponentType(), use.getUri()),
            use.getUri(),
            use.getOptions(),
            use.getFlowId(),
            use.getFlowName(),
            use.getIntegrationId(),
            use.getIntegrationName()
        );
    }

    /**
     * Delete the step by id.
     *
     * @param id the id of the entity
     */
    @Override
    public void delete(Long id) {
        log.debug("Request to delete Step : {}", id);
        this.stepRepository.deleteById(id);
    }
}
