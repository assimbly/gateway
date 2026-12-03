package org.assimbly.gateway.service.mapper;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.DataMapping;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.DataMappingDTO;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Persistence service for Visual Data Mapper definitions ({@link DataMapping}).
 */
@Service
@Transactional
public class DataMappingService {

    private static final String DEFAULT_MIME = "application/json";
    private static final String DEFAULT_IR =
        "{\"version\":\"1.0\",\"source\":{\"mimeType\":\"application/json\",\"schema\":{\"id\":\"src:__root__\",\"name\":\"root\",\"path\":\"\",\"type\":\"object\",\"kind\":\"field\",\"children\":[]}},\"target\":{\"mimeType\":\"application/json\",\"schema\":{\"id\":\"tgt:__root__\",\"name\":\"root\",\"path\":\"\",\"type\":\"object\",\"kind\":\"field\",\"children\":[]}},\"mode\":\"visual\",\"loops\":[],\"mappings\":[]}";

    private final DataMappingRepository repository;
    private final IntegrationRepository integrationRepository;
    private final ObjectMapper objectMapper;

    public DataMappingService(DataMappingRepository repository, IntegrationRepository integrationRepository, ObjectMapper objectMapper) {
        this.repository = repository;
        this.integrationRepository = integrationRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public List<DataMappingDTO> findAll() {
        return repository.findAllByOrderByNameAsc().stream().map(this::toDto).toList();
    }

    @Transactional(readOnly = true)
    public Optional<DataMappingDTO> findOne(Long id) {
        return repository.findById(id).map(this::toDto);
    }

    public DataMappingDTO create(DataMappingDTO dto) {
        String name = required(dto.name(), "Give the mapping a name.");
        if (repository.findByNameIgnoreCase(name).isPresent()) {
            throw new ApiRuleException("A mapping named '" + name + "' already exists.");
        }
        DataMapping entity = new DataMapping();
        entity.setIntegration(resolveIntegration(dto.integrationId()));
        applyFields(entity, dto, name);
        return toDto(repository.save(entity));
    }

    public DataMappingDTO update(Long id, DataMappingDTO dto) {
        DataMapping entity = repository.findById(id).orElseThrow(() -> new ApiRuleException("Mapping not found: " + id));
        String name = required(dto.name(), "Give the mapping a name.");
        repository
            .findByNameIgnoreCase(name)
            .filter(other -> !other.getId().equals(id))
            .ifPresent(other -> {
                throw new ApiRuleException("A mapping named '" + name + "' already exists.");
            });
        applyFields(entity, dto, name);
        return toDto(repository.save(entity));
    }

    public void delete(Long id) {
        repository.deleteById(id);
    }

    private void applyFields(DataMapping entity, DataMappingDTO dto, String name) {
        entity.setName(name);
        entity.setDescription(dto.description());
        entity.setSourceMimeType(notBlank(dto.sourceMimeType(), DEFAULT_MIME));
        entity.setTargetMimeType(notBlank(dto.targetMimeType(), DEFAULT_MIME));
        entity.setMode("code".equalsIgnoreCase(dto.mode()) ? "code" : "visual");
        entity.setMappingIr(notBlank(dto.mappingIr(), DEFAULT_IR));
        entity.setCompiledScript(dto.compiledScript());
        entity.setSampleInput(dto.sampleInput());
        entity.setLastModifiedDate(Instant.now());
    }

    private Integration resolveIntegration(Long integrationId) {
        if (integrationId != null) {
            return integrationRepository.findById(integrationId).orElse(null);
        }
        return integrationRepository.findAll().stream().findFirst().orElse(null);
    }

    private DataMappingDTO toDto(DataMapping entity) {
        return new DataMappingDTO(
            entity.getId(),
            entity.getName(),
            entity.getDescription(),
            entity.getSourceMimeType(),
            entity.getTargetMimeType(),
            entity.getMode(),
            entity.getMappingIr(),
            entity.getCompiledScript(),
            entity.getSampleInput(),
            countMappings(entity.getMappingIr()),
            entity.getIntegration() != null ? entity.getIntegration().getId() : null,
            entity.getLastModifiedDate()
        );
    }

    private int countMappings(String mappingIr) {
        if (mappingIr == null || mappingIr.isBlank()) {
            return 0;
        }
        try {
            JsonNode root = objectMapper.readTree(mappingIr);
            JsonNode mappings = root.get("mappings");
            return mappings != null && mappings.isArray() ? mappings.size() : 0;
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static String required(String value, String message) {
        if (value == null || value.isBlank()) {
            throw new ApiRuleException(message);
        }
        return value.trim();
    }

    private static String notBlank(String value, String fallback) {
        return value != null && !value.isBlank() ? value.trim() : fallback;
    }
}
