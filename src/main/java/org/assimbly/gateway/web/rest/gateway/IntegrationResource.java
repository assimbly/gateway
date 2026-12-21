package org.assimbly.gateway.web.rest.gateway;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.File;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.security.AuthoritiesConstants;
import org.assimbly.gateway.service.IntegrationRuntimeService;
import org.assimbly.gateway.service.IntegrationService;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationActionRequestDTO;
import org.assimbly.gateway.service.dto.IntegrationActionResultDTO;
import org.assimbly.gateway.service.dto.IntegrationCanvasDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.assimbly.gateway.service.dto.IntegrationRuntimeDTO;
import org.assimbly.gateway.service.dto.NewApiDTO;
import org.assimbly.gateway.service.dto.NewFlowDTO;
import org.assimbly.gateway.web.rest.errors.BadRequestAlertException;
import org.assimbly.gateway.web.rest.util.FlowLogFilter;
import org.assimbly.gateway.web.rest.util.HeaderUtil;
import org.assimbly.gateway.web.rest.util.LogUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import tech.jhipster.web.util.ResponseUtil;

/**
 * REST controller for managing Integration.
 */
@Tag(name = "Integrations", description = "Manage integrations")
@RestController
@RequestMapping("/api")
public class IntegrationResource {

    @Autowired
    private org.assimbly.gateway.config.exporting.Export confExport;

    private final Logger log = LoggerFactory.getLogger(IntegrationResource.class);

    private static final String ENTITY_NAME = "integration";

    private final IntegrationService integrationService;

    private final IntegrationRuntimeService integrationRuntimeService;

    public IntegrationResource(IntegrationService integrationService, IntegrationRuntimeService integrationRuntimeService) {
        this.integrationService = integrationService;
        this.integrationRuntimeService = integrationRuntimeService;
    }

    /**
     * POST  /integrations : Create a new integration.
     *
     * @param integrationDTO the integrationDTO to create
     * @return the ResponseEntity with status 201 (Created) and with body the new integrationDTO, or with status 400 (Bad Request) if the integration has already an ID
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(
        summary = "Create an integration",
        description = "The Gateway settings are taken from the existing integrations, whatever is sent for them. Only the first integration keeps the ones it sends, with the first-start defaults for those left empty. Refused (400) when the description has more than 2000 characters."
    )
    @PostMapping("/integrations")
    public ResponseEntity<IntegrationDTO> createIntegration(@RequestBody IntegrationDTO integrationDTO) throws URISyntaxException {
        log.debug("REST request to save Integration : {}", integrationDTO);
        if (integrationDTO.getId() != null) {
            throw new BadRequestAlertException("A new integration cannot already have an ID", ENTITY_NAME, "idexists");
        }
        IntegrationDTO result = integrationService.save(integrationDTO);
        return ResponseEntity.created(new URI("/api/integrations/" + result.getId()))
            .headers(HeaderUtil.createEntityCreationAlert(ENTITY_NAME, result.getId().toString()))
            .body(result);
    }

    /**
     * PUT  /integrations : Updates an existing integration.
     *
     * @param integrationDTO the integrationDTO to update
     * @return the ResponseEntity with status 200 (OK) and with body the updated integrationDTO,
     * or with status 400 (Bad Request) if the integrationDTO is not valid or there is no such integration,
     * or with status 500 (Internal Server Error) if the integrationDTO couldn't be updated
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(
        summary = "Update an integration",
        description = "Changes the name and description. The Gateway settings stay as they are, whatever is sent for them; PUT /api/gateway-settings changes those. Refused (400) when the integration doesn't exist or the description has more than 2000 characters."
    )
    @PutMapping("/integrations")
    public ResponseEntity<IntegrationDTO> updateIntegration(@RequestBody IntegrationDTO integrationDTO) throws URISyntaxException {
        log.debug("REST request to update Integration : {}", integrationDTO);
        if (integrationDTO.getId() == null) {
            throw new BadRequestAlertException("Invalid id", ENTITY_NAME, "idnull");
        }

        IntegrationDTO result = integrationService.save(integrationDTO);

        return ResponseEntity.ok().headers(HeaderUtil.createEntityUpdateAlert(ENTITY_NAME, integrationDTO.getId().toString())).body(result);
    }

    /**
     * GET  /integrations : get all the integrations.
     *
     * @return the ResponseEntity with status 200 (OK) and the list of integrations in body
     */
    @Operation(summary = "List integrations")
    @GetMapping("/integrations")
    public List<IntegrationDTO> getAllIntegrations() {
        log.debug("REST request to get all Integrations");
        return integrationService.findAll();
    }

    /**
     * GET  /integrations/runtime : live runtime summary (Flow status and alert counts) for every integration.
     *
     * @return the ResponseEntity with status 200 (OK) and the list of integration runtime summaries
     */
    @Operation(
        summary = "Get runtime status of all integrations",
        description = "Returns every integration's Flows with their live runtime status and alert count in one request."
    )
    @GetMapping("/integrations/runtime")
    public List<IntegrationRuntimeDTO> getAllIntegrationRuntimes() {
        log.debug("REST request to get runtime summary of all Integrations");
        return integrationRuntimeService.allRuntimes();
    }

    /**
     * GET  /integrations/:id/runtime : live runtime summary (Flow status and alert counts) for one integration.
     *
     * @param id the id of the integration
     * @return the ResponseEntity with status 200 (OK) and the runtime summary, or 404 (Not Found)
     */
    @Operation(
        summary = "Get runtime status of an integration",
        description = "Returns the integration's Flows with their live runtime status and alert count in one request."
    )
    @GetMapping("/integrations/{id}/runtime")
    public ResponseEntity<IntegrationRuntimeDTO> getIntegrationRuntime(@PathVariable(value = "id") Long id) {
        log.debug("REST request to get runtime summary of Integration : {}", id);
        return ResponseUtil.wrapOrNotFound(integrationRuntimeService.runtime(id));
    }

    /**
     * POST  /integrations/:id/:action : runs a lifecycle action (start, stop, pause, resume, restart) across an
     * integration's Flows in channel dependency order.
     *
     * @param id the id of the integration
     * @param action one of start, stop, pause, resume, restart
     * @param request optional draft Flow ids to skip
     * @return the ResponseEntity with status 200 (OK) and per-Flow outcome, or 404 (Not Found)
     */
    @Operation(
        summary = "Run a lifecycle action on an integration",
        description = "Executes start, stop, pause, resume or restart across the integration's Flows in channel dependency order (receivers before senders for start/resume/restart; senders before receivers for stop/pause). A failure on one Flow is recorded as an Alert and does not stop the remaining Flows."
    )
    @PostMapping("/integrations/{id}/{action:start|stop|pause|resume|restart}")
    public ResponseEntity<IntegrationActionResultDTO> runIntegrationAction(
        @PathVariable("id") Long id,
        @PathVariable("action") String action,
        @RequestBody(required = false) IntegrationActionRequestDTO request
    ) {
        log.debug("REST request to {} Integration : {}", action, id);
        List<Long> draftFlowIds = request == null ? List.of() : request.draftFlowIds();
        return ResponseUtil.wrapOrNotFound(integrationRuntimeService.runAction(id, action, draftFlowIds));
    }

    /**
     * GET  /integrations/:id : get the "id" integration.
     *
     * @param id the id of the integrationDTO to retrieve
     * @return the ResponseEntity with status 200 (OK) and with body the integrationDTO, or with status 404 (Not Found)
     */
    @Operation(summary = "Get an integration")
    @GetMapping("/integrations/{id}")
    public ResponseEntity<IntegrationDTO> getIntegration(@PathVariable(value = "id") Long id) {
        log.debug("REST request to get Integration : {}", id);
        Optional<IntegrationDTO> integrationDTO = integrationService.findOne(id);
        return ResponseUtil.wrapOrNotFound(integrationDTO);
    }

    /**
     * DELETE  /integrations/:id : delete the "id" integration.
     *
     * @param id the id of the integrationDTO to delete
     * @param withFlows whether its Flows and APIs are deleted with it
     * @return the ResponseEntity with status 200 (OK), or with status 400 (Bad Request) when it is the only integration or
     * the Default Integration, while it still has Flows or APIs and withFlows is false, or when withFlows is true and one of its Flows is running or paused
     */
    @Operation(
        summary = "Delete an integration",
        description = "Refused (400) when it is the only integration, which holds the Gateway settings, when it is the Default Integration (the oldest), which holds the Standalone Flows, and while it still has Flows or APIs. With withFlows=true, its APIs with their Handler Flows and its other Flows are deleted with it, all or nothing; refused (400), deleting nothing, while one of its Flows is running or paused in the runtime, or when the runtime can't say."
    )
    @DeleteMapping("/integrations/{id}")
    public ResponseEntity<Void> deleteIntegration(
        @PathVariable("id") Long id,
        @Parameter(description = "Also delete its Flows and APIs") @RequestParam(
            value = "withFlows",
            defaultValue = "false"
        ) boolean withFlows
    ) {
        log.debug("REST request to delete Integration : {} with Flows : {}", id, withFlows);

        if (withFlows) {
            integrationService.deleteWithFlows(id);
        } else {
            integrationService.delete(id);
        }
        return ResponseEntity.ok().headers(HeaderUtil.createEntityDeletionAlert(ENTITY_NAME, id.toString())).build();
    }

    /**
     * PUT  /integrations/:id/canvas : saves what changed on the "id" integration's canvas, all or nothing.
     *
     * @param id the id of the integration
     * @param canvas the positions of the Flows that moved and, optionally, the Steps and Links of the Flows that changed
     * @return the ResponseEntity with status 204 (No Content), with status 400 (Bad Request) when a position names a
     * Flow that is not in this integration or lacks x or y, or a changed Flow does not exist, is named twice or names a
     * Step, deleted Step or key it does not have or a Step without a key or Step type, or with status 404 (Not Found) when there is no such integration
     */
    @Operation(
        summary = "Save an integration's canvas",
        description = "Stores the positions of the Flows that moved and the Steps and Links of the Flows that changed, which may be Flows of another integration, all or nothing. Refused (400), changing nothing, when a position names a Flow that is not in this integration or lacks x or y, or when a changed Flow does not exist, is named twice, names a Step, deleted Step or key it does not have, or has a Step without a key or Step type, or when a coordinate is not a finite number or a list has a null entry. With systems, the Systems on the canvas are made to match them, all of them in one list; without, they stay as they are."
    )
    @PutMapping("/integrations/{id}/canvas")
    public ResponseEntity<Void> saveCanvas(@PathVariable("id") Long id, @RequestBody IntegrationCanvasDTO canvas) {
        log.debug("REST request to save the canvas of Integration {} : {}", id, canvas);
        return integrationService.saveCanvas(id, canvas) ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    /**
     * POST  /integrations/:id/flows : creates a Flow on the "id" integration's canvas, with its Steps and Links, all or nothing.
     *
     * @param id the id of the integration
     * @param newFlow the Flow's name, editor type, role, position, Steps and Links
     * @return the ResponseEntity with status 201 (Created) and with body the new Flow with its Steps, with status 400
     * (Bad Request) when the Flow or one of its Steps or Links breaks a rule, or with status 404 (Not Found) when there
     * is no such integration
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(
        summary = "Create a Flow on an integration's canvas",
        description = "Creates a Visual or Mapper Flow at once, with the Steps it starts with, as a new Flow from the Flow editor starts: version 1, no auto-start, log level off. Refused (400), creating nothing, without a name or with the name of another Flow, with a role (type) that is not source, action or sink, an editor type other than visual or mapper, only one of x and y or one that is not a finite number, or a Step or Link the canvas save refuses: a Step with an id, without a key or Step type, two Steps with one key, or a Link between keys that are not its Steps'."
    )
    @PostMapping("/integrations/{id}/flows")
    public ResponseEntity<FlowDTO> createFlow(@PathVariable("id") Long id, @RequestBody NewFlowDTO newFlow) throws URISyntaxException {
        log.debug("REST request to create a Flow in Integration {} : {}", id, newFlow);
        Optional<FlowDTO> created = integrationService.createFlow(id, newFlow);
        if (created.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        FlowDTO result = created.get();
        return ResponseEntity.created(new URI("/api/flows/" + result.getId()))
            .headers(HeaderUtil.createEntityCreationAlert("flow", result.getId().toString()))
            .body(result);
    }

    /**
     * POST  /integrations/:id/apis : creates an API on the "id" integration's canvas, with one Operation, POST /, all or nothing.
     *
     * @param id the id of the integration
     * @param newApi the API's name and base path, and where its Handler Flow stands
     * @return the ResponseEntity with status 201 (Created) and with body the Operation's Handler Flow with its Steps, with
     * status 400 (Bad Request) when the API breaks a rule, or with status 404 (Not Found) when there is no such integration
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(
        summary = "Create an API on an integration's canvas",
        description = "Creates an API in the integration with one Operation, POST /, as the API designer does, and returns that Operation's Handler Flow: a Source named as the API, at the given position, which stands for the API on the canvas. Refused (400), creating nothing, when the name or base path breaks a rule of the API designer, such as a name or base path another API has or a base path that does not start with /, when another Flow has the name, or with only one of x and y or one that is not a finite number."
    )
    @PostMapping("/integrations/{id}/apis")
    public ResponseEntity<FlowDTO> createApi(@PathVariable("id") Long id, @RequestBody NewApiDTO newApi) throws URISyntaxException {
        log.debug("REST request to create an API in Integration {} : {}", id, newApi);
        Optional<FlowDTO> created = integrationService.createApi(id, newApi);
        if (created.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        FlowDTO result = created.get();
        return ResponseEntity.created(new URI("/api/flows/" + result.getId()))
            .headers(HeaderUtil.createEntityCreationAlert("flow", result.getId().toString()))
            .body(result);
    }

    /**
     * GET  /gateway-settings : the Gateway settings, which every Integration shares.
     *
     * @return the ResponseEntity with status 200 (OK) and the settings, or with status 404 (Not Found) while there is no integration
     */
    @Operation(
        summary = "Get the Gateway settings",
        description = "Stage, type, environment name and default components, the same for every integration."
    )
    @GetMapping("/gateway-settings")
    @PreAuthorize("hasAuthority(\"" + AuthoritiesConstants.ADMIN + "\")")
    public ResponseEntity<GatewaySettingsDTO> getGatewaySettings() {
        log.debug("REST request to get the Gateway settings");
        return ResponseUtil.wrapOrNotFound(integrationService.findGatewaySettings());
    }

    /**
     * PUT  /gateway-settings : writes the Gateway settings to every Integration.
     *
     * @param settings the Gateway settings
     * @return the ResponseEntity with status 200 (OK) and the settings, or with status 400 (Bad Request) without a type or a stage
     */
    @Operation(
        summary = "Update the Gateway settings",
        description = "Writes the same values to every integration. Refused (400) when type or stage is missing."
    )
    @PutMapping("/gateway-settings")
    @PreAuthorize("hasAuthority(\"" + AuthoritiesConstants.ADMIN + "\")")
    public ResponseEntity<GatewaySettingsDTO> updateGatewaySettings(@RequestBody GatewaySettingsDTO settings) {
        log.debug("REST request to update the Gateway settings : {}", settings);
        return ResponseEntity.ok(integrationService.saveGatewaySettings(settings));
    }

    /**
     * Get  /getlog : get tail of log file for the webapplication, or the last entries of one Flow in it.
     *
     * @param lines (number of lines to return, or with flowId the number of entries)
     * @param flowId (optional, only the entries this Flow logged)
     * @return the ResponseEntity with status 200 (Successful) and status 400 (Bad Request) if the configuration failed
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(
        summary = "Get the last lines of the integration log",
        description = "With flowId, the last entries the Flow logged: its Log Steps, Error Handler and when it was started or stopped."
    )
    @GetMapping(path = "/logs/{integrationid}/log/{lines}", produces = { MediaType.TEXT_PLAIN_VALUE })
    public ResponseEntity<String> getLog(
        @Parameter(hidden = true) @RequestHeader("Accept") String mediaType,
        @PathVariable("integrationid") Long integrationid,
        @Parameter(description = "Number of lines, or with flowId the number of entries") @PathVariable("lines") int lines,
        @Parameter(description = "Only the entries of this Flow") @RequestParam(value = "flowId", required = false) Long flowId
    ) throws Exception {
        try {
            File file = new File(System.getProperty("java.io.tmpdir") + "/spring.log");
            String springLog = flowId == null ? LogUtil.tail(file, lines) : FlowLogFilter.tail(file, flowId, lines);
            return org.assimbly.gateway.web.rest.util.ResponseUtil.createSuccessResponse(
                integrationid,
                mediaType,
                "getLog",
                springLog,
                true
            );
        } catch (Exception e) {
            return org.assimbly.gateway.web.rest.util.ResponseUtil.createFailureResponse(
                integrationid,
                mediaType,
                "getLog",
                e.getMessage()
            );
        }
    }
}
