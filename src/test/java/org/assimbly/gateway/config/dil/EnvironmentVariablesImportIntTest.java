package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManager;
import java.util.List;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * Importing an Integration's export brings back the Gateway's Variables. The export writes the DIL on one line and
 * holds every Variable of the Gateway, wherever it belongs.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class EnvironmentVariablesImportIntTest {

    @Autowired
    private Export dilExport;

    @Autowired
    private Import dilImport;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private EnvironmentVariablesRepository environmentVariablesRepository;

    @Autowired
    private EntityManager entityManager;

    private Integration owner;
    private Integration target;

    @BeforeEach
    void createTwoIntegrationsAndAVariable() {
        owner = integration("default");
        target = integration("orders");
        EnvironmentVariables files = new EnvironmentVariables();
        files.setKey("files");
        files.setValue("/data/messages");
        files.setEncrypted(false);
        owner.addEnvironmentVariables(files);
        environmentVariablesRepository.save(files);
    }

    @Test
    void anExportOnOneLineImportsItsVariablesAndUpdatesTheOneWithTheSameKeyWhereItBelongs() throws Exception {
        String backup = dilExport.convertDBToConfiguration(target.getId(), "application/xml", false);
        assertThat(backup).contains("<environmentVariable><key>files</key>");
        variable("files").setValue("/changed");

        dilImport.convertConfigurationToDB(target.getId(), "application/xml", backup);

        assertThat(variables())
            .filteredOn(variable -> "files".equals(variable.getKey()))
            .hasSize(1);
        EnvironmentVariables files = variable("files");
        assertThat(files.getValue()).isEqualTo("/data/messages");
        assertThat(files.isEncrypted()).isFalse();
        assertThat(files.getIntegration().getId()).isEqualTo(owner.getId());
    }

    @Test
    void aNewVariableGoesToTheIntegrationImportedInto() throws Exception {
        String backup = dilExport
            .convertDBToConfiguration(target.getId(), "application/xml", false)
            .replace(
                "</environmentVariables>",
                "<environmentVariable><key>inbox</key><value>/data/in</value><encrypted>true</encrypted></environmentVariable></environmentVariables>"
            );

        dilImport.convertConfigurationToDB(target.getId(), "application/xml", backup);

        EnvironmentVariables inbox = variable("inbox");
        assertThat(inbox.getValue()).isEqualTo("/data/in");
        assertThat(inbox.isEncrypted()).isTrue();
        assertThat(inbox.getIntegration().getId()).isEqualTo(target.getId());
    }

    @Test
    void theIntegrationImportedIntoCanBeDeletedAfterwards() throws Exception {
        String backup = dilExport.convertDBToConfiguration(target.getId(), "application/xml", false);

        dilImport.convertConfigurationToDB(target.getId(), "application/xml", backup);
        integrationRepository.delete(integrationRepository.findById(target.getId()).orElseThrow());
        entityManager.flush();

        assertThat(integrationRepository.findById(target.getId())).isEmpty();
        assertThat(variables())
            .filteredOn(variable -> "files".equals(variable.getKey()))
            .hasSize(1);
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        integration.setType(GatewayType.FULL);
        integration.setStage(EnvironmentType.TEST);
        integration.setEnvironmentName("Dev1");
        integration.setDefaultFromComponentType("file");
        integration.setDefaultToComponentType("file");
        integration.setDefaultErrorComponentType("file");
        return integrationRepository.save(integration);
    }

    private List<EnvironmentVariables> variables() {
        entityManager.flush();
        return environmentVariablesRepository.findAll();
    }

    private EnvironmentVariables variable(String key) {
        return variables()
            .stream()
            .filter(variable -> key.equals(variable.getKey()))
            .findFirst()
            .orElseThrow();
    }
}
