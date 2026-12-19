package org.assimbly.gateway.service.dto;

import org.assimbly.gateway.domain.enumeration.LineDirection;

/**
 * A line between a placed System and a Flow.
 *
 * @param id        the line's id; read-only, a canvas save ignores it
 * @param flowId    the Flow at the other end
 * @param direction which way messages go
 */
public record ExternalSystemLineDTO(Long id, Long flowId, LineDirection direction) {}
