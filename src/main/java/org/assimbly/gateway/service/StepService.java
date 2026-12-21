package org.assimbly.gateway.service;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.service.dto.StepDTO;
import org.assimbly.gateway.service.dto.StepUseDTO;

/**
 * Service Interface for managing Step.
 */
public interface StepService {
    /**
     * Save a step.
     *
     * @param stepDTO the entity to save
     * @return the persisted entity
     */
    StepDTO save(StepDTO stepDTO);

    /**
     * Get all the steps.
     *
     * @return the list of entities
     */
    List<StepDTO> findAll();

    /**
     * Get the "id" step.
     *
     * @param id the id of the entity
     * @return the entity
     */
    Optional<StepDTO> findOne(Long id);

    /**
     * Get the step by flowId.
     *
     * @param id the id of the flow entity
     * @return the entity
     */
    List<Step> findByFlowId(Long id);

    /**
     * Get the Steps that use a Component, each with its Flow and Integration, by Integration name, Flow name and id.
     * A Step's Component is its stored Component, or else the part of its path before the first ':'.
     *
     * @param component the Component, compared exactly; null or blank for every Step in a Flow
     * @return the uses
     */
    List<StepUseDTO> findUses(String component);

    /**
     * Delete the "id" step.
     *
     * @param id the id of the entity
     */
    void delete(Long id);
}
