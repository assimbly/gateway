package org.assimbly.gateway.config.importing;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathConstants;
import javax.xml.xpath.XPathExpressionException;
import javax.xml.xpath.XPathFactory;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.config.exporting.ExportXML;
import org.assimbly.gateway.domain.*;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.*;
import org.assimbly.gateway.service.ExternalSystemService;
import org.assimbly.gateway.service.api.ResponseSettings;
import org.assimbly.gateway.service.dto.ScriptDTO;
import org.assimbly.gateway.service.script.ScriptService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

@Service
@Transactional
public class ImportXMLFlows {

    private final Logger log = LoggerFactory.getLogger(ImportXMLFlows.class);

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private ConnectionRepository connectionRepository;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private ExternalSystemService externalSystemService;

    @Autowired
    private ImportXMLChannels importXMLChannels;

    @Autowired(required = false)
    private DataMappingRepository dataMappingRepository;

    @Autowired
    private ScriptService scriptService;

    private Set<Step> steps;

    /**
     * Imports every Flow of the Integration in the file, each with its position on the Integration's canvas and its
     * Channels to the others.
     *
     * @return the saved Flows by their id in the file, which is not their id in the database
     */
    public Map<String, Flow> setFlowsFromXML(Document doc, Long integrationId) throws Exception {
        log.info("Importing flows");

        List<String> flowIds = ImportXMLUtil.getList(doc, "/dil/integrations/integration/flows/flow/id/text()");

        Map<String, Flow> flows = new HashMap<>();
        for (String flowId : flowIds) {
            Flow flow = flowFromXML(doc, integrationId, flowId);
            if (flow != null) {
                setPositionFromXML(doc, flowId, flow);
                flows.put(flowId, flow);
            }
        }
        importXMLChannels.setTargets(flows);

        log.info("Importing flows finished");
        return flows;
    }

    /**
     * The position is on the canvas of the Integration the file comes from, so only a whole Integration's import
     * restores it, and a Flow without one in the file keeps the position it has.
     */
    private void setPositionFromXML(Document doc, String flowId, Flow flow) throws XPathExpressionException {
        XPath xPath = XPathFactory.newInstance().newXPath();
        String coordinatesXPath = "//flows/flow[id='" + flowId + "']/coordinates/";
        Double x = ImportXMLUtil.parseCoordinate(xPath.evaluate(coordinatesXPath + "x", doc));
        Double y = ImportXMLUtil.parseCoordinate(xPath.evaluate(coordinatesXPath + "y", doc));
        if (x != null && y != null) {
            flow.setCoordinateX(x);
            flow.setCoordinateY(y);
            flowRepository.save(flow);
        }
    }

    /** The Flow's own Variables by key, from {@code <variables><variable><key/><value/></variable></variables>}. */
    private Map<String, String> getVariablesFromXML(Document doc, String flowId, XPath xPath) throws XPathExpressionException {
        NodeList variables = (NodeList) xPath.evaluate("//flows/flow[id='" + flowId + "']/variables/variable", doc, XPathConstants.NODESET);
        Map<String, String> result = new HashMap<>();
        for (int i = 0; i < variables.getLength(); i++) {
            String key = xPath.evaluate("key", variables.item(i)).trim();
            if (!key.isEmpty()) {
                result.put(key, xPath.evaluate("value", variables.item(i)));
            }
        }
        return result;
    }

    /**
     * Sets the Flow's role ({@code <type>}: source, action or sink) and editor type ({@code <options><editorType>}).
     * Older exports have no editor type and hold it in {@code <type>} instead (flow, esb, connector, script or route):
     * script and route stay as they are, anything else is a Mapper or Visual Flow, depending on its Steps, and such a
     * Flow has no role yet.
     */
    private static void setTypes(Flow flow, String type, String editorType, Set<Step> steps) {
        String typeValue = StringUtils.lowerCase(StringUtils.trimToEmpty(type));
        String role = Flow.ROLES.contains(typeValue) ? typeValue : null;
        flow.setType(role);
        if (StringUtils.isNotBlank(editorType)) {
            flow.setEditorType(editorType.trim());
        } else if ("script".equals(typeValue) || "route".equals(typeValue)) {
            flow.setEditorType(typeValue);
        } else {
            flow.setEditorType(isMapperFlow(steps) ? "mapper" : "visual");
        }
    }

    /**
     * Whether the Steps are one Source, one Mapper Step and one Sink, the same rule as in the database migration.
     * The Flow editor saves an error handler Step with every Flow, so that one doesn't count.
     */
    private static boolean isMapperFlow(Set<Step> steps) {
        List<Step> counted = steps
            .stream()
            .filter(step -> step.getStepType() != StepType.ERROR)
            .toList();
        return (
            counted.size() == 3 &&
            counted.stream().anyMatch(step -> step.getStepType() == StepType.SOURCE) &&
            counted.stream().anyMatch(step -> step.getStepType() == StepType.SINK) &&
            counted.stream().anyMatch(step -> step.getStepType() == StepType.ACTION && "mapper".equals(step.getComponentType()))
        );
    }

    /** Imports the Flow with this DIL id; returns the saved Flow, or null when the Flow or the Integration isn't found. */
    public Flow setFlowFromXML(Document doc, Long integrationId, String flowId) throws Exception {
        Flow flow = flowFromXML(doc, integrationId, flowId);
        if (flow != null) {
            // A Camel route receives under its own Flow's id
            importXMLChannels.setTargets(Map.of(flowId, flow));
        }
        return flow;
    }

    private Flow flowFromXML(Document doc, Long integrationId, String flowId) throws Exception {
        log.info("Importing flow: {}", flowId);

        XPath xPath = XPathFactory.newInstance().newXPath();
        String flowName = xPath.evaluate("//flows/flow[id='" + flowId + "']/name", doc);
        String flowType = xPath.evaluate("//flows/flow[id='" + flowId + "']/type", doc);
        String flowVersion = xPath.evaluate("//flows/flow[id='" + flowId + "']/version", doc);
        String flowNotes = xPath.evaluate("//flows/flow[id='" + flowId + "']/notes", doc);

        //options
        String flowAutostart = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/autostart", doc);
        String flowParallelProcessing = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/parallelProcessing", doc);
        String flowMaximumRedeliveries = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/maximumRedeliveries", doc);
        String flowRedeliveryDelay = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/redeliveryDelay", doc);
        String flowLogLevel = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/logLevel", doc);
        String flowEditorType = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/editorType", doc);
        String flowLastModified = xPath.evaluate("//flows/flow[id='" + flowId + "']/options/lastModified", doc);

        if (!flowId.isEmpty() && !flowName.isEmpty()) {
            Optional<Flow> flowOptional = flowRepository.findByName(flowName);
            Optional<Integration> integrationOptional = integrationRepository.findById(integrationId);

            Flow flow = flowOptional.orElseGet(Flow::new);

            if (integrationOptional.isEmpty()) {
                log.warn("Integration not found: {}", integrationId);
                return null;
            } else {
                Integration integration = integrationOptional.get();
                leaveOtherCanvas(flow, integration);
                flow.setIntegration(integration);
            }

            // After the Integration is known: a code Step's new Script goes into it
            steps = getStepsFromXML(flowId, doc, flow);

            flow.setName(ImportXMLUtil.setStringValue(flowName, flowId));

            setTypes(flow, flowType, flowEditorType, steps);

            flow.setNotes(ImportXMLUtil.setStringValue(flowNotes, ""));

            flow.getVariables().clear();
            flow.getVariables().putAll(getVariablesFromXML(doc, flowId, xPath));

            flow.setAutoStart(ImportXMLUtil.setBooleanValue(flowAutostart));

            flow.setParallelProcessing(ImportXMLUtil.setBooleanValue(flowParallelProcessing));

            flow.setMaximumRedeliveries(ImportXMLUtil.setIntegerValue(flowMaximumRedeliveries, 0));

            flow.setRedeliveryDelay(ImportXMLUtil.setIntegerValue(flowRedeliveryDelay, 3000));

            flow.setVersion(ImportXMLUtil.setIntegerValue(flowVersion, 1));

            if (flowLogLevel != null && !flowLogLevel.isEmpty()) {
                flowLogLevel = flowLogLevel.toUpperCase();
                if (
                    flowLogLevel.equals("ERROR") ||
                    flowLogLevel.equals("WARN") ||
                    flowLogLevel.equals("INFO") ||
                    flowLogLevel.equals("DEBUG") ||
                    flowLogLevel.equals("TRACE")
                ) {
                    flow.setLogLevel(LogLevelType.valueOf(flowLogLevel));
                } else {
                    flow.setLogLevel(LogLevelType.OFF);
                }
            } else {
                flow.setLogLevel(LogLevelType.OFF);
            }

            if (flowLastModified != null) {
                try {
                    LocalDateTime lastModifiedDateTime = LocalDateTime.parse(flowLastModified);
                    ZoneId zone = ZoneId.of("Europe/Berlin");
                    ZoneOffset zoneOffSet = zone.getRules().getOffset(LocalDateTime.now());
                    Instant lastModified = lastModifiedDateTime.toInstant(zoneOffSet);
                    flow.lastModified(lastModified);
                    flow.created(Instant.now());
                } catch (Exception _) {
                    flow.lastModified(Instant.now());
                    flow.created(Instant.now());
                }
            } else {
                flow.lastModified(Instant.now());
                flow.created(Instant.now());
            }

            // New Steps take the place of the stored ones, so nothing the file doesn't have stays behind
            stepRepository.deleteAll(flow.getSteps());
            flow.setSteps(steps);

            flow = flowRepository.save(flow);

            // Steps are not cascaded on persist, and Links are named after Step ids
            flow.setSteps(new HashSet<>(stepRepository.saveAll(flow.getSteps())));

            flow = setLinks(doc, flowId, flow);

            forgetNamesTakenFromIds(doc, flowId, flow);

            flow = flowRepository.save(flow);

            log.info("Importing flow finished: " + flowId);

            return flow;
        } else {
            log.warn("Flow not found: {}", flowId);
            return null;
        }
    }

    // As when a Flow is saved into another Integration: its position and its lines to Systems belong to the old canvas
    private void leaveOtherCanvas(Flow flow, Integration integration) {
        Integration old = flow.getIntegration();
        if (old != null && !old.getId().equals(integration.getId())) {
            externalSystemService.deleteLines(flow.getId(), old.getId());
            flow.setCoordinateX(null);
            flow.setCoordinateY(null);
        }
    }

    private Set<Step> getStepsFromXML(String id, Document doc, Flow flow) throws Exception {
        steps = new HashSet<>();
        XPath xPath = XPathFactory.newInstance().newXPath();
        int numberOfSteps = Integer.parseInt(xPath.evaluate("count(//flows/flow[id='" + id + "']/steps/step)", doc));

        for (int i = 1; i <= numberOfSteps; i++) {
            steps.add(getStepFromXML(id, doc, flow, Integer.toString(i)));
        }

        return steps;
    }

    private Step getStepFromXML(String flowId, Document doc, Flow flow, String index) throws Exception {
        XPath xPath = XPathFactory.newInstance().newXPath();

        String stepXPath = "/dil/integrations/integration/flows/flow[id='" + flowId + "']/steps/step[" + index + "]/";

        String id = xPath.evaluate(stepXPath + "id", doc);
        String name = xPath.evaluate(stepXPath + "name", doc);
        String type = xPath.evaluate(stepXPath + "type", doc);
        String uri = xPath.evaluate(stepXPath + "uri", doc);
        StringBuilder options = new StringBuilder();
        String connectionId = xPath.evaluate(stepXPath + "blocks/block[type='connection']/id", doc);
        String messageId = xPath.evaluate(stepXPath + "blocks/block[type='message']/id", doc);
        String responseIdAsString = xPath.evaluate(stepXPath + "blocks/blockk[type='response']/id", doc);
        String routeIdAsString = xPath.evaluate(stepXPath + "blocks/block[type='route']/id", doc);
        String coordinateX = xPath.evaluate(stepXPath + "coordinates/x", doc);
        String coordinateY = xPath.evaluate(stepXPath + "coordinates/y", doc);

        // get type
        StepType stepType = StepType.valueOf(type.toUpperCase());

        // get componenType & uri
        // The name before the first ':' (or '://') is the component (scheme), the rest is the path.
        // Without a ':' (for example 'removeheaders' or 'setbody') the whole value is the component and the path is empty.
        // Export writes a script Step as <language>:<content> and nothing more, so the content is everything after the
        // first ':', its whitespace and leading '/' (a comment) included.
        boolean script = stepType == StepType.SCRIPT;
        String componentType;
        String path;
        uri = script ? uri.stripLeading() : uri.strip();
        int schemeEnd = uri.indexOf(':');
        if (schemeEnd >= 0) {
            componentType = uri.substring(0, schemeEnd);
            path = uri.substring(schemeEnd + 1);
            while (!script && path.startsWith("/")) {
                path = path.substring(1);
            }
        } else {
            componentType = uri;
            path = "";
        }
        // Components are listed in lower case, so this is the name that gets selected
        componentType = componentType.strip().toLowerCase(Locale.ROOT);
        if (!script && (componentType.equals("http") || componentType.equals("https"))) {
            if (path.regionMatches(true, 0, "https://", 0, 8)) {
                componentType = "https";
            } else if (path.regionMatches(true, 0, "http://", 0, 7)) {
                componentType = "http";
            }
            path = path.replaceFirst("^(?i)(https?:)?/+", "");
        }
        uri = path;

        // A Response exported for the runtime: its settings come back from its generated message.
        ResponseSettings response = script ? null : responseSettings(doc, uri);
        if (response != null) {
            componentType = "setmessage";
            uri = response.body();
        }

        // get options
        Map<String, String> optionsMap = ImportXMLUtil.getMap(doc, stepXPath + "options/*");

        if ("mapper".equalsIgnoreCase(componentType) && dataMappingRepository != null) {
            String resourceName = xPath.evaluate("/dil/core/resources/resource[id='" + uri + "']/name", doc);
            Optional<DataMapping> resolved = Optional.empty();
            if (resourceName != null && !resourceName.isBlank()) {
                resolved = dataMappingRepository.findByNameIgnoreCase(resourceName.trim());
            }
            if (resolved.isEmpty() && uri.startsWith("mapper-") && StringUtils.isNumeric(uri.substring("mapper-".length()))) {
                resolved = dataMappingRepository.findById(Long.parseLong(uri.substring("mapper-".length())));
            }
            if (resolved.isEmpty() && !uri.isBlank()) {
                resolved = dataMappingRepository.findByNameIgnoreCase(uri.trim());
            }
            if (resolved.isPresent()) {
                uri = resolved.get().getName();
                optionsMap = new LinkedHashMap<>();
                optionsMap.put("mapperId", resolved.get().getId().toString());
            } else if (resourceName != null && !resourceName.isBlank()) {
                uri = resourceName.trim();
            }
        }

        if (ExportXML.isContentStep(stepType, componentType) && uri.startsWith("ref:")) {
            uri = resourceContent(doc, uri.substring("ref:".length()), uri);
        }

        for (Map.Entry<String, String> entry : optionsMap.entrySet()) {
            String key = entry.getKey();
            String value = ExportXML.encodeOptionValue(entry.getValue());

            if (!options.isEmpty()) {
                options.append('&').append(key).append('=').append(value);
            } else {
                options = new StringBuilder(key).append('=').append(value);
            }
        }

        // A script in a Script language becomes a code Step, which uses the Script with that code
        if (script && ScriptService.LANGUAGES.contains(componentType)) {
            String flowName = xPath.evaluate("//flows/flow[id='" + flowId + "']/name", doc);
            ScriptDTO used = scriptService.findOrCreate(componentType, uri, name, flowName, flow.getIntegration().getId());
            stepType = StepType.ACTION;
            componentType = "simple".equals(componentType) ? "setbody" : componentType;
            uri = used.name();
            options = new StringBuilder("scriptId=").append(used.id());
        }

        // get connection if configured
        Connection connection;
        try {
            Long connectionIdLong = Long.parseLong(connectionId, 10);

            String connectionName = xPath.evaluate("/dil/core/connections/connection[id=" + connectionIdLong + "]/name", doc);

            Optional<Connection> connectionOptional = connectionRepository.findByName(connectionName);

            if (connectionOptional.isPresent()) {
                connection = connectionOptional.get();
            } else {
                connection = null;
            }
        } catch (NumberFormatException _) {
            connection = null;
        }

        // get message if configured
        Message message;
        try {
            Long messageIdLong = Long.parseLong(messageId, 10);
            String messageName = xPath.evaluate("/dil/core/messages/message[id=" + messageIdLong + "]/name", doc);

            Optional<Message> messageOptional = messageRepository.findByName(messageName);

            if (messageOptional.isPresent()) {
                message = messageOptional.get();
            } else {
                message = null;
            }
        } catch (NumberFormatException _) {
            message = null;
        }

        // The export moves a setmessage Step's body, which the Step keeps as its uri, into its message
        if (response == null && "setmessage".equals(componentType) && StringUtils.isNumeric(messageId)) {
            Node body = (Node) xPath.evaluate("/dil/core/messages/message[id=" + messageId + "]/body/content", doc, XPathConstants.NODE);
            if (body != null) {
                uri = body.getTextContent();
            }
        }

        // get route if configured
        Integer routeId = null;
        if (StringUtils.isNumeric(routeIdAsString)) {
            routeId = Integer.parseInt(routeIdAsString);
        }

        //get responseId if configured
        Integer responseId = null;
        if (StringUtils.isNumeric(responseIdAsString)) {
            responseId = Integer.parseInt(responseIdAsString);
        }

        Step step = new Step();

        step.setStepType(stepType);

        step.setComponentType(componentType);
        step.responseId(responseId);
        step.setUri(uri);
        step.setFlow(flow);
        step.setOptions(response != null ? response.toOptions() : options.toString());
        step.setCoordinateX(ImportXMLUtil.parseCoordinate(coordinateX));
        step.setCoordinateY(ImportXMLUtil.parseCoordinate(coordinateY));

        if (name == null || name.isEmpty()) {
            step.setName(id);
        } else {
            step.setName(name);
        }

        if (connection != null) {
            step.setConnection(connection);
        }
        if (message != null) {
            step.setMessage(message);
        }
        if (routeId != null) {
            step.setRouteId(routeId);
        }
        if (responseId != null) {
            step.setResponseId(responseId);
        }

        return step;
    }

    /**
     * The content of the resource the runtime binds under this key: the one with this id, or without an id, this name.
     * Without such a resource the path stays as it is, a reference to something outside this file.
     */
    private static String resourceContent(Document doc, String key, String path) throws XPathExpressionException {
        // XPath 1.0 can't escape a quote inside a literal; resource keys have none.
        if (key.contains("'")) {
            return path;
        }
        String resource = "/dil/core/resources/resource[id='" + key + "' or (not(id) and name='" + key + "')]/content";
        Node content = (Node) XPathFactory.newInstance().newXPath().evaluate(resource, doc, XPathConstants.NODE);
        return content != null ? content.getTextContent() : path;
    }

    /**
     * Links are named {flowId}-{downstreamStepId}: every Step has at most one inbound Link,
     * so the name is unique per Link, also for the Branches of a Router.
     * A Link without both ends in this Flow (for example to another Flow) keeps its DIL id.
     */
    public Flow setLinks(Document doc, String flowId, Flow flow) throws XPathExpressionException {
        steps = flow.getSteps();
        XPath xPath = XPathFactory.newInstance().newXPath();

        Map<String, Step> downstreamStepByLinkId = new HashMap<>();
        Set<String> outboundLinkIds = new HashSet<>();

        for (Step step : steps) {
            String stepXPath = getStepXPath(xPath, doc, flowId, step);
            int numberOfLinks = Integer.parseInt(xPath.evaluate("count(" + stepXPath + "links/link)", doc));

            for (int i = 1; i <= numberOfLinks; i++) {
                String linkXpath = stepXPath + "links/link[" + i + "]/";
                String linkBound = xPath.evaluate(linkXpath + "bound", doc);
                String linkId = xPath.evaluate(linkXpath + "id", doc);

                if (linkBound.equals("in")) {
                    downstreamStepByLinkId.put(linkId, step);
                } else if (linkBound.equals("out")) {
                    outboundLinkIds.add(linkId);
                }
            }
        }

        for (Step step : steps) {
            // set links
            Set<Link> links = new HashSet<>();

            String stepXPath = getStepXPath(xPath, doc, flowId, step);

            int numberOfLinks = Integer.parseInt(xPath.evaluate("count(" + stepXPath + "links/link)", doc));

            for (int i = 1; i <= numberOfLinks; i++) {
                String linkIndex = Integer.toString(i);
                String linkXpath = stepXPath + "links/link[" + linkIndex + "]/";

                String linkBound = xPath.evaluate(linkXpath + "bound", doc);
                String linkPattern = xPath.evaluate(linkXpath + "pattern", doc);
                String linkRule = xPath.evaluate(linkXpath + "rule", doc);
                String linkExpression = xPath.evaluate(linkXpath + "expression", doc);
                String linkLanguage = xPath.evaluate(linkXpath + "language", doc);
                String linkTransport = xPath.evaluate(linkXpath + "transport", doc);
                String linkFormat = xPath.evaluate(linkXpath + "format", doc);
                String linkPoint = xPath.evaluate(linkXpath + "point", doc);

                String linkId = xPath.evaluate(linkXpath + "id", doc);
                String linkName = linkId;

                Step downstreamStep = downstreamStepByLinkId.get(linkId);
                if (flow.getId() != null && downstreamStep != null && outboundLinkIds.contains(linkId)) {
                    linkName = flow.getId() + "-" + downstreamStep.getId();
                }

                // The Steps are new, so a stored Link with this name is another Flow's
                Link link = new Link();
                link.setName(linkName);
                link.setBound(linkBound);
                link.setPattern(linkPattern);
                link.setRule(linkRule);
                link.setExpression(linkExpression);
                link.setLanguage(linkLanguage);
                link.transport(linkTransport);
                link.setPoint(linkPoint);
                link.setFormat(linkFormat);
                link.setStep(step);

                links.add(link);
            }

            step.setLinks(links);
        }

        return flow;
    }

    /**
     * A Step without a name in the DIL is imported under its DIL id, which finds it again while its Links are set.
     * Once they are set, that id is no name the user gave it, so the Step keeps no name.
     */
    private void forgetNamesTakenFromIds(Document doc, String flowId, Flow flow) throws XPathExpressionException {
        XPath xPath = XPathFactory.newInstance().newXPath();
        String stepsXPath = "/dil/integrations/integration/flows/flow[id='" + flowId + "']/steps/";
        for (Step step : flow.getSteps()) {
            String name = step.getName();
            boolean named = name != null && Integer.parseInt(xPath.evaluate("count(" + stepsXPath + "step[name='" + name + "'])", doc)) > 0;
            if (!named) {
                step.setName(null);
            }
        }
    }

    /** Whether a message is one the export generated for a Response, named response{stepId}. */
    public static boolean isResponseMessage(String messageId) {
        return messageId != null && messageId.matches("response\\d+");
    }

    /**
     * The settings of a Response, from the message the export generated for it ({@code message:response{stepId}}),
     * or null for any other Step.
     */
    private ResponseSettings responseSettings(Document doc, String path) throws XPathExpressionException {
        String messageName = StringUtils.substringAfter(path, "message:");
        if (!path.startsWith("message:") || !isResponseMessage(messageName)) {
            return null;
        }
        XPath xPath = XPathFactory.newInstance().newXPath();
        String messageXPath = "/dil/core/messages/message[name='" + messageName + "']/";
        String status = ResponseSettings.DEFAULT_STATUS;
        Map<String, String> headers = new LinkedHashMap<>();
        NodeList headerNodes = (NodeList) xPath.evaluate(messageXPath + "headers/header", doc, XPathConstants.NODESET);
        for (int i = 0; i < headerNodes.getLength(); i++) {
            String name = xPath.evaluate("name", headerNodes.item(i));
            String value = xPath.evaluate("value", headerNodes.item(i));
            if (name.equals("CamelHttpResponseCode")) {
                status = value;
            } else {
                headers.put(name, value);
            }
        }
        boolean hasBody = (Boolean) xPath.evaluate("boolean(" + messageXPath + "body)", doc, XPathConstants.BOOLEAN);
        String body = hasBody ? xPath.evaluate(messageXPath + "body/content", doc) : null;
        String language = hasBody ? xPath.evaluate(messageXPath + "body/language", doc) : null;
        return new ResponseSettings(
            status,
            body == null || body.isEmpty() ? null : body,
            language == null || language.isEmpty() ? null : language,
            headers
        );
    }

    private String getStepXPath(XPath xPath, Document doc, String flowId, Step step) throws XPathExpressionException {
        String stepsXPath = "/dil/integrations/integration/flows/flow[id='" + flowId + "']/steps/";
        int stepsWithName = Integer.parseInt(xPath.evaluate("count(" + stepsXPath + "step[name='" + step.getName() + "'])", doc));
        if (stepsWithName > 0) {
            return stepsXPath + "step[name='" + step.getName() + "']/";
        }
        return stepsXPath + "step[id='" + step.getName() + "']/";
    }
}
