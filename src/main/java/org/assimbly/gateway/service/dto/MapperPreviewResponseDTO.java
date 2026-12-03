package org.assimbly.gateway.service.dto;

/** Stateless DataSonnet preview response payload from {@code POST /api/mapper/preview}. */
public record MapperPreviewResponseDTO(String output, long executionTimeMs, String error) {}
