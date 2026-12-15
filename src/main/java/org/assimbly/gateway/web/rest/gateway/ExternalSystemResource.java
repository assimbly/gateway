package org.assimbly.gateway.web.rest.gateway;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.dto.ExternalSystemDTO;
import org.assimbly.gateway.service.dto.ExternalSystemPlacementDTO;
import org.assimbly.gateway.web.rest.errors.BadRequestAlertException;
import org.assimbly.gateway.web.rest.util.HeaderUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import tech.jhipster.web.util.ResponseUtil;

/**
 * REST controller for Systems: outside applications, such as SAP, defined once and placed on any Integration's canvas.
 * Any signed-in user may manage them, as with Flows.
 */
@Tag(name = "Systems", description = "Manage the Systems that Integrations exchange messages with")
@RestController
@RequestMapping("/api")
public class ExternalSystemResource {

    private final Logger log = LoggerFactory.getLogger(ExternalSystemResource.class);

    private static final String ENTITY_NAME = "system";

    private final ExternalSystemService externalSystemService;

    public ExternalSystemResource(ExternalSystemService externalSystemService) {
        this.externalSystemService = externalSystemService;
    }

    @Operation(summary = "List Systems", description = "Sorted by name, each with the integrations it is placed on.")
    @GetMapping("/systems")
    public List<ExternalSystemDTO> getAllSystems() {
        log.debug("REST request to get all Systems");
        return externalSystemService.findAll();
    }

    @Operation(summary = "Get a System", description = "With the integrations it is placed on, sorted by name.")
    @GetMapping("/systems/{id}")
    public ResponseEntity<ExternalSystemDTO> getSystem(@PathVariable("id") Long id) {
        log.debug("REST request to get System : {}", id);
        return ResponseUtil.wrapOrNotFound(externalSystemService.findOne(id));
    }

    @Operation(
        summary = "Create a System",
        description = "Refused (400) without a name, with a name another System has in any case, with a name over 255 or a description over 2000 characters, " +
            "or with a url that is not an absolute http or https url of at most 2048 characters."
    )
    @PostMapping("/systems")
    public ResponseEntity<ExternalSystemDTO> createSystem(@RequestBody ExternalSystemDTO system) throws URISyntaxException {
        log.debug("REST request to create System : {}", system);
        if (system.id() != null) {
            throw new BadRequestAlertException("A new System cannot already have an ID", ENTITY_NAME, "idexists");
        }
        ExternalSystemDTO result = externalSystemService.create(system);
        return ResponseEntity.created(new URI("/api/systems/" + result.id()))
            .headers(HeaderUtil.createEntityCreationAlert(ENTITY_NAME, result.id().toString()))
            .body(result);
    }

    @Operation(summary = "Update a System", description = "Refused (400) as a create is; 404 when there is no such System.")
    @PutMapping("/systems/{id}")
    public ResponseEntity<ExternalSystemDTO> updateSystem(@PathVariable("id") Long id, @RequestBody ExternalSystemDTO system) {
        log.debug("REST request to update System {} : {}", id, system);
        return externalSystemService
            .update(id, system)
            .map(result -> ResponseEntity.ok().headers(HeaderUtil.createEntityUpdateAlert(ENTITY_NAME, id.toString())).body(result))
            .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @Operation(
        summary = "Delete a System",
        description = "Refused (400) while it is on any Integration's canvas; 404 when there is no such System."
    )
    @DeleteMapping("/systems/{id}")
    public ResponseEntity<Void> deleteSystem(@PathVariable("id") Long id) {
        log.debug("REST request to delete System : {}", id);
        if (!externalSystemService.delete(id)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok().headers(HeaderUtil.createEntityDeletionAlert(ENTITY_NAME, id.toString())).build();
    }

    @Operation(
        summary = "List the Systems on an integration's canvas",
        description = "Each with its position and its lines to Flows, sorted by name; 404 when there is no such integration."
    )
    @GetMapping("/integrations/{id}/systems")
    public ResponseEntity<List<ExternalSystemPlacementDTO>> getIntegrationSystems(@PathVariable("id") Long id) {
        log.debug("REST request to get the Systems on the canvas of Integration : {}", id);
        return ResponseUtil.wrapOrNotFound(externalSystemService.findPlacements(id));
    }
}
