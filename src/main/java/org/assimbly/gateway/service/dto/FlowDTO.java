package org.assimbly.gateway.service.dto;

import java.io.Serializable;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.assimbly.gateway.domain.enumeration.LogLevelType;

/**
 * A DTO for the Flow entity.
 */
public class FlowDTO implements Serializable {

    private Long id;

    private String name;

    private String notes;

    private Boolean autoStart;

    private Integer maximumRedeliveries;

    private Integer redeliveryDelay;

    /** The editor the Flow is built in: visual, mapper, route, script or api. */
    private String editorType;

    /** The Flow's role in its Integration: source, action or sink; null until the user picks one. */
    private String type;

    private Boolean loadBalancing;

    private Boolean parallelProcessing;

    private LogLevelType logLevel;

    private Integer instances;

    private Integer version;

    private Instant created;

    private Instant lastModified;

    /** Where the Flow stands on its Integration's canvas; only that canvas writes it, a Flow save ignores it. */
    private Double coordinateX;

    private Double coordinateY;

    private Long integrationId;

    private Set<StepDTO> steps;

    /** The Flow's own Variables by key; null when a client leaves them as they are. */
    private Map<String, String> variables;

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

    public String getNotes() {
        return notes;
    }

    public void setNotes(String notes) {
        this.notes = notes;
    }

    public Boolean isAutoStart() {
        return autoStart;
    }

    public void setAutoStart(Boolean autoStart) {
        this.autoStart = autoStart;
    }

    public Integer getMaximumRedeliveries() {
        return maximumRedeliveries;
    }

    public void setMaximumRedeliveries(Integer maximumRedeliveries) {
        this.maximumRedeliveries = maximumRedeliveries;
    }

    public Integer getRedeliveryDelay() {
        return redeliveryDelay;
    }

    public void setRedeliveryDelay(Integer redeliveryDelay) {
        this.redeliveryDelay = redeliveryDelay;
    }

    public String getEditorType() {
        return editorType;
    }

    public void setEditorType(String editorType) {
        this.editorType = editorType;
    }

    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public Boolean isLoadBalancing() {
        return loadBalancing;
    }

    public void setLoadBalancing(Boolean loadBalancing) {
        this.loadBalancing = loadBalancing;
    }

    public Boolean isParallelProcessing() {
        return parallelProcessing;
    }

    public void setParallelProcessing(Boolean parallelProcessing) {
        this.parallelProcessing = parallelProcessing;
    }

    public LogLevelType getLogLevel() {
        return logLevel;
    }

    public void setLogLevel(LogLevelType logLevel) {
        this.logLevel = logLevel;
    }

    public Integer getInstances() {
        return instances;
    }

    public void setInstances(Integer instances) {
        this.instances = instances;
    }

    public Integer getVersion() {
        return version;
    }

    public void setVersion(Integer version) {
        this.version = version;
    }

    public Instant getCreated() {
        return created;
    }

    public void setCreated(Instant created) {
        this.created = created;
    }

    public Instant getLastModified() {
        return lastModified;
    }

    public void setLastModified(Instant lastModified) {
        this.lastModified = lastModified;
    }

    public Double getCoordinateX() {
        return coordinateX;
    }

    public void setCoordinateX(Double coordinateX) {
        this.coordinateX = coordinateX;
    }

    public Double getCoordinateY() {
        return coordinateY;
    }

    public void setCoordinateY(Double coordinateY) {
        this.coordinateY = coordinateY;
    }

    public Long getIntegrationId() {
        return integrationId;
    }

    public void setIntegrationId(Long integrationId) {
        this.integrationId = integrationId;
    }

    public Set<StepDTO> getSteps() {
        return steps;
    }

    public void setSteps(Set<StepDTO> steps) {
        this.steps = steps;
    }

    public Map<String, String> getVariables() {
        return variables;
    }

    public void setVariables(Map<String, String> variables) {
        this.variables = variables;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (o == null || getClass() != o.getClass()) {
            return false;
        }

        FlowDTO flowDTO = (FlowDTO) o;
        if (flowDTO.getId() == null || getId() == null) {
            return false;
        }
        return Objects.equals(getId(), flowDTO.getId());
    }

    @Override
    public int hashCode() {
        return Objects.hashCode(getId());
    }

    @Override
    public String toString() {
        return (
            "FlowDTO{" +
            "id=" +
            getId() +
            ", name='" +
            getName() +
            "'" +
            ", autoStart='" +
            isAutoStart() +
            "'" +
            ", maximumRedeliveries=" +
            getMaximumRedeliveries() +
            ", redeliveryDelay=" +
            getRedeliveryDelay() +
            ", editorType='" +
            getEditorType() +
            "'" +
            ", type='" +
            getType() +
            "'" +
            ", loadBalancing='" +
            isLoadBalancing() +
            "'" +
            ", parallelProcessing='" +
            isParallelProcessing() +
            "'" +
            ", logLevel='" +
            getLogLevel() +
            "'" +
            ", instances=" +
            getInstances() +
            ", integration=" +
            getIntegrationId() +
            ", steps=" +
            getSteps() +
            "}"
        );
    }
}
