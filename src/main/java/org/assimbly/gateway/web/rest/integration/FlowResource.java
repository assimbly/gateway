package org.assimbly.gateway.web.rest.integration;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.assimbly.gateway.config.EncryptionProperties;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.service.FlowAlertLogService;
import org.assimbly.gateway.service.FlowService;
import org.assimbly.gateway.service.dto.FlowAlertsPageDTO;
import org.assimbly.gateway.service.dto.FlowDTO;
import org.assimbly.gateway.service.testrun.FlowTestRunException;
import org.assimbly.gateway.service.testrun.FlowTestRunService;
import org.assimbly.gateway.service.testrun.TestRunRequest;
import org.assimbly.gateway.service.testrun.TestRunResult;
import org.assimbly.gateway.web.rest.errors.BadRequestAlertException;
import org.assimbly.gateway.web.rest.util.HeaderUtil;
import org.assimbly.gateway.web.rest.util.PaginationUtil;
import org.assimbly.integrationrest.IntegrationRuntime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.SortDefault;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.*;
import tech.jhipster.web.util.ResponseUtil;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * REST controller for managing flow.
 */
@Tag(name = "Flows", description = "Manage flows")
@Component
@RestController
@RequestMapping("/api")
public class FlowResource {

    private final Logger log = LoggerFactory.getLogger(FlowResource.class);

    private static final String ENTITY_NAME = "flow";

    private final FlowService flowService;

    @Autowired
    private org.assimbly.gateway.config.exporting.Export confExport;

    @Autowired
    FlowRepository flowRepository;

    @Autowired
    EncryptionProperties encryptionProperties;

    @Autowired
    private FlowAlertLogService flowAlertLogService;

    @Autowired
    private FlowTestRunService flowTestRunService;

    @Autowired
    private IntegrationRuntime integrationRuntime;

    @Value("${server.port}")
    private int serverPort;

    public FlowResource(FlowService flowService) {
        this.flowService = flowService;
    }

    /**
     * POST  /flows : Create a new flow.
     *
     * @param flowDTO the flowDTO to create
     * @return the ResponseEntity with status 201 (Created) and with body the new flowDTO, or with status 400 (Bad Request) if the flow has already an ID
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(summary = "Create a flow")
    @PostMapping("/flows")
    public ResponseEntity<FlowDTO> createFlow(@RequestBody FlowDTO flowDTO) throws URISyntaxException {
        log.debug("REST request to save Flow : {}", flowDTO);
        if (flowDTO.getId() != null) {
            throw new BadRequestAlertException("A new flow cannot already have an ID", ENTITY_NAME, "idexists");
        }
        FlowDTO result = flowService.save(flowDTO);
        return ResponseEntity
            .created(new URI("/api/flows/" + result.getId()))
            .headers(HeaderUtil.createEntityCreationAlert(ENTITY_NAME, result.getId().toString()))
            .body(result);
    }

    /**
     * PUT  /flows : Updates an existing flow.
     *
     * @param flowDTO the flowDTO to update
     * @return the ResponseEntity with status 200 (OK) and with body the updated flowDTO,
     * or with status 400 (Bad Request) if the flowDTO is not valid,
     * or with status 500 (Internal Server Error) if the flowDTO couldn't be updated
     * @throws URISyntaxException if the Location URI syntax is incorrect
     */
    @Operation(summary = "Update a flow")
    @PutMapping("/flows")
    public ResponseEntity<FlowDTO> updateFlow(@RequestBody FlowDTO flowDTO) throws URISyntaxException {
        log.debug("REST request to update Flow : {}", flowDTO);
        if (flowDTO.getId() == null) {
            throw new BadRequestAlertException("Invalid id", ENTITY_NAME, "idnull");
        }
        FlowDTO result = flowService.save(flowDTO);
        return ResponseEntity.ok().headers(HeaderUtil.createEntityUpdateAlert(ENTITY_NAME, flowDTO.getId().toString())).body(result);
    }

    /**
     * GET  /flows : get all the flows.
     *
     * @param pageable the pagination information
     * @return the ResponseEntity with status 200 (OK) and the list of flows in body
     */
    @Operation(summary = "List flows")
    @GetMapping("/flows")
    public ResponseEntity<List<FlowDTO>> getAllFlows(Pageable pageable) {
        log.debug("REST request to get a page of Flows");
        Page<FlowDTO> page = flowService.findAll(pageable);
        HttpHeaders headers = PaginationUtil.generatePaginationHttpHeaders(page, "/api/flows");
        return ResponseEntity.ok().headers(headers).body(page.getContent());
    }

    /**
     * GET  /flows/byintegrationid/:integrationid : get all the flows for a specific integration (by integrationId).
     *
     * @param integrationid
     * @return the ResponseEntity with status 200 (OK) and the list of flows in body
     */
    @Operation(summary = "List the flows of an integration")
    @GetMapping("/flows/byintegrationid/{integrationid}")
    public ResponseEntity<List<FlowDTO>> getAllflowsByGatewayId(
        @SortDefault(sort = "name", direction = Sort.Direction.ASC) Pageable pageable,
        @PathVariable(value = "integrationid") Long integrationid
    ) {
        log.debug("REST request to get a page of flows by integrationid");
        Page<FlowDTO> page = flowService.findAllByIntegrationId(pageable, integrationid);
        HttpHeaders headers = PaginationUtil.generatePaginationHttpHeaders(page, "/api/flows");
        return ResponseEntity.ok().headers(headers).body(page.getContent());
    }


    /**
     * GET  /flows/byname?name= : get the flow with this name, for example to check whether an import would replace it.
     *
     * @param name the name of the flow
     * @param ignoreCase whether a flow with this name in another case is found when none has it exactly
     * @return the ResponseEntity with status 200 (OK) and with body the flowDTO, or with status 404 (Not Found)
     */
    @Operation(summary = "Get a flow by its name")
    @GetMapping("/flows/byname")
    public ResponseEntity<FlowDTO> getFlowByName(
        @RequestParam(value = "name") String name,
        @RequestParam(value = "ignoreCase", defaultValue = "false") boolean ignoreCase
    ) {
        log.debug("REST request to get Flow by name : {}", name);
        return ResponseUtil.wrapOrNotFound(flowService.findByName(name, ignoreCase));
    }

    /**
     * GET  /flows/:id : get the "id" flow.
     *
     * @param id the id of the flowDTO to retrieve
     * @return the ResponseEntity with status 200 (OK) and with body the flowDTO, or with status 404 (Not Found)
     */
    @Operation(summary = "Get a flow")
    @GetMapping("/flows/{id}")
    public ResponseEntity<FlowDTO> getFlow(@PathVariable(value = "id") Long id) {
        log.debug("REST request to get Flow : {}", id);
        Optional<FlowDTO> flowDTO = flowService.findOne(id);

        return ResponseUtil.wrapOrNotFound(flowDTO);
    }

    /**
     * GET /flows/:id/alerts : alert log lines for a flow, newest first.
     *
     * @param id the flow id
     * @param offset number of newest alerts to skip
     * @param limit page size, capped at 10. Zero returns only the total.
     * @return the page of alert messages and the total number of alerts
     */
    @Operation(summary = "List the alerts of a flow")
    @GetMapping("/flows/{id}/alerts")
    public ResponseEntity<FlowAlertsPageDTO> getFlowAlerts(
        @PathVariable(value = "id") Long id,
        @RequestParam(value = "offset", defaultValue = "0") int offset,
        @RequestParam(value = "limit", defaultValue = "10") int limit
    ) {
        log.trace("REST request to get alerts for Flow : {}", id);
        return ResponseEntity.ok(flowAlertLogService.page(id, offset, limit));
    }

    /**
     * POST /flows/:id/alerts : add alerts to a flow, such as why it didn't start. The Gateway puts the time before each.
     *
     * @param id the flow id
     * @param messages the alerts, one line each
     * @return the ResponseEntity with status 204 (No Content)
     */
    @Operation(summary = "Add alerts to a flow")
    @PostMapping("/flows/{id}/alerts")
    public ResponseEntity<Void> addFlowAlerts(@PathVariable(value = "id") Long id, @RequestBody List<String> messages) {
        log.debug("REST request to add {} alerts to Flow : {}", messages.size(), id);
        flowAlertLogService.add(id, messages);
        return ResponseEntity.noContent().build();
    }

    /**
     * DELETE /flows/:id/alerts : clear a flow's alerts for everyone. The alert logs are moved aside, not deleted.
     *
     * @param id the flow id
     * @return the ResponseEntity with status 204 (No Content)
     */
    @Operation(summary = "Clear the alerts of a flow")
    @DeleteMapping("/flows/{id}/alerts")
    public ResponseEntity<Void> clearFlowAlerts(@PathVariable(value = "id") Long id) {
        log.debug("REST request to clear alerts for Flow : {}", id);
        flowAlertLogService.clear(id);
        return ResponseEntity.noContent().build();
    }

    /**
     * POST /flows/:id/configure : load the saved flow into the runtime, to start it next.
     *
     * @param id the flow id
     * @return the ResponseEntity with status 200 (OK), with status 404 (Not Found) when there is no such flow,
     * or with status 400 (Bad Request) and what is wrong when the flow can't be loaded
     */
    @Operation(summary = "Load a saved flow into the runtime")
    @PostMapping(path = "/flows/{id}/configure", produces = MediaType.TEXT_PLAIN_VALUE)
    public ResponseEntity<String> configureFlow(@PathVariable(value = "id") Long id) {
        log.debug("REST request to load Flow into the runtime : {}", id);
        if (!flowRepository.existsById(id)) {
            return ResponseEntity.notFound().build();
        }
        try {
            String configuration = confExport.convertDBToFlowConfiguration(id, MediaType.APPLICATION_XML_VALUE, true);
            if (configuration.startsWith("Error") || configuration.startsWith("Warning")) {
                return ResponseEntity.badRequest().body(configuration);
            }
            integrationRuntime.getIntegration().setFlowConfiguration(id.toString(), MediaType.APPLICATION_XML_VALUE, configuration);
            return ResponseEntity.ok("Flow configuration set");
        } catch (Exception e) {
            log.error("Loading flow {} into the runtime failed", id, e);
            return ResponseEntity.badRequest().body(Objects.requireNonNullElse(e.getMessage(), "The Flow can't be loaded."));
        }
    }

    /**
     * POST /flows/:id/test-runs : send a message into a step of the running flow and report what each step did with it.
     *
     * @param id the flow id
     * @param request the step to start at, and the body and headers to send it
     * @return the ResponseEntity with status 200 (OK) and the steps the message passed, or with status 409 (Conflict)
     * and a message when the test can't run, for example because the flow isn't started
     */
    @Operation(summary = "Test a running flow from one of its steps")
    @PostMapping("/flows/{id}/test-runs")
    public ResponseEntity<TestRunResult> testRunFlow(@PathVariable(value = "id") Long id, @RequestBody TestRunRequest request) {
        log.debug("REST request to test Flow {} from step {}", id, request.entryStepId());
        return ResponseEntity.ok(flowTestRunService.run(id.toString(), request.entryStepId(), request));
    }

    @ExceptionHandler(FlowTestRunException.class)
    public ResponseEntity<Map<String, String>> testRunRefused(FlowTestRunException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message", e.getMessage()));
    }

    /**
     * DELETE  /flows/:id : delete the "id" flow.
     *
     * @param id the id of the flowDTO to delete
     * @return the ResponseEntity with status 200 (OK)
     */
    @Operation(summary = "Delete a flow")
    @DeleteMapping("/flows/{id}")
    public ResponseEntity<Void> deleteFlow(@PathVariable(value = "id") Long id) {
        log.debug("REST request to delete Flow : {}", id);
        flowService.delete(id);
        return ResponseEntity.ok().headers(HeaderUtil.createEntityDeletionAlert(ENTITY_NAME, id.toString())).build();
    }

}
