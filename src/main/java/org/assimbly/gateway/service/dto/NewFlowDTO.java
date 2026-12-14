package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * A Flow added on an Integration's canvas, created at once with its starting Steps (docs/specs/integrations.md).
 *
 * @param name       the Flow's name, which no other Flow of the Gateway has
 * @param editorType visual or mapper; absent means visual. Script, Camel route and API Flows are made in their editor
 * @param type       the Flow's role: source, action or sink; absent leaves it without one
 * @param x          where the Flow stands on the canvas, horizontally; give both x and y, or neither
 * @param y          where the Flow stands on the canvas, vertically
 * @param steps      the Flow's Steps, each under a key the client chose; none of them has an id
 * @param links      the Links between the Steps in {@code steps}
 */
public record NewFlowDTO(
    String name,
    String editorType,
    String type,
    Double x,
    Double y,
    List<KeyedStepDTO> steps,
    List<KeyedLinkDTO> links
) {}
