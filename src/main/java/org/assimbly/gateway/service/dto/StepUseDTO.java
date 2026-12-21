package org.assimbly.gateway.service.dto;

import org.assimbly.gateway.domain.enumeration.StepType;

/** A Step as one use of its Component, with the Flow and the Integration it is in (docs/specs/steps.md, ADR 0009). */
public record StepUseDTO(
    Long id,
    String name,
    StepType stepType,
    String component,
    String uri,
    String options,
    Long flowId,
    String flowName,
    Long integrationId,
    String integrationName
) {}
