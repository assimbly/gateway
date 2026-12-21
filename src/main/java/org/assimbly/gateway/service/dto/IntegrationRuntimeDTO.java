package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * Live runtime summary of one Integration: every Flow it owns, each with its current runtime status and alert count.
 */
public record IntegrationRuntimeDTO(Long integrationId, List<FlowRuntimeDTO> flows) {}
