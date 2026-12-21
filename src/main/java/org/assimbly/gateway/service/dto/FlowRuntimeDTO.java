package org.assimbly.gateway.service.dto;

/**
 * A Flow's design alongside its live runtime status and alert count, returned by the Integration runtime summary
 * endpoints so the UI doesn't make 2*N per-Flow calls.
 */
public record FlowRuntimeDTO(FlowDTO flow, String status, int alerts) {}
