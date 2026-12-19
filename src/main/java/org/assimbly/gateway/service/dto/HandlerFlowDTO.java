package org.assimbly.gateway.service.dto;

/** A Flow that has a Step using a Script, with the Integration it is in. */
public record HandlerFlowDTO(Long id, String name, Long integrationId, String integrationName) {}
