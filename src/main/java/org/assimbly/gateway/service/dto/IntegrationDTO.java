package org.assimbly.gateway.service.dto;

import java.io.Serializable;
import java.util.Objects;
import org.assimbly.gateway.domain.enumeration.ConnectorType;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;

/**
 * A DTO for the Integration entity.
 */
public class IntegrationDTO implements Serializable {

    private Long id;

    private String name;

    private String description;

    private GatewayType type;

    private String environmentName;

    private EnvironmentType stage;

    private String defaultFromComponentType;

    private String defaultToComponentType;

    private String defaultErrorComponentType;

    private ConnectorType connectorType;

    /** The number of Systems on its canvas; read-only, a save ignores it. */
    private long systemCount;

    /** Whether it is the Default Integration, which holds the Standalone Flows; read-only, a save ignores it. */
    private boolean standalone;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public GatewayType getType() {
        return type;
    }

    public void setType(GatewayType type) {
        this.type = type;
    }

    public String getEnvironmentName() {
        return environmentName;
    }

    public void setEnvironmentName(String environmentName) {
        this.environmentName = environmentName;
    }

    public EnvironmentType getStage() {
        return stage;
    }

    public void setStage(EnvironmentType stage) {
        this.stage = stage;
    }

    public ConnectorType getConnectorType() {
        return connectorType;
    }

    public void setConnectorType(ConnectorType connectorType) {
        this.connectorType = connectorType;
    }

    public String getDefaultFromComponentType() {
        return defaultFromComponentType;
    }

    public void setDefaultFromComponentType(String defaultFromComponentType) {
        this.defaultFromComponentType = defaultFromComponentType;
    }

    public String getDefaultToComponentType() {
        return defaultToComponentType;
    }

    public void setDefaultToComponentType(String defaultToComponentType) {
        this.defaultToComponentType = defaultToComponentType;
    }

    public String getDefaultErrorComponentType() {
        return defaultErrorComponentType;
    }

    public void setDefaultErrorComponentType(String defaultErrorComponentType) {
        this.defaultErrorComponentType = defaultErrorComponentType;
    }

    public long getSystemCount() {
        return systemCount;
    }

    public void setSystemCount(long systemCount) {
        this.systemCount = systemCount;
    }

    public boolean isStandalone() {
        return standalone;
    }

    public void setStandalone(boolean standalone) {
        this.standalone = standalone;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        IntegrationDTO integrationDTO = (IntegrationDTO) o;
        if (integrationDTO.getId() == null || getId() == null) {
            return false;
        }
        return Objects.equals(getId(), integrationDTO.getId());
    }

    @Override
    public int hashCode() {
        return Objects.hashCode(getId());
    }

    @Override
    public String toString() {
        return (
            "IntegrationDTO{" +
            "id=" +
            getId() +
            ", name='" +
            getName() +
            "'" +
            ", type='" +
            getType() +
            "'" +
            ", environmentName='" +
            getEnvironmentName() +
            "'" +
            ", stage='" +
            getStage() +
            "'" +
            ", connectorType='" +
            getConnectorType() +
            "'" +
            ", defaultFromComponentType='" +
            getDefaultFromComponentType() +
            "'" +
            ", defaultToComponentType='" +
            getDefaultToComponentType() +
            "'" +
            ", defaultErrorComponentType='" +
            getDefaultErrorComponentType() +
            "'" +
            "}"
        );
    }
}
