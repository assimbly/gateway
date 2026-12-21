package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * Outcome of running a lifecycle action ({@code start}, {@code stop}, {@code pause}, {@code resume}, {@code restart})
 * across the Flows of an Integration in channel dependency order.
 */
public record IntegrationActionResultDTO(List<FlowOutcome> done, List<FailedFlow> failed, List<FlowOutcome> skipped) {
    /** A Flow that succeeded or was skipped. */
    public record FlowOutcome(Long id, String name, String editorType) {}

    /** A Flow the action failed on, with the runtime or configuration error reason. */
    public record FailedFlow(Long id, String name, String editorType, String reason) {}
}
