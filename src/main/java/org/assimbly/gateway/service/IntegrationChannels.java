package org.assimbly.gateway.service;

import java.io.StringReader;
import java.util.ArrayDeque;
import java.util.ArrayList;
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
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.service.dto.StepDTO;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * The Channels between Flows, read from their Steps (docs/adr/0006-a-channel-is-held-by-its-flows.md), and the
 * connectivity / start order of Flows in an Integration. Mirrors handOverOf, listensOn and startOrder in
 * src/main/webapp/app/entities/integration/integration-graph.ts for Visual Flows.
 */
public final class IntegrationChannels {

    private static final String TARGET_FLOW_ID = "targetFlowId";

    private static final String TARGET_QUEUE_ID = "targetQueueId";

    /** The options by which a Step names the Flow it hands over to: a Call Flow's and a queue's. */
    public static final List<String> TARGET_OPTIONS = List.of(TARGET_FLOW_ID, TARGET_QUEUE_ID);

    private static final String TOPIC_PREFIX = "topic:";

    private static final String QUEUE_PREFIX = "queue:";

    private static final Set<String> ROUTE_SENDING = Set.of("to", "toD", "wireTap");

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

    private record Edge(Long from, Long to) {}

    /**
     * The ids of these Flows in the order to start them: every receiver before its senders, and otherwise as they are
     * given. Stop and Pause go the other way. Channels to or from Flows outside {@code flows} don't count; channels that
     * close a cycle are dropped so the remaining graph is acyclic. Mirrors {@code startOrder} in integration-graph.ts.
     */
    public static List<Long> startOrder(List<ChannelFlow> flows) {
        List<Long> ids = flows.stream().map(ChannelFlow::id).toList();
        List<Edge> edges = new ArrayList<>();
        for (ChannelFlow sender : flows) {
            for (Long receiver : receiversOf(sender, flows)) {
                edges.add(new Edge(sender.id(), receiver));
            }
        }
        // Drop back-edges that close a cycle, walking from entry nodes first (same as forwardChannels in integration-graph.ts)
        Set<Edge> closing = new HashSet<>();
        Set<Long> onTheWay = new HashSet<>();
        Set<Long> visited = new HashSet<>();
        List<Long> starts = ids
            .stream()
            .filter(id -> edges.stream().noneMatch(e -> e.to().equals(id) && !e.from().equals(id)))
            .toList();
        List<Long> roots = new ArrayList<>(starts.size() + ids.size());
        roots.addAll(starts);
        roots.addAll(ids);
        for (Long root : roots) {
            if (!visited.contains(root)) {
                findClosingEdges(root, edges, visited, onTheWay, closing);
            }
        }
        List<Edge> forward = edges
            .stream()
            .filter(e -> !closing.contains(e))
            .toList();

        Set<Long> ordered = new LinkedHashSet<>();
        for (Long id : ids) {
            addReceiversFirst(id, ids, forward, ordered);
        }
        return List.copyOf(ordered);
    }

    private static void findClosingEdges(Long id, List<Edge> edges, Set<Long> visited, Set<Long> onTheWay, Set<Edge> closing) {
        visited.add(id);
        onTheWay.add(id);
        for (Edge edge : edges) {
            if (!edge.from().equals(id)) {
                continue;
            }
            if (onTheWay.contains(edge.to())) {
                closing.add(edge);
            } else if (!visited.contains(edge.to())) {
                findClosingEdges(edge.to(), edges, visited, onTheWay, closing);
            }
        }
        onTheWay.remove(id);
    }

    private static void addReceiversFirst(Long id, List<Long> ids, List<Edge> forward, Set<Long> ordered) {
        if (ordered.contains(id)) {
            return;
        }
        for (Long to : ids) {
            if (forward.stream().anyMatch(e -> e.from().equals(id) && e.to().equals(to))) {
                addReceiversFirst(to, ids, forward, ordered);
            }
        }
        ordered.add(id);
    }

    /**
     * Converts a Camel route XML document into {@link ChannelStep} entries representing its {@code <from>} and
     * sending ({@code <to>}, {@code <toD>}, {@code <wireTap>}) channel endpoints inside {@code <route>} elements.
     * Mirrors {@code readRouteFlow} in integration-route.ts.
     */
    public static List<ChannelStep> routeSteps(String xml) {
        if (xml == null || xml.isBlank()) {
            return List.of();
        }
        Document doc;
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setNamespaceAware(true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            doc = factory.newDocumentBuilder().parse(new InputSource(new StringReader(xml)));
        } catch (Exception _) {
            return List.of();
        }
        List<ChannelStep> result = new ArrayList<>();
        NodeList nodes = doc.getElementsByTagName("*");
        for (int i = 0; i < nodes.getLength(); i++) {
            if (!(nodes.item(i) instanceof Element element)) {
                continue;
            }
            String local = element.getLocalName() != null ? element.getLocalName() : element.getTagName();
            boolean isFrom = "from".equals(local);
            boolean isSend = ROUTE_SENDING.contains(local);
            if ((!isFrom && !isSend) || !insideRoute(element)) {
                continue;
            }
            String uri = element.getAttribute("uri");
            if (isEmpty(uri) || ("toD".equals(local) && uri.contains("${"))) {
                continue;
            }
            routeStepOf(isFrom ? StepType.SOURCE : StepType.SINK, uri).ifPresent(result::add);
        }
        return result;
    }

    private static boolean insideRoute(Element element) {
        for (Node parent = element.getParentNode(); parent instanceof Element el; parent = el.getParentNode()) {
            String local = el.getLocalName() != null ? el.getLocalName() : el.getTagName();
            if ("route".equals(local)) {
                return true;
            }
        }
        return false;
    }

    private static Optional<ChannelStep> routeStepOf(StepType stepType, String rawUri) {
        String trimmed = rawUri.strip();
        int colon = trimmed.indexOf(':');
        if (colon <= 0) {
            return Optional.empty();
        }
        String scheme = trimmed.substring(0, colon).toLowerCase(Locale.ROOT);
        String rest = trimmed.substring(colon + 1);
        if (rest.startsWith("//")) {
            rest = rest.substring(2);
        }
        int query = rest.indexOf('?');
        String path = (query < 0 ? rest : rest.substring(0, query)).strip();
        if (path.isEmpty()) {
            return Optional.empty();
        }
        if ("sync".equals(scheme)) {
            return Optional.of(new ChannelStep(stepType, "flowlink", path, TARGET_FLOW_ID + "=" + path));
        }
        if ("async".equals(scheme)) {
            return Optional.of(new ChannelStep(stepType, "flowlink-async", path, TARGET_FLOW_ID + "=" + path));
        }
        if (!"activemq".equals(scheme)) {
            return Optional.empty();
        }
        if (path.startsWith(TOPIC_PREFIX)) {
            String topic = path.substring(TOPIC_PREFIX.length()).strip();
            return topic.isEmpty() ? Optional.empty() : Optional.of(new ChannelStep(stepType, "activemq", TOPIC_PREFIX + topic, null));
        }
        String queue = path.startsWith(QUEUE_PREFIX) ? path.substring(QUEUE_PREFIX.length()).strip() : path;
        if (queue.isEmpty() || queue.contains(":")) {
            return Optional.empty();
        }
        return Optional.of(new ChannelStep(stepType, "queue", queue, TARGET_QUEUE_ID + "=" + queue));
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
