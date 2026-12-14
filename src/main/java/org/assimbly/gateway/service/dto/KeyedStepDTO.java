package org.assimbly.gateway.service.dto;

/**
 * A Step of a changed Flow under the key the Flow's Links name it by.
 *
 * @param key  the key, unique within the Flow
 * @param step the Step: updated when it has an id, created in the Flow when not; its flowId and links are ignored
 */
public record KeyedStepDTO(String key, StepDTO step) {}
