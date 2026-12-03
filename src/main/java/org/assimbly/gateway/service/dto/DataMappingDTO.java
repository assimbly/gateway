package org.assimbly.gateway.service.dto;

import java.time.Instant;

/** DTO for persisted Visual Data Mapper definitions. */
public record DataMappingDTO(
    Long id,
    String name,
    String description,
    String sourceMimeType,
    String targetMimeType,
    String mode,
    String mappingIr,
    String compiledScript,
    String sampleInput,
    int mappingCount,
    Long integrationId,
    Instant lastModifiedDate
) {}
