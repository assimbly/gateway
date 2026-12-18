package org.assimbly.gateway.service.script;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.util.List;
import java.util.Locale;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.domain.Flow;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.HandlerFlowDTO;
import org.assimbly.gateway.service.dto.ScriptDTO;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * The rules of a Script: a unique name, a known language, its Handler Flows read exactly from the Steps, and no
 * delete or language change while a Flow uses it (docs/specs/scripts.md, seam A).
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class ScriptServiceIntTest {

    @Autowired
    private ScriptService scriptService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private StepRepository stepRepository;

    @Test
    void aScriptIsCreatedAndReadBack() {
        Integration orders = integration("Orders");

        ScriptDTO created = scriptService.create(
            new ScriptDTO(null, "  Add a total ", "Sums the lines", "Groovy", null, "{\"lines\":[]}", 0, orders.getId(), null)
        );

        assertThat(created.id()).isNotNull();
        assertThat(created.name()).isEqualTo("Add a total");
        assertThat(created.language()).as("stored in lower case").isEqualTo("groovy");
        assertThat(created.content()).as("no content is stored as empty").isEmpty();
        assertThat(created.sampleInput()).isEqualTo("{\"lines\":[]}");
        assertThat(created.integrationId()).isEqualTo(orders.getId());
        assertThat(created.lastModifiedDate()).isNotNull();
        assertThat(scriptService.findOne(created.id())).contains(created);
    }

    @Test
    void aNameIsRequiredAndUniqueInAnyCase() {
        ScriptDTO total = script("Add a total", "groovy");
        ScriptDTO tax = script("Add tax", "groovy");

        assertThatThrownBy(() -> scriptService.create(dto(" ", "groovy", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Give the Script a name.");
        assertThatThrownBy(() -> scriptService.create(dto("add A TOTAL ", "groovy", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A Script named \"Add a total\" already exists.");
        assertThatThrownBy(() -> scriptService.update(tax.id(), dto("ADD A TOTAL", "groovy", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("A Script named \"Add a total\" already exists.");

        assertThat(scriptService.update(total.id(), dto("add a total", "groovy", "")).name())
            .as("a Script may change the case of its own name")
            .isEqualTo("add a total");
    }

    @Test
    void aLanguageIsRequiredAndKnown() {
        String choose = "Choose one of: simple, groovy, jactl, javascript, python, xslt, jslt, jolt, datasonnet.";

        assertThatThrownBy(() -> scriptService.create(dto("Add a total", "cobol", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("\"cobol\" is not a language a Script can have. " + choose);
        assertThatThrownBy(() -> scriptService.create(dto("Add a total", null, "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Give the Script a language. " + choose);

        for (String language : ScriptService.LANGUAGES) {
            assertThat(script("In " + language, language.toUpperCase(Locale.ROOT)).language()).isEqualTo(language);
        }
    }

    @Test
    void theScriptIdIsReadExactlyFromTheOptions() {
        assertThat(ScriptService.scriptId("scriptId=1")).isEqualTo(1L);
        assertThat(ScriptService.scriptId("scriptId=12")).isEqualTo(12L);
        assertThat(ScriptService.scriptId("a=b&scriptId=7")).isEqualTo(7L);
        assertThat(ScriptService.scriptId("expression=a&b&scriptId=4")).as("a value may hold an &").isEqualTo(4L);
        assertThat(ScriptService.scriptId("myscriptId=1")).isNull();
        assertThat(ScriptService.scriptId("scriptId=x")).isNull();
        assertThat(ScriptService.scriptId("scriptId=")).isNull();
        assertThat(ScriptService.scriptId("scriptId=99999999999999999999")).isNull();
        assertThat(ScriptService.scriptId(null)).isNull();
        assertThat(ScriptService.scriptId(" ")).isNull();
    }

    @Test
    void theHandlerFlowsAreTheFlowsWithAStepUsingTheScriptByName() {
        Integration orders = integration("Orders");
        ScriptDTO total = script("Add a total", "groovy");
        ScriptDTO tax = script("Add tax", "groovy");
        Flow send = flow(orders, "Send invoices");
        Flow receive = flow(orders, "Receive orders");
        step(send, "scriptId=" + total.id());
        step(receive, "level=INFO&scriptId=" + total.id());
        step(receive, "scriptId=" + total.id());
        step(flow(orders, "Archive"), "scriptId=" + tax.id());
        // A naive "contains" would take these for the Script's Steps
        step(flow(orders, "Longer id"), "scriptId=" + total.id() + "0");
        step(flow(orders, "Other option"), "myscriptId=" + total.id());

        assertThat(scriptService.handlerFlows(total.id())).contains(
            List.of(
                new HandlerFlowDTO(receive.getId(), "Receive orders", orders.getId(), "Orders"),
                new HandlerFlowDTO(send.getId(), "Send invoices", orders.getId(), "Orders")
            )
        );
        assertThat(scriptService.handlerFlows(-1L)).as("an unknown Script").isEmpty();
    }

    @Test
    void eachScriptCountsItsHandlerFlows() {
        Integration orders = integration("Orders");
        ScriptDTO total = script("Add a total", "groovy");
        ScriptDTO tax = script("Add tax", "python");
        script("Unused", "jslt");
        Flow receive = flow(orders, "Receive orders");
        step(receive, "scriptId=" + total.id());
        step(receive, "scriptId=" + total.id());
        step(flow(orders, "Send invoices"), "scriptId=" + total.id());
        step(receive, "scriptId=" + tax.id());

        assertThat(scriptService.findAll())
            .extracting(ScriptDTO::name, ScriptDTO::handlerFlowCount)
            .contains(tuple("Add a total", 2), tuple("Add tax", 1), tuple("Unused", 0));
        assertThat(scriptService.findOne(total.id()).orElseThrow().handlerFlowCount()).isEqualTo(2);
    }

    @Test
    void aScriptInUseIsNotDeletedUntilItsStepIsGone() {
        ScriptDTO total = script("Add a total", "groovy");
        Step step = step(flow(integration("Orders"), "Receive orders"), "scriptId=" + total.id());

        assertThatThrownBy(() -> scriptService.delete(total.id()))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(
                "\"Add a total\" can't be deleted while the Flow \"Receive orders\" uses it. Give those Steps another Script first."
            );

        stepRepository.delete(step);
        stepRepository.flush();
        scriptService.delete(total.id());

        assertThat(scriptService.findOne(total.id())).isEmpty();
        scriptService.delete(total.id());
    }

    @Test
    void aScriptInUseKeepsItsLanguageButMayChangeTheRest() {
        Integration orders = integration("Orders");
        ScriptDTO total = script("Add a total", "groovy");
        step(flow(orders, "Receive orders"), "scriptId=" + total.id());
        step(flow(orders, "Send invoices"), "scriptId=" + total.id());

        assertThatThrownBy(() -> scriptService.update(total.id(), dto("Add a total", "python", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage(
                "The language of \"Add a total\" can't change while the Flows \"Receive orders\", \"Send invoices\" use it. Make a new Script instead."
            );

        ScriptDTO changed = scriptService.update(total.id(), dto("Sum the lines", "Groovy", "body.lines.sum()"));
        assertThat(changed.name()).isEqualTo("Sum the lines");
        assertThat(changed.content()).isEqualTo("body.lines.sum()");
        assertThat(changed.handlerFlowCount()).isEqualTo(2);

        ScriptDTO unused = script("Unused", "groovy");
        assertThat(scriptService.update(unused.id(), dto("Unused", "python", "")).language())
            .as("a Script no Flow uses may change its language")
            .isEqualTo("python");
    }

    @Test
    void anUnknownScriptIsNotUpdated() {
        assertThatThrownBy(() -> scriptService.update(-1L, dto("Add a total", "groovy", "")))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Script not found: -1");
    }

    private ScriptDTO script(String name, String language) {
        return scriptService.create(dto(name, language, "body"));
    }

    private static ScriptDTO dto(String name, String language, String content) {
        return new ScriptDTO(null, name, null, language, content, null, 0, null, null);
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }

    private Flow flow(Integration integration, String name) {
        Flow flow = new Flow();
        flow.setName(name);
        flow.setEditorType("visual");
        flow.setIntegration(integration);
        return flowRepository.save(flow);
    }

    // Not added to the Flow's Steps, as saving it changes its hash code; the Script rules read the Steps by query
    private Step step(Flow flow, String options) {
        Step step = new Step();
        step.setStepType(StepType.ACTION);
        step.setComponentType("groovy");
        step.setOptions(options);
        step.setFlow(flow);
        return stepRepository.saveAndFlush(step);
    }
}
