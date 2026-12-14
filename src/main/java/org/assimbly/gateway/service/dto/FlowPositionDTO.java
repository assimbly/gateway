package org.assimbly.gateway.service.dto;

/**
 * Where a Flow stands on its Integration's canvas.
 *
 * @param id the Flow's id
 * @param x  the horizontal position
 * @param y  the vertical position
 */
public record FlowPositionDTO(Long id, Double x, Double y) {}
