package org.assimbly.gateway.config.importing;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.IntegrationChannels;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The Channels of imported Flows. A Channel names its receiving Flow by id in a Step of the sender or in its Camel
 * route (docs/adr/0006-a-channel-is-held-by-its-flows.md), and a Flow the import creates gets another id than it has in
 * the file.
 */
@Service
@Transactional
public class ImportXMLChannels {

    private static final List<String> TARGET_OPTIONS = IntegrationChannels.TARGET_OPTIONS.stream()
        .map(name -> name + "=")
        .toList();

    /** The uri of an Endpoint that names a Flow, up to its id: sync:12, async:12?size=10, activemq:12, activemq:queue:12. */
    private static final Pattern ROUTE_TARGET = Pattern.compile(
        "(\\buri\\s*=\\s*[\"']\\s*(?:(?:sync|async):(?://)?|activemq:(?://)?(?:queue:)?))(\\d+)(?=\\s*[\"'?])",
        Pattern.CASE_INSENSITIVE
    );

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private RouteRepository routeRepository;

    /**
     * Makes the Channels between these Flows name them by the ids they have now. A Flow that isn't among them, such as
     * one of another Integration, keeps the id the file names it by.
     *
     * @param flows the Flows imported from one file by their id in the file
     */
    public void setTargets(Map<String, Flow> flows) {
        Map<String, String> newIds = new HashMap<>();
        flows.forEach((idInFile, flow) -> newIds.put(idInFile, flow.getId().toString()));

        for (Flow flow : flows.values()) {
            for (Step step : flow.getSteps()) {
                if (step.getStepType() == StepType.ROUTE) {
                    setRouteTargets(flow, step, newIds);
                } else if (step.getOptions() != null) {
                    step.setOptions(withNewIds(step.getOptions(), newIds));
                    stepRepository.save(step);
                }
            }
        }
    }

    private static String withNewIds(String options, Map<String, String> newIds) {
        return Stream.of(options.split("&", -1))
            .map(option ->
                TARGET_OPTIONS.stream()
                    .filter(option::startsWith)
                    .findFirst()
                    .map(target -> target + newIdOf(option.substring(target.length()), newIds))
                    .orElse(option)
            )
            .collect(Collectors.joining("&"));
    }

    private void setRouteTargets(Flow flow, Step step, Map<String, String> newIds) {
        // The import makes a Route per Step, so one that another Flow uses too isn't from this file
        if (step.getRouteId() == null || stepRepository.existsByRouteIdAndFlowIdNot(step.getRouteId(), flow.getId())) {
            return;
        }
        routeRepository
            .findById(step.getRouteId().longValue())
            .filter(route -> route.getContent() != null)
            .ifPresent(route -> {
                route.setContent(
                    ROUTE_TARGET.matcher(route.getContent()).replaceAll(uri ->
                        Matcher.quoteReplacement(uri.group(1) + newIdOf(uri.group(2), newIds))
                    )
                );
                routeRepository.save(route);
            });
    }

    private static String newIdOf(String idInFile, Map<String, String> newIds) {
        return newIds.getOrDefault(idInFile, idInFile);
    }
}
