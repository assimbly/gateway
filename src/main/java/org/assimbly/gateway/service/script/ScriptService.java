package org.assimbly.gateway.service.script;

import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.Script;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.repository.ScriptRepository;
import org.assimbly.gateway.repository.StepRepository;
import org.assimbly.gateway.repository.StepRepository.ScriptUse;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.HandlerFlowDTO;
import org.assimbly.gateway.service.dto.ScriptDTO;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Scripts ({@link Script}) and their rules (docs/specs/scripts.md, ADR 0008). A Step uses a Script through
 * {@code scriptId} in its Options; the Flows with such a Step are the Script's Handler Flows.
 */
@Service
@Transactional
public class ScriptService {

    /** The languages a Script can have, as a code Step's Component names them. */
    public static final List<String> LANGUAGES = List.of(
        "simple",
        "groovy",
        "jactl",
        "javascript",
        "python",
        "xslt",
        "jslt",
        "jolt",
        "datasonnet"
    );

    /** The languages as the UI names them, which an imported Script without a Step name is named after. */
    private static final Map<String, String> LABELS = Map.of(
        "simple",
        "Simple",
        "groovy",
        "Groovy",
        "jactl",
        "Jactl",
        "javascript",
        "JavaScript",
        "python",
        "Python",
        "xslt",
        "XSLT",
        "jslt",
        "JSLT",
        "jolt",
        "JOLT",
        "datasonnet",
        "DataSonnet"
    );

    private static final String SCRIPT_ID = "scriptId=";

    private final ScriptRepository repository;
    private final StepRepository stepRepository;
    private final IntegrationRepository integrationRepository;

    public ScriptService(ScriptRepository repository, StepRepository stepRepository, IntegrationRepository integrationRepository) {
        this.repository = repository;
        this.stepRepository = stepRepository;
        this.integrationRepository = integrationRepository;
    }

    @Transactional(readOnly = true)
    public List<ScriptDTO> findAll() {
        Map<Long, Set<Long>> flows = flowsPerScript();
        return repository
            .findAllByOrderByNameAsc()
            .stream()
            .map(script -> toDto(script, flows.getOrDefault(script.getId(), Set.of()).size()))
            .toList();
    }

    @Transactional(readOnly = true)
    public Optional<ScriptDTO> findOne(Long id) {
        return repository.findById(id).map(script -> toDto(script, flowsUsing(id).size()));
    }

    /** The Handler Flows of a Script, by name; empty when there is no such Script. */
    @Transactional(readOnly = true)
    public Optional<List<HandlerFlowDTO>> handlerFlows(Long id) {
        return repository.existsById(id) ? Optional.of(flowsUsing(id)) : Optional.empty();
    }

    public ScriptDTO create(ScriptDTO dto) {
        String name = uniqueName(dto.name(), null);
        Script script = new Script();
        script.setIntegration(resolveIntegration(dto.integrationId()));
        script.setLanguage(language(dto.language()));
        applyFields(script, dto, name);
        return toDto(repository.save(script), 0);
    }

    public ScriptDTO update(Long id, ScriptDTO dto) {
        Script script = repository.findById(id).orElseThrow(() -> new ApiRuleException("Script not found: " + id));
        String name = uniqueName(dto.name(), id);
        String language = language(dto.language());
        List<HandlerFlowDTO> flows = flowsUsing(id);
        // The Steps on the canvas show the language, so a Script in use keeps it
        if (!language.equals(script.getLanguage()) && !flows.isEmpty()) {
            throw new ApiRuleException(
                "The language of \"" + script.getName() + "\" can't change while " + usedBy(flows) + ". Make a new Script instead."
            );
        }
        script.setLanguage(language);
        applyFields(script, dto, name);
        return toDto(repository.save(script), flows.size());
    }

    /**
     * The Script an imported code Step uses: the oldest one with this language and exactly this content, whatever its
     * name, so that importing a Flow again makes no copies. Otherwise a new one, named after the Step, or without a Step
     * name after the Flow and the language, with " 2", " 3", … added while another Script has that name.
     */
    public ScriptDTO findOrCreate(String language, String content, String stepName, String flowName, Long integrationId) {
        String lowerCase = language(language);
        Optional<Script> same = repository
            .findAllByLanguageOrderByIdAsc(lowerCase)
            .stream()
            .filter(script -> content.equals(script.getContent()))
            .findFirst();
        if (same.isPresent()) {
            return toDto(same.get(), flowsUsing(same.get().getId()).size());
        }
        String name = freeName(StringUtils.firstNonBlank(stepName, flowName + " " + LABELS.get(lowerCase)));
        return create(new ScriptDTO(null, name, null, lowerCase, content, null, 0, integrationId, null));
    }

    /** Deletes the Script; refused while a Flow uses it, and nothing happens when there is no such Script. */
    public void delete(Long id) {
        repository.findById(id).ifPresent(script -> {
            List<HandlerFlowDTO> flows = flowsUsing(id);
            if (!flows.isEmpty()) {
                throw new ApiRuleException(
                    "\"" + script.getName() + "\" can't be deleted while " + usedBy(flows) + ". Give those Steps another Script first."
                );
            }
            repository.delete(script);
        });
    }

    /**
     * The id of the Script that a Step's Options ({@code key=value&key=value}) name, or null when they name none or
     * the value is not an id. Only an {@code &} before the next {@code key=} starts an option, as ExportXML reads them.
     */
    public static Long scriptId(String options) {
        if (options == null || options.isBlank()) {
            return null;
        }
        for (String option : options.split("&(?=[^=&]+=)")) {
            if (option.startsWith(SCRIPT_ID)) {
                String value = option.substring(SCRIPT_ID.length()).trim();
                // At most 18 digits, so that it always fits in a long
                return value.length() <= 18 && StringUtils.isNumeric(value) ? Long.valueOf(value) : null;
            }
        }
        return null;
    }

    private Map<Long, Set<Long>> flowsPerScript() {
        Map<Long, Set<Long>> flows = new HashMap<>();
        for (ScriptUse use : stepRepository.findAllScriptUses()) {
            Long scriptId = scriptId(use.getOptions());
            if (scriptId != null) {
                flows.computeIfAbsent(scriptId, _ -> new HashSet<>()).add(use.getFlowId());
            }
        }
        return flows;
    }

    private List<HandlerFlowDTO> flowsUsing(Long id) {
        return stepRepository
            .findAllScriptUses()
            .stream()
            .filter(use -> id.equals(scriptId(use.getOptions())))
            .map(use -> new HandlerFlowDTO(use.getFlowId(), use.getFlowName(), use.getIntegrationId(), use.getIntegrationName()))
            .distinct()
            .sorted(
                Comparator.comparing(HandlerFlowDTO::name, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)).thenComparing(
                    HandlerFlowDTO::id
                )
            )
            .toList();
    }

    private static String usedBy(List<HandlerFlowDTO> flows) {
        String names = String.join(
            ", ",
            flows
                .stream()
                .map(flow -> "\"" + flow.name() + "\"")
                .toList()
        );
        return flows.size() == 1 ? "the Flow " + names + " uses it" : "the Flows " + names + " use it";
    }

    private void applyFields(Script script, ScriptDTO dto, String name) {
        script.setName(name);
        script.setDescription(dto.description());
        script.setContent(dto.content() != null ? dto.content() : "");
        script.setSampleInput(dto.sampleInput());
        script.setLastModifiedDate(Instant.now());
    }

    private String uniqueName(String value, Long ownId) {
        String name = required(value, "Give the Script a name.");
        repository
            .findByNameIgnoreCase(name)
            .filter(other -> !other.getId().equals(ownId))
            .ifPresent(other -> {
                throw new ApiRuleException("A Script named \"" + other.getName() + "\" already exists.");
            });
        return name;
    }

    /** The name, trimmed, with " 2", " 3", … added while another Script has it, ignoring case. */
    public String freeName(String value) {
        String name = value.trim();
        String candidate = name;
        for (int n = 2; repository.findByNameIgnoreCase(candidate).isPresent(); n++) {
            candidate = name + " " + n;
        }
        return candidate;
    }

    private static String language(String value) {
        String choose = "Choose one of: " + String.join(", ", LANGUAGES) + ".";
        String language = required(value, "Give the Script a language. " + choose).toLowerCase(Locale.ROOT);
        if (!LANGUAGES.contains(language)) {
            throw new ApiRuleException("\"" + value.trim() + "\" is not a language a Script can have. " + choose);
        }
        return language;
    }

    private Integration resolveIntegration(Long integrationId) {
        if (integrationId != null) {
            return integrationRepository.findById(integrationId).orElse(null);
        }
        return integrationRepository.findAll().stream().findFirst().orElse(null);
    }

    private static ScriptDTO toDto(Script script, int handlerFlowCount) {
        return new ScriptDTO(
            script.getId(),
            script.getName(),
            script.getDescription(),
            script.getLanguage(),
            script.getContent(),
            script.getSampleInput(),
            handlerFlowCount,
            script.getIntegration() != null ? script.getIntegration().getId() : null,
            script.getLastModifiedDate()
        );
    }

    private static String required(String value, String message) {
        if (value == null || value.isBlank()) {
            throw new ApiRuleException(message);
        }
        return value.trim();
    }
}
