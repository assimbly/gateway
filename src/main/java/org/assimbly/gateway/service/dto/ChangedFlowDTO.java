package org.assimbly.gateway.service.dto;

import java.util.List;

/**
 * A Flow whose Steps and Links an Integration's canvas changed. A Channel is held by the Steps of its two Flows
 * (docs/adr/0006-a-channel-is-held-by-its-flows.md), so it can be a Flow of any Integration. Saving it gives the Flow
 * a new version and last-modified date.
 *
 * @param id             the Flow's id
 * @param draft          true when the Flow is a Draft, which switches its auto-start off; false or absent leaves it
 * @param steps          every Step of the Flow's picture, each under a key the client chose
 * @param deletedStepIds the Steps of this Flow to delete, with their Links
 * @param links          the Links between the Steps in {@code steps}; they replace every Link those Steps have
 */
public record ChangedFlowDTO(Long id, Boolean draft, List<KeyedStepDTO> steps, List<Long> deletedStepIds, List<KeyedLinkDTO> links) {}
