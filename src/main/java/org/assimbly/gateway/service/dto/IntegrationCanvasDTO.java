package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * What changed on an Integration's canvas, saved all or nothing (docs/specs/integrations.md).
 *
 * @param flows        the positions of the Flows that moved; the other Flows of the Integration keep theirs
 * @param changedFlows the Flows whose Steps and Links changed, for instance because a Channel was drawn; optional
 * @param systems      every System on the canvas with its position and lines, the complete wanted state; null leaves
 *                     the Systems as they are
 * @param roles        the roles chosen for Flows of the Integration; the other Flows keep theirs; optional
 * @param deletedFlows the ids of Flows of the Integration to delete, after the changed Flows are saved; such a Flow may
 *                     not also move, get a role or change; optional
 */
public record IntegrationCanvasDTO(
    List<FlowPositionDTO> flows,
    List<ChangedFlowDTO> changedFlows,
    List<ExternalSystemPlacementDTO> systems,
    List<FlowRoleDTO> roles,
    List<Long> deletedFlows
) {
    /** A canvas save that deletes no Flows. */
    public IntegrationCanvasDTO(
        List<FlowPositionDTO> flows,
        List<ChangedFlowDTO> changedFlows,
        List<ExternalSystemPlacementDTO> systems,
        List<FlowRoleDTO> roles
    ) {
        this(flows, changedFlows, systems, roles, null);
    }

    /** A canvas save that changes no roles. */
    public IntegrationCanvasDTO(List<FlowPositionDTO> flows, List<ChangedFlowDTO> changedFlows, List<ExternalSystemPlacementDTO> systems) {
        this(flows, changedFlows, systems, null, null);
    }

    /** A canvas save that leaves the Systems and roles as they are. */
    public IntegrationCanvasDTO(List<FlowPositionDTO> flows, List<ChangedFlowDTO> changedFlows) {
        this(flows, changedFlows, null, null, null);
    }
}
