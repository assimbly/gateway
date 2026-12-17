package org.assimbly.gateway.service;

import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.service.dto.StepDTO;

/**
 * The Channels between Flows, read from their Steps (docs/adr/0006-a-channel-is-held-by-its-flows.md), and whether the
 * Flows of an Integration are one whole (docs/adr/0007-an-integration-is-one-whole.md). Mirrors handOverOf, listensOn,
 * looseFlows and unfedFlows in src/main/webapp/app/entities/integration/integration-graph.ts for Visual Flows: keep the
 * two in step. A Camel route Flow holds its Channels in its Routes, which are not read here, so it joins nothing.
 */
public final class IntegrationChannels {

    private static final String TARGET_FLOW_ID = "targetFlowId";

    private static final String TARGET_QUEUE_ID = "targetQueueId";

    /** The options by which a Step names the Flow it hands over to: a Call Flow's and a queue's. */
    public static final List<String> TARGET_OPTIONS = List.of(TARGET_FLOW_ID, TARGET_QUEUE_ID);

    private static final String TOPIC_PREFIX = "topic:";

    private IntegrationChannels() {}

    /** What a Channel is read from in a Step, whether the Step is stored or comes with a save. */
    public record ChannelStep(StepType stepType, String componentType, String uri, String options) {
        public static ChannelStep of(Step step) {
            return new ChannelStep(step.getStepType(), step.getComponentType(), step.getUri(), step.getOptions());
        }

        public static ChannelStep of(StepDTO step) {
            return new ChannelStep(step.getStepType(), step.getComponentType(), step.getUri(), step.getOptions());
        }
    }

    /**
     * A Flow of an Integration with its Steps.
     *
     * @param route whether it is a Camel route Flow
     * @param apiId the API of a Handler Flow; null for any other Flow
     * @param role its role in the Integration: source, action or sink; null when it has none
     */
    public record ChannelFlow(Long id, String name, boolean route, Long apiId, String role, List<ChannelStep> steps) {
        public static ChannelFlow of(Flow flow, Long apiId, String role, List<ChannelStep> steps) {
            return new ChannelFlow(flow.getId(), flow.getName(), "route".equals(flow.getEditorType()), apiId, role, steps);
        }

        /** As the canvas names a Flow. */
        public String nameOrId() {
            return name == null || name.isEmpty() ? "Flow " + id : name;
        }
    }

    /** How a Step hands messages over: to the Flow whose id is {@code target}, or to each Flow listening on the Topic path {@code target}. */
    record HandOver(boolean topic, String target) {}

    /**
     * The Flows outside the largest group of these Flows that are joined: by a Channel in either direction, or as
     * Handler Flows of one API, which nothing can send to. A Channel to a Flow that is not among them joins nothing, and
     * Camel route Flows are left out. In ascending id.
     */
    public static List<ChannelFlow> looseFlows(List<ChannelFlow> flows) {
        // Ascending id stands in for the order the canvas draws its Flows in, which settles a tie
        List<ChannelFlow> members = flows
            .stream()
            .filter(flow -> !flow.route())
            .sorted(Comparator.comparing(ChannelFlow::id))
            .toList();
        Map<Long, Set<Long>> joined = joined(members);
        Set<Long> grouped = new HashSet<>();
        Set<Long> whole = Set.of();
        for (ChannelFlow flow : members) {
            if (grouped.contains(flow.id())) {
                continue;
            }
            Set<Long> group = groupOf(flow.id(), joined);
            grouped.addAll(group);
            // Only a larger group wins, so on a tie the group of the earliest Flow is the whole
            if (group.size() > whole.size()) {
                whole = group;
            }
        }
        Set<Long> theWhole = whole;
        return members
            .stream()
            .filter(flow -> !theWhole.contains(flow.id()))
            .toList();
    }

    /**
     * The Action and Sink Flows among these Flows that no other of them sends to, so no message ever reaches them. A
     * Channel from a Flow that is not among them, or from a Camel route Flow, feeds nothing, and Camel route Flows are
     * left out. A Handler Flow is a Source, so it is never one of them. In ascending id. Mirrors unfedFlows in
     * integration-graph.ts.
     */
    public static List<ChannelFlow> unfedFlows(List<ChannelFlow> flows) {
        List<ChannelFlow> members = flows
            .stream()
            .filter(flow -> !flow.route())
            .sorted(Comparator.comparing(ChannelFlow::id))
            .toList();
        Set<Long> fed = new HashSet<>();
        for (ChannelFlow sender : members) {
            receiversOf(sender, members)
                .stream()
                .filter(receiver -> !receiver.equals(sender.id()))
                .forEach(fed::add);
        }
        return members
            .stream()
            .filter(flow -> ("action".equals(flow.role()) || "sink".equals(flow.role())) && !fed.contains(flow.id()))
            .toList();
    }

    private static Map<Long, Set<Long>> joined(List<ChannelFlow> members) {
        Map<Long, Set<Long>> joined = new HashMap<>();
        members.forEach(flow -> joined.put(flow.id(), new HashSet<>()));
        for (ChannelFlow flow : members) {
            for (Long receiver : receiversOf(flow, members)) {
                joined.get(flow.id()).add(receiver);
                joined.get(receiver).add(flow.id());
            }
            members
                .stream()
                .filter(other -> flow.apiId() != null && flow.apiId().equals(other.apiId()))
                .forEach(other -> joined.get(flow.id()).add(other.id()));
        }
        return joined;
    }

    private static Set<Long> groupOf(Long first, Map<Long, Set<Long>> joined) {
        Set<Long> group = new LinkedHashSet<>(List.of(first));
        Deque<Long> next = new ArrayDeque<>(group);
        while (!next.isEmpty()) {
            for (Long other : joined.get(next.pop())) {
                if (group.add(other)) {
                    next.add(other);
                }
            }
        }
        return group;
    }

    /** The ids of the Flows among {@code flows} that the sender hands over to. */
    static Set<Long> receiversOf(ChannelFlow sender, List<ChannelFlow> flows) {
        Set<Long> receivers = new HashSet<>();
        for (ChannelStep step : sender.steps()) {
            handOverOf(step).ifPresent(handOver ->
                flows
                    .stream()
                    .filter(flow ->
                        handOver.topic()
                            ? !flow.id().equals(sender.id()) && listensOn(flow, handOver.target())
                            : flow.id().toString().equals(handOver.target())
                    )
                    .forEach(flow -> receivers.add(flow.id()))
            );
        }
        return receivers;
    }

    /** Only an Action or Sink sends; a Router or the error handler doesn't. */
    static Optional<HandOver> handOverOf(ChannelStep step) {
        if (step.stepType() != StepType.ACTION && step.stepType() != StepType.SINK) {
            return Optional.empty();
        }
        String component = componentOf(step);
        String path = pathOf(step);
        if (component.equals("activemq") && path.startsWith(TOPIC_PREFIX)) {
            return Optional.of(new HandOver(true, path));
        }
        boolean queue = component.equals("queue") || component.equals("queue-async");
        if (!queue && !isCallFlow(component, step.options())) {
            return Optional.empty();
        }
        String target = optionOf(step.options(), queue ? TARGET_QUEUE_ID : TARGET_FLOW_ID);
        return isEmpty(target) ? Optional.empty() : Optional.of(new HandOver(false, target));
    }

    // A Call Flow is Sync or Async by its transport option; without one, flowlink-async is Async and flowlink Sync
    private static boolean isCallFlow(String component, String options) {
        if (!component.equals("flowlink") && !component.equals("flowlink-async")) {
            return false;
        }
        String transport = optionOf(options, "transport");
        if (isEmpty(transport)) {
            transport = component.equals("flowlink-async") ? "async" : "sync";
        }
        return transport.equals("sync") || transport.equals("async");
    }

    private static boolean listensOn(ChannelFlow flow, String topicPath) {
        return flow
            .steps()
            .stream()
            .filter(step -> step.stepType() == StepType.SOURCE || step.stepType() == StepType.FROM)
            .findFirst()
            .filter(source -> componentOf(source).equals("activemq") && pathOf(source).equals(topicPath))
            .isPresent();
    }

    // As the Call Flow editor reads it; an imported Step may keep the component in its uri
    private static String componentOf(ChannelStep step) {
        String endpoint = isEmpty(step.componentType()) ? orEmpty(step.uri()) : step.componentType();
        String lowerCase = endpoint.toLowerCase(Locale.ROOT);
        int colon = lowerCase.indexOf(':');
        return colon < 0 ? lowerCase : lowerCase.substring(0, colon);
    }

    private static String pathOf(ChannelStep step) {
        String uri = orEmpty(step.uri()).strip();
        return isEmpty(step.componentType()) ? uri.substring(uri.indexOf(':') + 1) : uri;
    }

    /** The value of the first {@code key=value} in options of the form {@code a=1&b=2}, without the spaces around it. */
    static String optionOf(String options, String key) {
        return Stream.of(orEmpty(options).split("&", -1))
            .filter(option -> option.startsWith(key + "="))
            .findFirst()
            .map(option -> option.substring(key.length() + 1).strip())
            .orElse(null);
    }

    private static boolean isEmpty(String text) {
        return text == null || text.isEmpty();
    }

    private static String orEmpty(String text) {
        return text == null ? "" : text;
    }
}
