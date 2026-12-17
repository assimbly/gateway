package org.assimbly.gateway.service.dto;

import java.time.Instant;

/** DTO for a Script; {@code handlerFlowCount} is read from the Steps and ignored when saving. */
public record ScriptDTO(
    Long id,
    String name,
    String description,
    String language,
    String content,
    String sampleInput,
    int handlerFlowCount,
    Long integrationId,
    Instant lastModifiedDate
) {}
