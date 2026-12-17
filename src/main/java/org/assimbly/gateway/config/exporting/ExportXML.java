package org.assimbly.gateway.config.exporting;

import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.util.*;
import java.util.function.UnaryOperator;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import org.apache.commons.lang3.StringUtils;
import org.apache.xerces.dom.DocumentImpl;
import org.assimbly.docconverter.StringConverter;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.domain.*;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.ApiOperationRepository;
import org.assimbly.gateway.repository.ApiRepository;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.assimbly.gateway.repository.ExternalSystemLineRepository;
import org.assimbly.gateway.repository.ExternalSystemPlacementRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.RouteRepository;
import org.assimbly.gateway.repository.ScriptRepository;
import org.assimbly.gateway.service.api.ApiPaths;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.api.ResponseSettings;
import org.assimbly.gateway.service.script.ScriptService;
import org.assimbly.util.IntegrationUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

@Service
@Transactional
public class ExportXML {

    private final Logger log = LoggerFactory.getLogger(ExportXML.class);

    /**
     * The components whose Kamelet reads its path as a resource, so an Action or Sink of a Visual Flow may hold its
     * script, stylesheet, template or schema in its uri. The import reads them back; the editor has its own copy in
     * script-flow.ts.
     */
    public static final Set<String> CONTENT_STEPS = Set.of(
        "groovy",
        "xslt",
        "jolt",
        "jslt",
        "jsonata",
        "velocity",
        "mustache",
        "schematron",
        "xmlvalidator",
        "jsonvalidator"
    );

    private static final String[] LOCATION_PREFIXES = { "ref:", "bean:", "classpath:", "file:", "http:", "https:" };

    private final ApplicationProperties applicationProperties;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private RouteRepository routeRepository;

    @Autowired
    private EnvironmentVariablesRepository environmentVariablesRepository;

    @Autowired
    private ApiOperationRepository apiOperationRepository;

    @Autowired
    private ApiRepository apiRepository;

    @Autowired(required = false)
    private DataMappingRepository dataMappingRepository;

    @Autowired
    private ScriptRepository scriptRepository;

    @Autowired
    private ExternalSystemPlacementRepository externalSystemPlacementRepository;

    @Autowired
    private ExternalSystemLineRepository externalSystemLineRepository;

    // The DIL being built lives in the fields below, and there is one ExportXML for all requests. So the methods that
    // start an export are synchronized: without that, two Flows started at the same moment got each other's DIL.
    private String xmlConfiguration;

    private Document doc;

    private Set<Step> stepsDB;

    private Node environmentVariablesList;

    private Element coreElement;
    private Element flows;
    private Element connections;
    private Element messages;
    private Element routes;
    private Element routeConfigurations;
    private Element resources;
    private Element flow;

    private String integrationId;
    private String routeConfigurationId;
    private String editorTypeAsString;

    private List<String> connectionsList;
    private List<String> messagesList;
    private List<String> routesList;
    private Set<String> resourcesList;

    /** The Operation the Flow being exported handles; null when it isn't a Handler Flow. */
    private ApiOperation handledOperation;

    /** What a secret is exported as: a Connection's password or encrypted key, or an encrypted Variable's value. */
    private UnaryOperator<String> secretMapper = UnaryOperator.identity();

    public ExportXML(ApplicationProperties applicationProperties) {
        this.applicationProperties = applicationProperties;
    }

    public synchronized String getXMLConfiguration(Long integrationId) throws Exception {
        setGeneralProperties(integrationId);
        setCanvas(integrationId);

        List<Flow> flowsList = flowRepository.findAllByIntegrationId(integrationId);

        for (Flow currentFlow : flowsList) {
            if (currentFlow != null) {
                getXMLFlowConfiguration(currentFlow);
            }
        }

        setApis(integrationId);

        xmlConfiguration = StringConverter.docToString(doc);

        return xmlConfiguration;
    }

    /**
     * The Integration's APIs, for a backup: each Operation names its Handler Flow by the Flow's id in this export.
     * The runtime never reads them.
     */
    public void setApis(Long integrationId) {
        List<Api> apisDB = apiRepository.findAllByIntegrationId(integrationId);
        if (apisDB.isEmpty()) {
            return;
        }
        Element apis = setElement("apis", null, (Element) flows.getParentNode());
        for (Api apiDB : apisDB) {
            Element api = setElement("api", null, apis);
            setElement("id", apiDB.getId().toString(), api);
            setElement("name", apiDB.getName(), api);
            setElement("basePath", apiDB.getBasePath(), api);
            setOptionalElement("versionLabel", apiDB.getVersionLabel(), api);
            setOptionalElement("description", apiDB.getDescription(), api);
            Element operations = setElement("operations", null, api);
            for (ApiOperation operationDB : apiDB.getOperations()) {
                Element operation = setElement("operation", null, operations);
                setElement("method", operationDB.getMethod(), operation);
                setElement("path", operationDB.getPath(), operation);
                setOptionalElement("operationId", operationDB.getOperationId(), operation);
                setOptionalElement("summary", operationDB.getSummary(), operation);
                setOptionalElement("description", operationDB.getDescription(), operation);
                setOptionalElement("requestMediaType", operationDB.getRequestMediaType(), operation);
                setOptionalElement("responseMediaType", operationDB.getResponseMediaType(), operation);
                setOptionalElement("requestSchema", operationDB.getRequestSchema(), operation);
                setElement("handlerFlowId", operationDB.getHandlerFlow().getId().toString(), operation);
                Element parameters = setElement("parameters", null, operation);
                for (ApiParameter parameterDB : operationDB.getParameters()) {
                    Element parameter = setElement("parameter", null, parameters);
                    setElement("name", parameterDB.getName(), parameter);
                    setElement("in", parameterDB.getLocation(), parameter);
                    setOptionalElement("type", parameterDB.getType(), parameter);
                    setElement("required", Boolean.toString(parameterDB.isRequired()), parameter);
                    setOptionalElement("description", parameterDB.getDescription(), parameter);
                }
                Element responses = setElement("declaredResponses", null, operation);
                for (ApiDeclaredResponse responseDB : operationDB.getDeclaredResponses()) {
                    Element response = setElement("declaredResponse", null, responses);
                    setElement("status", responseDB.getStatus(), response);
                    setElement("description", responseDB.getDescription(), response);
                    setOptionalElement("mediaType", responseDB.getMediaType(), response);
                    setOptionalElement("schema", responseDB.getSchema(), response);
                }
            }
        }
    }

    public synchronized String getXMLConfigurationByIds(Long integrationId, String ids) throws Exception {
        setGeneralProperties(integrationId);

        List<String> idsList = Arrays.asList(ids.split(","));

        List<Flow> flowsList = flowRepository.findAllByIntegrationId(integrationId);

        for (Flow currentFlow : flowsList) {
            if (currentFlow != null) {
                String confId = Long.toString(currentFlow.getId());

                if (idsList.contains(confId)) {
                    getXMLFlowConfiguration(currentFlow);
                }
            }
        }

        xmlConfiguration = StringConverter.docToString(doc);

        return xmlConfiguration;
    }

    public String getXMLFlowConfiguration(Long id) throws Exception {
        return getXMLFlowConfiguration(id, UnaryOperator.identity());
    }

    /**
     * The DIL of one Flow, with each secret replaced by what {@code secretMapper} makes of it: a Connection's password
     * or encrypted key, and the value of an encrypted Variable. The secrets are encrypted with this Gateway's key.
     */
    public synchronized String getXMLFlowConfiguration(Long id, UnaryOperator<String> secretMapper) throws Exception {
        this.secretMapper = secretMapper;
        try {
            return flowConfiguration(id);
        } finally {
            this.secretMapper = UnaryOperator.identity();
        }
    }

    private String flowConfiguration(Long id) throws Exception {
        Optional<Flow> flowOptional = flowRepository.findById(id);

        if (flowOptional.isPresent()) {
            Flow foundFlow = flowOptional.get();

            if (foundFlow.getIntegration() == null) {
                throw new IllegalStateException("Flow " + foundFlow.getId() + " has no integration assigned");
            }

            setGeneralProperties(foundFlow.getIntegration().getId());

            // check if steps are configured
            stepsDB = foundFlow.getSteps();

            if (stepsDB == null) {
                throw new Exception("Set of configuration failed. Step cannot be null");
            } else {
                setFlows(foundFlow);
            }
        }

        xmlConfiguration = StringConverter.docToString(doc);

        xmlConfiguration = StringUtils.substringBeforeLast(xmlConfiguration, "</dil>") + "</dil>";

        return xmlConfiguration;
    }

    public String getXMLFlowConfiguration(Flow flow) throws Exception {
        stepsDB = flow.getSteps();

        if (stepsDB == null) {
            throw new Exception("Set of configuration failed. Step cannot be null");
        } else {
            setFlows(flow);
        }

        xmlConfiguration = StringConverter.docToString(doc);

        return xmlConfiguration;
    }

    // set methods
    // These methods set the XML Elements

    public void setGeneralProperties(Long integrationIdLong) throws Exception {
        integrationId = integrationIdLong.toString();
        Integration integration = integrationRepository.findById(integrationIdLong).get();

        doc = new DocumentImpl();

        Element dil = doc.createElement("dil");
        doc.appendChild(dil);

        setElement("version", applicationProperties.getInfo().getVersion(), dil);
        Element integrations = setElement("integrations", null, dil);
        Element core = setElement("core", null, dil);

        setIntegrations(integrations, integration);

        setCore(core);
    }

    public void setIntegrations(Element integrations, Integration integration) {
        Element integrationElement = setElement("integration", null, integrations);

        setElement("id", integrationId, integrationElement);
        setElement("name", integration.getName(), integrationElement);
        setElement("type", integration.getType().toString(), integrationElement);

        //Options
        Element options = setElement("options", null, integrationElement);

        setElement("environment", integration.getEnvironmentName(), options);
        setElement("stage", integration.getStage().toString(), options);
        setElement("defaultFromComponentType", integration.getDefaultFromComponentType(), options);
        setElement("defaultToComponentType", integration.getDefaultToComponentType(), options);
        setElement("defaultErrorComponentType", integration.getDefaultErrorComponentType(), options);

        flows = setElement("flows", null, integrationElement);
    }

    /**
     * What only the Integration's canvas shows: its description as notes and its Systems as properties. The runtime
     * reads neither, so they are written for the whole Integration only, not into the DIL a Flow is started with.
     */
    private void setCanvas(Long integrationIdLong) {
        Element integrationElement = (Element) flows.getParentNode();
        Integration integration = integrationRepository.findById(integrationIdLong).orElseThrow();

        String description = integration.getDescription();
        if (description != null && !description.isEmpty()) {
            integrationElement.insertBefore(setElement("notes", description, integrationElement), flows);
        }

        List<ExternalSystemPlacement> placements = externalSystemPlacementRepository.findAllByIntegrationIdOrderBySystemNameAsc(
            integrationIdLong
        );
        if (placements.isEmpty()) {
            return;
        }
        Element properties = setElement("properties", null, integrationElement);
        integrationElement.insertBefore(properties, flows);
        Element systems = setElement("systems", null, properties);
        for (ExternalSystemPlacement placement : placements) {
            setSystem(systems, placement);
        }
    }

    /** A placed System; its lines name each Flow by the Flow's id in this export. */
    private void setSystem(Element systems, ExternalSystemPlacement placement) {
        Element system = setElement("system", null, systems);
        setElement("name", placement.getSystem().getName(), system);
        setOptionalElement("description", placement.getSystem().getDescription(), system);
        setOptionalElement("url", placement.getSystem().getUrl(), system);
        setCoordinates(placement.getCoordinateX(), placement.getCoordinateY(), system);

        List<ExternalSystemLine> linesDB = new ArrayList<>(
            externalSystemLineRepository.findAllByPlacementIdOrderByIdAsc(placement.getId())
        );
        if (linesDB.isEmpty()) {
            return;
        }
        linesDB.sort(
            Comparator.comparing((ExternalSystemLine line) -> line.getFlow().getId()).thenComparing(ExternalSystemLine::getDirection)
        );
        Element lines = setElement("lines", null, system);
        for (ExternalSystemLine lineDB : linesDB) {
            Element line = setElement("line", null, lines);
            setElement("flow", lineDB.getFlow().getId().toString(), line);
            setElement("direction", lineDB.getDirection().name(), line);
        }
    }

    public void setFlows(Flow flowDB) throws Exception {
        flow = setElement("flow", null, flows);

        //general
        setElement("id", flowDB.getId().toString(), flow);
        setElement("name", flowDB.getName(), flow);
        // The Flow's role in its Integration (source, action or sink), only once the user has picked one
        setOptionalElement("type", flowDB.getType(), flow);
        setElement("version", flowDB.getVersion().toString(), flow);

        //options
        Element options = setElement("options", null, flow);

        setElement("created", flowDB.getCreated().toString(), options);
        setElement("lastModified", flowDB.getLastModified().toString(), options);
        setElement("autostart", flowDB.isAutoStart().toString(), options);
        setElement("logLevel", flowDB.getLogLevel().toString(), options);
        setOptionalElement("editorType", flowDB.getEditorType(), options);
        setElement("failureProcessor", "true", options);

        setFlowVariables(flowDB);

        editorTypeAsString = flowDB.getEditorType();

        handledOperation = apiOperationRepository.findByHandlerFlowId(flowDB.getId()).orElse(null);

        //notes
        String flowNotes = flowDB.getNotes();
        if (flowNotes != null) {
            setElement("notes", flowNotes, flow);
        }

        setCoordinates(flowDB.getCoordinateX(), flowDB.getCoordinateY(), flow);

        // set components
        setDependencies(stepsDB);

        // set steps
        setSteps(stepsDB);
    }

    /**
     * The Flow's own Variables, sorted by key, as {@code <variables><variable><key/><value/></variable></variables>}.
     * {@link Export} puts them in and removes the element before a configuration goes to the runtime.
     */
    private void setFlowVariables(Flow flowDB) {
        Map<String, String> variables = flowDB.getVariables();
        if (variables == null || variables.isEmpty()) {
            return;
        }
        Element variablesElement = setElement("variables", null, flow);
        new TreeMap<>(variables).forEach((key, value) -> {
            Element variable = setElement("variable", null, variablesElement);
            setElement("key", key, variable);
            setElement("value", Objects.toString(value, ""), variable);
        });
    }

    public void setDependencies(Set<Step> stepsDB) {
        Set<String> dependenciesList = new HashSet<>();

        Element dependencies = setElement("dependencies", null, flow);

        for (Step stepDB : stepsDB) {
            Script script = scriptOf(stepDB);
            // The runtime runs a Script as its language, as it ran a Script Flow's Script
            String dependency = script != null ? script.getLanguage() : stepDB.getComponentType();

            if (!dependenciesList.contains(dependency)) {
                dependenciesList.add(dependency);
                setElement("dependency", dependency, dependencies);
            }
        }
    }

    public void setSteps(Set<Step> stepsDB) throws Exception {
        Element steps = setElement("steps", null, flow);

        for (Step stepDB : stepsDB) {
            if (stepDB.getStepType().getStep().equalsIgnoreCase("error")) {
                setStep(steps, stepDB);
            }
        }

        for (Step stepDB : stepsDB) {
            if (!stepDB.getStepType().getStep().equalsIgnoreCase("error")) {
                setStep(steps, stepDB);
            }
        }
    }

    public void setStep(Element steps, Step stepDB) throws Exception {
        String confId = Long.toString(stepDB.getId());
        String confUri = stepDB.getUri();
        Script script = scriptOf(stepDB);
        // The runtime knows no Script: it gets DIL's script Step with the code in its uri, as a Script Flow wrote it
        String confStepType = script != null ? StepType.SCRIPT.getStep() : stepDB.getStepType().getStep();
        String confComponentType = stepDB.getComponentType();
        String confOptions = withFlowlinkPattern(stepDB);
        Message confMessage = stepDB.getMessage();

        Element step = setElement("step", null, steps);

        setElement("id", confId, step);
        if (stepDB.getName() != null && !stepDB.getName().isBlank()) {
            setElement("name", stepDB.getName(), step);
        }
        setElement("type", confStepType, step);

        ResponseSettings response = isResponse(stepDB) ? ResponseSettings.of(stepDB.getUri(), stepDB.getOptions()) : null;
        if (script != null) {
            confUri = createUri(script.getContent(), script.getLanguage(), null, StepType.SCRIPT);
            // scriptId means nothing to the runtime, and the script Kamelets take no options
            confOptions = null;
        } else if (response != null) {
            // A Response's settings go into a message; with no body, setheaders leaves the body as it is.
            confUri = (response.keepsBody() ? "setheaders" : "setmessage") + ":message:" + responseMessageName(stepDB);
            confOptions = null;
        } else if ("mapper".equalsIgnoreCase(confComponentType)) {
            DataMapping mapping = resolveDataMapping(stepDB);
            if (mapping != null) {
                String resourceId = "mapper-" + mapping.getId();
                addResource(resourceId, mapping.getName(), mapping.getCompiledScript());
                confUri = "mapper:" + resourceId;
                confOptions =
                    "bodyMediaType=" +
                    normalizeDataSonnetMediaType(mapping.getSourceMimeType()) +
                    "&outputMediaType=" +
                    normalizeDataSonnetMediaType(mapping.getTargetMimeType());
            } else {
                confUri = createUri(confUri, confComponentType, confMessage, stepDB.getStepType());
            }
        } else if (holdsContent(stepDB) && !"script".equalsIgnoreCase(editorTypeAsString)) {
            // A Script Flow's Sink has a one-line Path, not content. The runtime binds resources in one registry for
            // all Flows; Step ids are unique across them.
            String resourceId = "resource-" + confId;
            addResource(resourceId, stepDB.getName(), confUri);
            confUri = confComponentType.toLowerCase(Locale.ROOT) + ":ref:" + resourceId;
        } else {
            confUri = createUri(confUri, confComponentType, confMessage, stepDB.getStepType());
        }
        setElement("uri", confUri, step);

        setCoordinates(stepDB, step);

        if (confOptions != null && !confOptions.isEmpty()) {
            Element options = setElement("options", null, step);

            // Only an & before the next key= starts an option, so a value may contain &, as parseOptions in step-form.ts reads it
            String[] confOptionsSplitted = confOptions.split("&(?=[^=&]+=)");

            for (String confOption : confOptionsSplitted) {
                String confOptionKey = confOption.split("=")[0];
                String confOptionValue = decodeOptionValue(StringUtils.substringAfter(confOption, "="));

                setElement(confOptionKey, confOptionValue, options);
            }
        }

        setBlocks(confId, stepDB, step);

        if (response != null) {
            setResponseMessage(stepDB, response, (Element) step.getElementsByTagName("blocks").item(0));
        }

        setLinks(stepDB, step);
    }

    /** Whether an Action or Sink holds its content in its uri; a path such as file: or ref: says where the content is. */
    private static boolean holdsContent(Step stepDB) {
        String uri = stepDB.getUri();
        return (
            isContentStep(stepDB.getStepType(), stepDB.getComponentType()) &&
            uri != null &&
            !uri.isBlank() &&
            !StringUtils.startsWithAny(uri.stripLeading().toLowerCase(Locale.ROOT), LOCATION_PREFIXES)
        );
    }

    /** Whether a Step is an Action or Sink of a content component; a Script Flow's Scripts are of type script. */
    public static boolean isContentStep(StepType stepType, String componentType) {
        return (
            (stepType == StepType.ACTION || stepType == StepType.SINK) &&
            componentType != null &&
            CONTENT_STEPS.contains(componentType.toLowerCase(Locale.ROOT))
        );
    }

    /**
     * An option's value as a Step's options keep it: {@code &} as {@code %26}, so it can't be read as the start of the
     * next option. A value that holds the text {@code %25} or {@code %26} itself gets that {@code %} written as
     * {@code %25}. Anything else stays as it is, so values saved before this rule read the same. The step form follows
     * the same rule (step-form.ts).
     */
    public static String encodeOptionValue(String value) {
        return value.replace("%25", "%2525").replace("%26", "%2526").replace("&", "%26");
    }

    public static String decodeOptionValue(String value) {
        return value.replace("%26", "&").replace("%25", "%");
    }

    /** In a Handler Flow, a setmessage Sink without a message of its own is a Response. */
    private boolean isResponse(Step stepDB) {
        return (
            handledOperation != null &&
            stepDB.getStepType() == StepType.SINK &&
            "setmessage".equalsIgnoreCase(stepDB.getComponentType()) &&
            stepDB.getMessage() == null
        );
    }

    private static String responseMessageName(Step stepDB) {
        return "response" + stepDB.getId();
    }

    /**
     * The message a Response sets, in the runtime's message format: the status as CamelHttpResponseCode, the
     * Operation's response media type as Content-Type (unless a header of its own sets it), its headers and its body.
     */
    private void setResponseMessage(Step stepDB, ResponseSettings response, Element blocks) {
        String name = responseMessageName(stepDB);

        Element block = setElement("block", null, blocks);
        setElement("id", name, block);
        setElement("type", "message", block);

        Element message = setElement("message", null, messages);
        setElement("id", name, message);
        setElement("name", name, message);

        if (!response.keepsBody()) {
            Element body = setElement("body", null, message);
            setElement("content", response.body(), body);
            setElement("language", response.language(), body);
        }

        Element headers = setElement("headers", null, message);
        response.answerHeaders(handledOperation.getResponseMediaType()).forEach((headerName, value) -> {
            Element header = setElement("header", null, headers);
            setElement("name", headerName, header);
            setElement("value", value, header);
            setElement("language", response.headers().containsKey(headerName) ? "simple" : "constant", header);
            setElement("type", "header", header);
        });
    }

    /** A Call Flow Action waits for the other Flow's answer (InOut); as a Sink it hands the message over (InOnly). */
    private static String withFlowlinkPattern(Step stepDB) {
        String options = stepDB.getOptions();
        boolean callFlow =
            "flowlink".equalsIgnoreCase(stepDB.getComponentType()) &&
            (stepDB.getStepType() == StepType.ACTION || stepDB.getStepType() == StepType.SINK);
        if (!callFlow || (options != null && options.contains("exchangePattern="))) {
            return options;
        }
        String pattern = stepDB.getStepType() == StepType.ACTION ? "InOut" : "InOnly";
        return options == null || options.isEmpty() ? "exchangePattern=" + pattern : options + "&exchangePattern=" + pattern;
    }

    /**
     * The Route configuration a Step of a Handler Flow runs with: a failure no Step handles answers the caller
     * with 500 and an application/problem+json body that names the Operation and the exchange as correlation id,
     * never the exception itself.
     */
    private void setProblemRouteConfiguration(String id) {
        String operation =
            handledOperation.getMethod() + " " + ApiPaths.fullPath(handledOperation.getApi().getBasePath(), handledOperation.getPath());

        Element configuration = doc.createElement("routeConfiguration");
        configuration.setAttribute("id", id);
        routeConfigurations.appendChild(configuration);

        Element onException = setElement("onException", null, configuration);
        setElement("exception", "java.lang.Exception", onException);
        Element handled = setElement("handled", null, onException);
        setElement("constant", "true", handled);
        setConstantHeader(onException, "CamelHttpResponseCode", "500");
        setConstantHeader(onException, "Content-Type", "application/problem+json");
        Element setBody = setElement("setBody", null, onException);
        setElement(
            "simple",
            "{\"type\":\"about:blank\",\"title\":\"Internal Server Error\",\"status\":500," +
                "\"detail\":\"The request could not be processed.\",\"instance\":\"" +
                operation.replace("\"", "\\\"") +
                "\"," +
                "\"correlationId\":\"${exchangeId}\"}",
            setBody
        );
    }

    private void setConstantHeader(Element parent, String name, String value) {
        Element setHeader = setElement("setHeader", null, parent);
        setHeader.setAttribute("name", name);
        setElement("constant", value, setHeader);
    }

    public void setBlocks(String confId, Step stepDB, Element step) throws Exception {
        Element blocks = setElement("blocks", null, step);

        String stepId = Long.toString(stepDB.getId());
        Integer confRouteId = stepDB.getRouteId();
        Connection confConnection = stepDB.getConnection();
        Message confMessage = stepDB.getMessage();
        Integer confResponseId = stepDB.getResponseId();

        Element block;

        if (confRouteId != null) {
            Optional<Route> routeOptional = getRoute(confRouteId);

            if (routeOptional.isPresent()) {
                block = setElement("block", null, blocks);
                Route route = routeOptional.get();
                String routeContent = route.getContent();

                if (routeContent.startsWith("<routeConfiguration")) {
                    setElement("id", stepId, block);
                    setElement("type", "routeconfiguration", block);
                } else {
                    setElement("id", stepId, block);
                    setElement("type", "route", block);
                }
            }

            setRoute(confRouteId, confId);
        }

        if (confConnection != null) {
            block = setElement("block", null, blocks);
            String confConnectionId = confConnection.getId().toString();
            setElement("id", confConnectionId, block);
            setElement("type", "connection", block);

            setConnection(confConnectionId, confConnection);
        }

        if (confMessage != null) {
            block = setElement("block", null, blocks);
            String confMessageId = confMessage.getId().toString();
            setElement("id", confMessageId, block);
            setElement("type", "message", block);

            setMessage(confMessageId, confMessage, stepDB);
        }

        if (confResponseId != null) {
            block = setElement("block", null, blocks);
            setElement("id", Integer.toString(confResponseId), block);
            setElement("response", "response", block);
        }

        if (handledOperation != null && !stepDB.getStepType().getStep().equalsIgnoreCase("error")) {
            // The runtime adds a Route configuration for every Step that refers to one, so each Step gets its own copy.
            // Its id starts with the Flow's id: the runtime removes the Flow's Route configurations by that prefix when
            // the Flow is loaded again, and refuses a Route configuration that already exists.
            String problemId = ApiPaths.problemConfigurationId(handledOperation.getHandlerFlow().getId(), stepId);
            setProblemRouteConfiguration(problemId);
            block = setElement("block", null, blocks);
            setElement("id", problemId, block);
            setElement("type", "routeconfiguration", block);
            setElement("uri", problemId, block);
        }

        if (!blocks.hasChildNodes() && !isResponse(stepDB)) {
            step.removeChild(blocks);
        }
    }

    public void setCoordinates(Step stepDB, Element step) {
        setCoordinates(stepDB.getCoordinateX(), stepDB.getCoordinateY(), step);
    }

    private void setCoordinates(Double x, Double y, Element parent) {
        if (x != null && y != null) {
            Element coordinates = setElement("coordinates", null, parent);
            setElement("x", formatCoordinate(x), coordinates);
            setElement("y", formatCoordinate(y), coordinates);
        }
    }

    private String formatCoordinate(Double coordinate) {
        return BigDecimal.valueOf(coordinate).stripTrailingZeros().toPlainString();
    }

    public void setLinks(Step stepDB, Element step) {
        Set<Link> confLinks = stepDB.getLinks();

        if (!confLinks.isEmpty()) {
            Element links = setElement("links", null, step);

            for (Link confLink : confLinks) {
                Element link = setElement("link", null, links);
                setElement("id", confLink.getName(), link);
                setElement("transport", confLink.getTransport(), link);
                setElement("bound", confLink.getBound(), link);
                setOptionalElement("pattern", confLink.getPattern(), link);
                setOptionalElement("rule", confLink.getRule(), link);
                setOptionalElement("language", confLink.getLanguage(), link);
                setOptionalElement("expression", confLink.getExpression(), link);
            }
        }
    }

    public void setCore(Element core) throws Exception {
        this.coreElement = core;
        this.resources = null;
        connections = setElement("connections", null, core);
        messages = setElement("messages", null, core);
        routes = setElement("routes", null, core);
        routeConfigurations = setElement("routeConfigurations", null, core);
        environmentVariablesList = setElement("environmentVariables", null, core);

        connectionsList = new ArrayList<>();
        messagesList = new ArrayList<>();
        routesList = new ArrayList<>();
        resourcesList = new HashSet<>();

        setEnvironmentVariables();
    }

    private DataMapping resolveDataMapping(Step stepDB) {
        if (dataMappingRepository == null) {
            return null;
        }
        String options = stepDB.getOptions();
        if (options != null && !options.isBlank()) {
            for (String pair : options.split("&")) {
                if (pair.startsWith("mapperId=")) {
                    String rawId = pair.substring("mapperId=".length()).trim();
                    if (StringUtils.isNumeric(rawId)) {
                        Optional<DataMapping> byId = dataMappingRepository.findById(Long.parseLong(rawId));
                        if (byId.isPresent()) {
                            return byId.get();
                        }
                    }
                }
            }
        }
        String uri = stepDB.getUri();
        if (uri != null && !uri.isBlank()) {
            return dataMappingRepository.findByNameIgnoreCase(uri.trim()).orElse(null);
        }
        return null;
    }

    /**
     * The Script a Step uses through {@code scriptId} in its Options, or null when it uses none. It is found by id
     * only, since the Script's name in the Step's uri is a label that a rename leaves behind.
     *
     * @throws ApiRuleException when the Script no longer exists: the uri is only a name, and must not run as code
     */
    private Script scriptOf(Step stepDB) {
        Long scriptId = ScriptService.scriptId(stepDB.getOptions());
        if (scriptId == null) {
            return null;
        }
        return scriptRepository
            .findById(scriptId)
            .orElseThrow(() ->
                new ApiRuleException(
                    "The Step \"" +
                        StringUtils.firstNonBlank(stepDB.getName(), stepDB.getUri(), String.valueOf(stepDB.getId())) +
                        "\" of the Flow \"" +
                        stepDB.getFlow().getName() +
                        "\" uses a Script that no longer exists (id " +
                        scriptId +
                        "). Choose another Script for this Step."
                )
            );
    }

    private void addResource(String id, String name, String content) {
        if (resourcesList == null) {
            resourcesList = new HashSet<>();
        }
        if (resourcesList.contains(id) || coreElement == null) {
            return;
        }
        resourcesList.add(id);
        if (resources == null) {
            resources = setElement("resources", null, coreElement);
        }
        Element resource = setElement("resource", null, resources);
        setElement("id", id, resource);
        setElement("name", name != null ? name : id, resource);
        setElement("content", content != null ? content : "", resource);
    }

    private static String normalizeDataSonnetMediaType(String mimeType) {
        if (mimeType == null || mimeType.isBlank()) {
            return "application/json";
        }
        String lower = mimeType.trim().toLowerCase(Locale.ROOT);
        return switch (lower) {
            case "text/xml", "application/xml" -> "application/xml";
            case "text/csv", "application/csv" -> "application/csv";
            case "application/yaml", "text/yaml", "application/x-yaml", "text/x-yaml" -> "application/x-yaml";
            case "text/json", "application/json" -> "application/json";
            default -> mimeType.trim();
        };
    }

    public Optional<Route> getRoute(Integer routeId) {
        Long routeIdAsLong = routeId.longValue();

        return routeRepository.findById(routeIdAsLong);
    }

    public void setRoute(Integer routeid, String stepId) throws Exception {
        String routeIdAsString = routeid.toString();

        Optional<Route> routeOptional = getRoute(routeid);

        if (routeOptional.isPresent()) {
            Route route = routeOptional.get();

            if (!routesList.contains(routeIdAsString)) {
                routesList.add(stepId);

                String routeContent = route.getContent();

                routeContent = routeContent.replace("&", "&amp;");

                if (IntegrationUtil.isXML(routeContent)) {
                    Document routeDocument = getRouteDocument(routeContent, stepId);
                    Node node = doc.importNode(routeDocument.getDocumentElement(), true);
                    if (routeContent.startsWith("<routeConfiguration")) {
                        routeConfigurations.appendChild(node);
                    } else {
                        routes.appendChild(node);
                        IO.println("append the node");
                    }
                } else {
                    log.error("Route content is not valid XML:\n\n" + routeContent);
                }
            }
        }
    }

    public void setConnection(String connectionid, Connection connectionDB) {
        if (!connectionsList.contains(connectionid)) {
            connectionsList.add(connectionid);

            Element connection = setElement("connection", null, connections);

            setElement("id", connectionDB.getId().toString(), connection);

            setElement("name", connectionDB.getName(), connection);

            setElement("type", connectionDB.getType(), connection);

            Element keys = setElement("keys", null, connection);

            Set<ConnectionKeys> connectionKeys = connectionDB.getConnectionKeys();

            for (ConnectionKeys connectionKey : connectionKeys) {
                String parameterName = connectionKey.getKey();
                String parameterValue = connectionKey.getValue();

                if (isSecretKey(parameterName, parameterValue)) {
                    parameterValue = secretMapper.apply(parameterValue);
                }

                setElement(parameterName, parameterValue, keys);
            }
        }
    }

    /** The Gateway encrypts a Connection's password; a key imported encrypted stays encrypted too. */
    private static boolean isSecretKey(String key, String value) {
        return value != null && ("password".equals(key) || (value.startsWith("ENC(") && value.endsWith(")")));
    }

    public void setMessage(String messageId, Message messageDB, Step stepDB) throws Exception {
        if (!messagesList.contains(messageId)) {
            messagesList.add(messageId);

            Element message = setElement("message", null, messages);

            setElement("id", messageDB.getId().toString(), message);

            setElement("name", messageDB.getName(), message);

            // A setmessage Step keeps its body as its uri; the runtime reads it from the message.
            if (stepDB.getComponentType().equalsIgnoreCase("setmessage")) {
                Element body = setElement("body", null, message);
                setElement("content", stepDB.getUri(), body);
                setElement("language", StringUtils.defaultIfBlank(messageDB.getLanguage(), "constant"), body);
            }

            Element headers = setElement("headers", null, message);

            for (Header headerDB : messageDB.getHeaders()) {
                Element header = setElement("header", null, headers);
                setElement("name", headerDB.getKey(), header);
                setElement("value", headerDB.getValue(), header);
                setElement("language", StringUtils.defaultIfBlank(headerDB.getLanguage(), "constant"), header);
                setElement("type", StringUtils.defaultIfBlank(headerDB.getType(), "header"), header);
            }
        }
    }

    private Document getRouteDocument(String route, String routeId) throws Exception {
        DocumentBuilderFactory dbFactory = javax.xml.parsers.DocumentBuilderFactory.newInstance();
        DocumentBuilder builder = dbFactory.newDocumentBuilder();
        Document routeDocument = builder.parse(new ByteArrayInputStream(route.getBytes()));

        //update the routeConfiguration ID
        NodeList nodes = routeDocument.getElementsByTagName("routeConfiguration");
        for (int idx = 0; idx < nodes.getLength(); idx++) {
            Node node = nodes.item(idx);
            ((Element) node).setAttribute("id", routeId);

            //set routeConfigurationId to be used when setting routes (this must be set before setting other route steps)
            routeConfigurationId = routeId;
        }

        //update the route ID
        nodes = routeDocument.getElementsByTagName("route");
        for (int idx = 0; idx < nodes.getLength(); idx++) {
            Node node = nodes.item(idx);
            ((Element) node).setAttribute("id", routeId);
            if (routeConfigurationId != null) {
                ((Element) node).setAttribute("routeConfigurationId", routeConfigurationId);
            }
        }

        return routeDocument;
    }

    public void setEnvironmentVariables() throws Exception {
        List<EnvironmentVariables> environmentVariables = environmentVariablesRepository.findAll();

        if (!environmentVariables.isEmpty()) {
            for (EnvironmentVariables environmentVariable : environmentVariables) {
                Element environmentVariableNode = doc.createElement("environmentVariable");
                environmentVariablesList.appendChild(environmentVariableNode);

                setElement("key", environmentVariable.getKey(), environmentVariableNode);
                String value = environmentVariable.getValue();
                if (Boolean.TRUE.equals(environmentVariable.isEncrypted()) && value != null) {
                    value = secretMapper.apply(value);
                }
                setElement("value", value, environmentVariableNode);
                setElement("encrypted", environmentVariable.isEncrypted().toString(), environmentVariableNode);
            }
        }
    }

    public String createUri(String confUri, String confComponentType, Message confMessage) {
        return createUri(confUri, confComponentType, confMessage, null);
    }

    public String createUri(String confUri, String confComponentType, Message confMessage, StepType stepType) {
        String componentType = confComponentType.toLowerCase();

        if ((componentType.equals("http") || componentType.equals("https")) && confUri != null) {
            String trimmed = confUri.strip();
            if (trimmed.regionMatches(true, 0, "https://", 0, 8)) {
                componentType = "https";
            } else if (trimmed.regionMatches(true, 0, "http://", 0, 7)) {
                componentType = "http";
            }
            confUri = trimmed.replaceFirst("^(?i)(https?:)?/+", "");
        }

        componentType = setDefaultComponentType(componentType, stepType);

        // The runtime looks up the message by its name
        if ((componentType.startsWith("setheaders") || componentType.startsWith("setmessage")) && confMessage != null) {
            confUri = "message:" + confMessage.getName();
        }

        if (confUri != null && !confUri.isEmpty()) {
            confUri = componentType + confUri;
        } else if (componentType.endsWith("://")) {
            confUri = StringUtils.substringBeforeLast(componentType, "://");
        } else if (componentType.endsWith(":")) {
            confUri = StringUtils.substringBeforeLast(componentType, ":");
        } else {
            confUri = componentType;
        }

        if (confComponentType.startsWith("wastebin")) {
            confUri = "mock:wastebin";
        }

        return confUri;
    }

    private String setDefaultComponentType(String componentType, StepType stepType) {
        // DIL's http-source and https-source Kamelets put {{path}} after jetty:http(s):, which needs //;
        // http-action and https-action put http(s):// before {{path}} themselves.
        boolean httpSource = stepType == StepType.SOURCE && (componentType.equals("http") || componentType.equals("https"));
        if (
            httpSource ||
            componentType.equals("file") ||
            componentType.equals("ftp") ||
            componentType.equals("sftp") ||
            componentType.equals("ftps")
        ) {
            componentType = componentType + "://";
        } else if (!componentType.isEmpty()) {
            componentType = componentType + ":";
        }

        return componentType;
    }

    private void setOptionalElement(String elementName, String elementValue, Element parent) {
        if (elementValue != null && !elementValue.isEmpty()) {
            setElement(elementName, elementValue, parent);
        }
    }

    private Element setElement(String elementName, String elementValue, Element parent) {
        Element element = doc.createElement(elementName);
        if (elementValue != null) {
            element.setTextContent(elementValue);
        }

        parent.appendChild(element);

        return element;
    }
}
