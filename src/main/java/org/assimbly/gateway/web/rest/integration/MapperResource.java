package org.assimbly.gateway.web.rest.integration;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.assimbly.gateway.service.dto.DataMappingDTO;
import org.assimbly.gateway.service.dto.MapperPreviewRequestDTO;
import org.assimbly.gateway.service.dto.MapperPreviewResponseDTO;
import org.assimbly.gateway.service.mapper.DataMappingService;
import org.assimbly.gateway.service.mapper.DataSonnetPreviewService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tech.jhipster.web.util.ResponseUtil;

/**
 * REST controller for the Visual Data Mapper (DataSonnet): stateless transformation preview
 * ({@code POST /api/mapper/preview}) and CRUD management for saved mappings ({@code /api/mappers}).
 */
@Tag(name = "Mapper", description = "Visual Data Mapper (DataSonnet) definitions and stateless transformation preview")
@RestController
@RequestMapping("/api")
public class MapperResource {

    private final Logger log = LoggerFactory.getLogger(MapperResource.class);

    private final DataSonnetPreviewService previewService;
    private final DataMappingService mappingService;

    public MapperResource(DataSonnetPreviewService previewService, DataMappingService mappingService) {
        this.previewService = previewService;
        this.mappingService = mappingService;
    }

    @Operation(summary = "Stateless DataSonnet transformation preview")
    @PostMapping("/mapper/preview")
    public MapperPreviewResponseDTO preview(@RequestBody MapperPreviewRequestDTO request) {
        log.debug("REST request to preview DataSonnet mapping ({} -> {})", request.inputMimeType(), request.outputMimeType());
        return previewService.preview(request);
    }

    @Operation(summary = "List saved data mappings")
    @GetMapping("/mappers")
    public List<DataMappingDTO> getMappings() {
        return mappingService.findAll();
    }

    @Operation(summary = "Get a data mapping by ID")
    @GetMapping("/mappers/{id}")
    public ResponseEntity<DataMappingDTO> getMapping(@PathVariable Long id) {
        return ResponseUtil.wrapOrNotFound(mappingService.findOne(id));
    }

    @Operation(summary = "Create a data mapping")
    @PostMapping("/mappers")
    public ResponseEntity<DataMappingDTO> createMapping(@RequestBody DataMappingDTO dto) throws URISyntaxException {
        log.debug("REST request to create DataMapping : {}", dto.name());
        DataMappingDTO created = mappingService.create(dto);
        return ResponseEntity.created(new URI("/api/mappers/" + created.id())).body(created);
    }

    @Operation(summary = "Update a data mapping")
    @PutMapping("/mappers/{id}")
    public DataMappingDTO updateMapping(@PathVariable Long id, @RequestBody DataMappingDTO dto) {
        log.debug("REST request to update DataMapping : {}", id);
        return mappingService.update(id, dto);
    }

    @Operation(summary = "Delete a data mapping")
    @DeleteMapping("/mappers/{id}")
    public ResponseEntity<Void> deleteMapping(@PathVariable Long id) {
        log.debug("REST request to delete DataMapping : {}", id);
        mappingService.delete(id);
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "Export a saved data mapping's compiled DataSonnet (.ds) script")
    @GetMapping("/mappers/{id}/script")
    public ResponseEntity<String> exportScript(@PathVariable Long id) {
        return mappingService
            .findOne(id)
            .map(dto -> {
                String safeName = dto.name().replaceAll("[^A-Za-z0-9._-]+", "-");
                String script = dto.compiledScript() != null ? dto.compiledScript() : "";
                return ResponseEntity.ok()
                    .contentType(new MediaType("text", "plain", StandardCharsets.UTF_8))
                    .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment()
                            .filename(safeName + ".ds")
                            .build()
                            .toString()
                    )
                    .body(script);
            })
            .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
