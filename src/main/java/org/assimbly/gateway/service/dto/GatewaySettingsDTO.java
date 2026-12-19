package org.assimbly.gateway.service.dto;

import org.assimbly.gateway.domain.Integration;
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

    public static GatewaySettingsDTO of(Integration integration) {
        return new GatewaySettingsDTO(
            integration.getType(),
            integration.getStage(),
            integration.getEnvironmentName(),
            integration.getConnectorType(),
            integration.getDefaultFromComponentType(),
            integration.getDefaultToComponentType(),
            integration.getDefaultErrorComponentType()
        );
    }

    public void applyTo(Integration integration) {
        integration.setType(type);
        integration.setStage(stage);
        integration.setEnvironmentName(environmentName);
        integration.setConnectorType(connectorType);
        integration.setDefaultFromComponentType(defaultFromComponentType);
        integration.setDefaultToComponentType(defaultToComponentType);
        integration.setDefaultErrorComponentType(defaultErrorComponentType);
    }
}
