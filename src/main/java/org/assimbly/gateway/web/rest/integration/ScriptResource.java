package org.assimbly.gateway.web.rest.integration;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import org.assimbly.gateway.service.dto.HandlerFlowDTO;
import org.assimbly.gateway.service.dto.ScriptDTO;
import org.assimbly.gateway.service.script.ScriptService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tech.jhipster.web.util.ResponseUtil;

/**
 * REST controller for Scripts ({@code /api/scripts}): the code a Step uses, and the Flows that use it.
 */
@Tag(name = "Script", description = "Scripts that code Steps use, and their Handler Flows")
@RestController
@RequestMapping("/api")
public class ScriptResource {

    private final Logger log = LoggerFactory.getLogger(ScriptResource.class);

    private final ScriptService scriptService;

    public ScriptResource(ScriptService scriptService) {
        this.scriptService = scriptService;
    }

    @Operation(summary = "List Scripts")
    @GetMapping("/scripts")
    public List<ScriptDTO> getScripts() {
        return scriptService.findAll();
    }

    @Operation(summary = "Get a Script by ID")
    @GetMapping("/scripts/{id}")
    public ResponseEntity<ScriptDTO> getScript(@PathVariable Long id) {
        return ResponseUtil.wrapOrNotFound(scriptService.findOne(id));
    }

    @Operation(summary = "Create a Script")
    @PostMapping("/scripts")
    public ResponseEntity<ScriptDTO> createScript(@RequestBody ScriptDTO dto) throws URISyntaxException {
        log.debug("REST request to create Script : {}", dto.name());
        ScriptDTO created = scriptService.create(dto);
        return ResponseEntity.created(new URI("/api/scripts/" + created.id())).body(created);
    }

    @Operation(summary = "Update a Script")
    @PutMapping("/scripts/{id}")
    public ScriptDTO updateScript(@PathVariable Long id, @RequestBody ScriptDTO dto) {
        log.debug("REST request to update Script : {}", id);
        return scriptService.update(id, dto);
    }

    @Operation(summary = "Delete a Script")
    @DeleteMapping("/scripts/{id}")
    public ResponseEntity<Void> deleteScript(@PathVariable Long id) {
        log.debug("REST request to delete Script : {}", id);
        scriptService.delete(id);
        return ResponseEntity.noContent().build();
    }

    @Operation(summary = "List the Handler Flows of a Script: the Flows with a Step that uses it")
    @GetMapping("/scripts/{id}/flows")
    public ResponseEntity<List<HandlerFlowDTO>> getHandlerFlows(@PathVariable Long id) {
        return ResponseUtil.wrapOrNotFound(scriptService.handlerFlows(id));
    }
}
