package org.assimbly.gateway.service.dto;

/** Stateless DataSonnet preview request payload for {@code POST /api/mapper/preview}. */
public record MapperPreviewRequestDTO(String script, String payload, String inputMimeType, String outputMimeType) {}
