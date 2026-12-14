package org.assimbly.gateway.service.dto;

/**
 * The role a Flow plays in its Integration, chosen on the Integration's canvas.
 *
 * @param id   the Flow's id
 * @param type the Flow's role: source, action or sink
 */
public record FlowRoleDTO(Long id, String type) {}
