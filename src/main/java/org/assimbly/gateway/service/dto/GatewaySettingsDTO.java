package org.assimbly.gateway.service.dto;

import org.assimbly.gateway.domain.enumeration.ConnectorType;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;

/**
 * The Gateway settings: stored on each Integration, but the same for all of them (docs/specs/integrations.md).
 */
public record GatewaySettingsDTO(
    GatewayType type,
    EnvironmentType stage,
    String environmentName,
    ConnectorType connectorType,
    String defaultFromComponentType,
    String defaultToComponentType,
    String defaultErrorComponentType
) {
    /** The settings a new Gateway starts with: its first Integration gets them wherever it leaves one empty. */
    public static final GatewaySettingsDTO FIRST_START = new GatewaySettingsDTO(
        GatewayType.FULL,
        EnvironmentType.DEVELOPMENT,
        "Dev1",
        null,
        "file",
        "file",
        "file"
    );
}
