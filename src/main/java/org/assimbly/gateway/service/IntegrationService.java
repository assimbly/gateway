package org.assimbly.gateway.service;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.NewFlowDTO;

/**
 * Service Interface for managing Integration.
 */
public interface IntegrationService {
    /**
     * Save a integration. A new one gets each Gateway setting it leaves empty from the existing Integrations or,
     * when it is the first, the settings first start uses ({@link GatewaySettingsDTO#FIRST_START}).
     *
     * @param integrationDTO the entity to save
     * @return the persisted entity
     */
    IntegrationDTO save(IntegrationDTO integrationDTO);

    /**
     * Get all the integrations.
     *
     * @return the list of entities
     */
    List<IntegrationDTO> findAll();

    /**
     * Get the "id" integration.
     *
     * @param id the id of the entity
     * @return the entity
     */
    Optional<IntegrationDTO> findOne(Long id);

    /**
     * Delete the "id" integration, with the Systems placed on its canvas. Refused when it is the only one, because it
     * holds the Gateway settings, and while it still has Flows.
     *
     * @param id the id of the entity
     */
    void delete(Long id);

    /** The Gateway settings, as the oldest Integration holds them; empty while there is no Integration. */
    Optional<GatewaySettingsDTO> findGatewaySettings();

    /** Writes the Gateway settings to every Integration. Refused, changing nothing, without a type or a stage. */
    GatewaySettingsDTO saveGatewaySettings(GatewaySettingsDTO settings);

    /**
     * Saves what changed on the "id" integration's canvas, all or nothing: the positions of the Flows that moved, and
     * the Steps and Links of each changed Flow, which may be a Flow of another integration. A changed Flow's named
     * Steps are written with every field and get the Links the change gives in place of the ones they had; its
     * deleted Steps go with their Links; its other Steps are left as they are. A changed Flow gets a new version and
     * last-modified date; a Flow that only moved keeps both. Refused, changing nothing, when a
     * position names a Flow that is not in this integration or lacks x or y, or when a changed Flow does not exist,
     * is named twice, names a Step, a deleted Step or a key it does not have, or has a Step without a key or a Step type.
     * When the canvas holds Systems, the Systems on it are made to match them, refused as
     * {@link org.assimbly.gateway.service.ExternalSystemService#saveCanvas} says.
     *
     * @param integrationId the id of the integration
     * @param canvas what changed on its canvas
     * @return false when there is no such integration
     */
    boolean saveCanvas(Long integrationId, IntegrationCanvasDTO canvas);

    /**
     * Creates a Flow in the "id" integration with its Steps and Links, all or nothing. It starts as a new Flow the Flow
     * editor makes: version 1, no auto-start, log level off, no notes. Its Steps and Links are checked and written as
     * the canvas save writes a changed Flow's. Refused, creating nothing, without a name or with the name of another
     * Flow, with a role that is not source, action or sink, an editor type other than visual or mapper, only one of x
     * and y, or a Step or Link the canvas save refuses (and any Step with an id).
     *
     * @param integrationId the id of the integration
     * @param newFlow the Flow to create
     * @return the new Flow with its Steps, or empty when there is no such integration
     */
    Optional<FlowDTO> createFlow(Long integrationId, NewFlowDTO newFlow);
}
