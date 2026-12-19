package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * A System on an Integration's canvas with its lines to Flows. A canvas save reads only id, systemId, x, y and lines.
 *
 * @param id          the placement's id; null for a System newly placed on the canvas
 * @param systemId    the System placed
 * @param name        the System's name; read-only
 * @param description the System's description; read-only
 * @param url         the System's website; read-only
 * @param x           the horizontal position
 * @param y           the vertical position
 * @param lines       its lines to Flows
 */
public record ExternalSystemPlacementDTO(
    Long id,
    Long systemId,
    String name,
    String description,
    String url,
    Double x,
    Double y,
    List<ExternalSystemLineDTO> lines
) {}
