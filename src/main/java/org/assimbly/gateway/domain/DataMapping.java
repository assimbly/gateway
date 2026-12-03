package org.assimbly.gateway.domain;

import jakarta.persistence.*;
import java.io.Serial;
import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;

/**
 * A saved Visual Data Mapper definition (Mapping IR JSON + compiled DataSonnet script).
 * The visual editor reads and writes {@link #mappingIr}; {@link #compiledScript} is a one-way compiled artifact
 * (or the user's raw DataSonnet script when {@link #mode} is {@code "code"}).
 */
@Entity
@Table(name = "data_mapping")
public class DataMapping implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "sequenceGenerator")
    @SequenceGenerator(name = "sequenceGenerator", sequenceName = "sequence_generator")
    @Column(name = "id")
    private Long id;

    @Column(name = "name", nullable = false, unique = true)
    private String name;

    @Lob
    @Column(name = "description")
    private String description;

    @Column(name = "source_mime_type", nullable = false, length = 100)
    private String sourceMimeType;

    @Column(name = "target_mime_type", nullable = false, length = 100)
    private String targetMimeType;

    @Column(name = "mode", nullable = false, length = 16)
    private String mode = "visual";

    @Lob
    @Column(name = "mapping_ir", nullable = false)
    private String mappingIr;

    @Lob
    @Column(name = "compiled_script")
    private String compiledScript;

    @Lob
    @Column(name = "sample_input")
    private String sampleInput;

    @Column(name = "last_modified_date")
    private Instant lastModifiedDate;

    @ManyToOne
    @JoinColumn(name = "integration_id")
    private Integration integration;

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

    public String getSourceMimeType() {
        return sourceMimeType;
    }

    public void setSourceMimeType(String sourceMimeType) {
        this.sourceMimeType = sourceMimeType;
    }

    public String getTargetMimeType() {
        return targetMimeType;
    }

    public void setTargetMimeType(String targetMimeType) {
        this.targetMimeType = targetMimeType;
    }

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public String getMappingIr() {
        return mappingIr;
    }

    public void setMappingIr(String mappingIr) {
        this.mappingIr = mappingIr;
    }

    public String getCompiledScript() {
        return compiledScript;
    }

    public void setCompiledScript(String compiledScript) {
        this.compiledScript = compiledScript;
    }

    public String getSampleInput() {
        return sampleInput;
    }

    public void setSampleInput(String sampleInput) {
        this.sampleInput = sampleInput;
    }

    public Instant getLastModifiedDate() {
        return lastModifiedDate;
    }

    public void setLastModifiedDate(Instant lastModifiedDate) {
        this.lastModifiedDate = lastModifiedDate;
    }

    public Integration getIntegration() {
        return integration;
    }

    public void setIntegration(Integration integration) {
        this.integration = integration;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) {
            return true;
        }
        if (!(o instanceof DataMapping other) || other.getId() == null || getId() == null) {
            return false;
        }
        return Objects.equals(getId(), other.getId());
    }

    @Override
    public int hashCode() {
        return getClass().hashCode();
    }
}
