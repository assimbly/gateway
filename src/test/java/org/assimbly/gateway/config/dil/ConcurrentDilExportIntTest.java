package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.StringReader;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPath;
import javax.xml.xpath.XPathFactory;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.domain.enumeration.LogLevelType;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.w3c.dom.Document;
import org.xml.sax.InputSource;

/**
 * Flows exported at the same moment, as happens when several Flows are started together: each export holds its own
 * Flow and nothing of another. Every export runs in a thread and a transaction of its own, so the Flows are committed
 * instead of rolled back with the test; that is why this test has a database of its own.
 */
@SpringBootTest(
    classes = GatewayApp.class,
    properties = "spring.datasource.url=jdbc:h2:mem:concurrent-export;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;CASE_INSENSITIVE_IDENTIFIERS=TRUE;NON_KEYWORDS=VALUE"
)
class ConcurrentDilExportIntTest {

    private static final int ROUNDS = 40;

    private static final String FLOWS = "/dil/integrations/integration/flows/flow";

    @Autowired
    private Export dilExport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private Integration integration;

    @Test
    void exportsAtTheSameMomentEachHoldTheirOwnFlow() throws Exception {
        List<Flow> flows = new TransactionTemplate(transactionManager).execute(_ -> {
            integration = new Integration();
            integration.setName("concurrent-export");
            integration.setType(GatewayType.FULL);
            integration.setStage(EnvironmentType.TEST);
            integration = integrationRepository.save(integration);
            return List.of(flow("FirstFlow"), flow("SecondFlow"), flow("ThirdFlow"), flow("FourthFlow"));
        });

        ExecutorService threads = Executors.newFixedThreadPool(flows.size());
        CountDownLatch together = new CountDownLatch(1);
        List<Future<List<String>>> runs = new ArrayList<>();
        try {
            for (Flow flow : flows) {
                runs.add(
                    threads.submit(() -> {
                        together.await();
                        return wrongExports(flow);
                    })
                );
            }
            together.countDown();

            List<String> wrong = new ArrayList<>();
            for (Future<List<String>> run : runs) {
                wrong.addAll(run.get(2, TimeUnit.MINUTES));
            }
            assertThat(wrong).isEmpty();
        } finally {
            threads.shutdownNow();
        }
    }

    /** Exports the Flow again and again, and answers what each export held that was not this Flow. */
    private List<String> wrongExports(Flow flow) {
        XPath xPath = XPathFactory.newInstance().newXPath();
        String expected = "1 Flow, " + flow.getId() + " " + flow.getName() + ", setting " + flow.getName();
        List<String> wrong = new ArrayList<>();
        for (int round = 0; round < ROUNDS; round++) {
            String exported;
            try {
                Document dil = DocumentBuilderFactory.newInstance()
                    .newDocumentBuilder()
                    .parse(
                        new InputSource(new StringReader(dilExport.convertDBToFlowConfiguration(flow.getId(), "application/xml", false)))
                    );
                exported =
                    xPath.evaluate("count(" + FLOWS + ")", dil) +
                    " Flow, " +
                    xPath.evaluate(FLOWS + "/id", dil) +
                    " " +
                    xPath.evaluate(FLOWS + "/name", dil) +
                    ", setting " +
                    xPath.evaluate(FLOWS + "/steps/step[type='action']/options/expression", dil);
            } catch (Exception e) {
                exported = e.toString();
            }
            if (!expected.equals(exported)) {
                wrong.add("expected " + expected + " but the export held " + exported);
            }
        }
        return wrong;
    }

    /** A Flow with one Step that sets the body to the Flow's name, so an export shows whose Step it holds. */
    private Flow flow(String name) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        flow.setVersion(1);
        flow.setAutoStart(false);
        flow.setLogLevel(LogLevelType.OFF);
        flow.setCreated(Instant.now());
        flow.setLastModified(Instant.now());
        flow = flowRepository.save(flow);

        Step step = new Step();
        step.setStepType(StepType.ACTION);
        step.setComponentType("setbody");
        step.setOptions("expression=" + name + "&language=simple");
        flow.addStep(step);
        stepRepository.save(step);
        return flow;
    }
}
