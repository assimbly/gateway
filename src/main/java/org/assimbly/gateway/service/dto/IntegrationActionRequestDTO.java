package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * Optional request body for an Integration lifecycle action ({@code POST /api/integrations/{id}/{action}}).
 *
 * @param draftFlowIds Flow ids the caller knows are unfinished Drafts (e.g. from component schema path checks);
 *                     when non-empty, Start, Resume and Restart skip all Flows and report those Drafts in {@code skipped}
 */
public record IntegrationActionRequestDTO(List<Long> draftFlowIds) {}
