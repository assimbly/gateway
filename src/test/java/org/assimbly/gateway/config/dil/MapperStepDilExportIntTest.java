package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.ExportXML;
import org.assimbly.gateway.domain.DataMapping;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.DataMappingRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * Verifies that a Flow with a {@code mapper} Action Step exports the mapping's compiled DataSonnet script as a DIL
 * {@code <core><resources><resource>} entry and wires the step URI and media types for the {@code mapper-action} Kamelet.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class MapperStepDilExportIntTest {

    private static final String COMPILED_SCRIPT = """
    /** DataSonnet
    version=2.0
    output application/json
    input payload application/xml
    */
    {
      orderId: payload.Order["@id"]
    }
    """;

    @Autowired
    private ExportXML exportXML;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private DataMappingRepository dataMappingRepository;

    @Test
    void exportsMapperStepAsDilResourceAndKameletUri() throws Exception {
        Integration integration = integrationRepository
            .findAll()
            .stream()
            .findFirst()
            .orElseGet(() -> {
                Integration created = new Integration();
                created.setName("MapperTestGateway");
                created.setType(GatewayType.FULL);
                created.setStage(EnvironmentType.DEVELOPMENT);
                created.setEnvironmentName("dev");
                return integrationRepository.saveAndFlush(created);
            });

        DataMapping mapping = new DataMapping();
        mapping.setName("Order XML to JSON");
        mapping.setSourceMimeType("application/xml");
        mapping.setTargetMimeType("application/json");
        mapping.setMode("visual");
        mapping.setMappingIr("{\"version\":\"1.0\",\"mappings\":[]}");
        mapping.setCompiledScript(COMPILED_SCRIPT);
        mapping.setIntegration(integration);
        mapping = dataMappingRepository.saveAndFlush(mapping);

        Flow flow = new Flow();
        flow.setName("OrdersWithMapper");
        flow.setEditorType("visual");
        flow.setVersion(1);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setIntegration(integration);
        flow = flowRepository.saveAndFlush(flow);

        Step source = new Step();
        source.setStepType(StepType.SOURCE);
        source.setComponentType("direct");
        source.setUri("orders-in");
        source.setFlow(flow);

        Step mapperStep = new Step();
        mapperStep.setStepType(StepType.ACTION);
        mapperStep.setComponentType("mapper");
        mapperStep.setUri(mapping.getName());
        mapperStep.setOptions("mapperId=" + mapping.getId());
        mapperStep.setFlow(flow);

        Step sink = new Step();
        sink.setStepType(StepType.SINK);
        sink.setComponentType("log");
        sink.setUri("orders-out");
        sink.setFlow(flow);

        Set<Step> savedSteps = new HashSet<>(stepRepository.saveAllAndFlush(java.util.List.of(source, mapperStep, sink)));
        flow.setSteps(savedSteps);
        flowRepository.saveAndFlush(flow);

        String dil = exportXML.getXMLFlowConfiguration(flow.getId());
        String expectedResourceId = "mapper-" + mapping.getId();

        assertThat(dil).contains("<resources>");
        assertThat(dil).contains("<id>" + expectedResourceId + "</id>");
        assertThat(dil).contains("<name>Order XML to JSON</name>");
        assertThat(dil).contains("orderId: payload.Order");
        assertThat(dil).contains("<uri>mapper:" + expectedResourceId + "</uri>");
        assertThat(dil).contains("<bodyMediaType>application/xml</bodyMediaType>");
        assertThat(dil).contains("<outputMediaType>application/json</outputMediaType>");
    }
}
