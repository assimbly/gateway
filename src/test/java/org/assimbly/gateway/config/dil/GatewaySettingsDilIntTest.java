package org.assimbly.gateway.config.dil;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.exporting.Export;
import org.assimbly.gateway.config.importing.Import;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.assimbly.gateway.domain.Integration;
import org.assimbly.gateway.domain.enumeration.ConnectorType;
import org.assimbly.gateway.domain.enumeration.EnvironmentType;
import org.assimbly.gateway.domain.enumeration.GatewayType;
import org.assimbly.gateway.repository.EnvironmentVariablesRepository;
import org.assimbly.gateway.repository.FlowRepository;
import org.assimbly.gateway.repository.IntegrationRepository;
import org.assimbly.gateway.service.IntegrationService;
import org.assimbly.gateway.service.api.ApiRuleException;
import org.assimbly.gateway.service.dto.GatewaySettingsDTO;
import org.assimbly.gateway.service.dto.IntegrationDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

/**
 * The Gateway settings in an Integration's export hold for the whole Gateway, so an import takes them over only when
 * there is no other Integration.
 */
@SpringBootTest(classes = GatewayApp.class)
@Transactional
class GatewaySettingsDilIntTest {

    private static final GatewaySettingsDTO IN_THE_FILE = new GatewaySettingsDTO(
        GatewayType.BROKER,
        EnvironmentType.TEST,
        "Test1",
        null,
        "sftp",
        "kafka",
        "log"
    );

    private static final GatewaySettingsDTO OF_THE_GATEWAY = new GatewaySettingsDTO(
        GatewayType.FULL,
        EnvironmentType.PRODUCTION,
        "Prod1",
        ConnectorType.CAMEL,
        "file",
        "http",
        "file"
    );

    @Autowired
    private Export dilExport;

    @Autowired
    private Import dilImport;

    @Autowired
    private IntegrationService integrationService;

    @Autowired
    private IntegrationRepository integrationRepository;

    @Autowired
    private FlowRepository flowRepository;

    @Autowired
    private EnvironmentVariablesRepository environmentVariablesRepository;

    private Integration orders;

    @BeforeEach
    void createTheOnlyIntegration() {
        flowRepository.deleteAll();
        integrationRepository.deleteAll();
        orders = integration("Orders");
    }

    @Test
    void anImportIntoTheOnlyIntegrationTakesTheSettingsOfTheFile() throws Exception {
        String backup = backupThenChangeTheSettings();

        importInto(orders.getId(), backup);

        assertThat(orders.getType()).isEqualTo(GatewayType.BROKER);
        assertThat(orders.getStage()).isEqualTo(EnvironmentType.TEST);
        assertThat(orders.getEnvironmentName()).isEqualTo("Test1");
        assertThat(orders.getConnectorType()).as("a file doesn't have it").isEqualTo(ConnectorType.CAMEL);
        assertThat(orders.getDefaultFromComponentType()).isEqualTo("sftp");
        assertThat(orders.getDefaultToComponentType()).isEqualTo("kafka");
        assertThat(orders.getDefaultErrorComponentType()).isEqualTo("log");
    }

    @Test
    void anImportBesideAnotherIntegrationLeavesTheSettingsAlone() throws Exception {
        Integration invoices = integration("Invoices");
        String backup = backupThenChangeTheSettings();
        orders.setName("Changed");

        importInto(orders.getId(), backup);

        assertThat(orders.getName()).as("the rest of the file is imported").isEqualTo("Orders");
        assertHasTheSettingsOfTheGateway(orders);
        assertHasTheSettingsOfTheGateway(invoices);
    }

    @Test
    void settingsThatAreNotUsedDoNotStopAnImport() throws Exception {
        integration("Invoices");
        String backup = backupThenChangeTheSettings();
        assertThat(backup).contains("<stage>TEST</stage>");

        importInto(orders.getId(), backup.replace("<stage>TEST</stage>", ""));

        assertHasTheSettingsOfTheGateway(orders);
    }

    @Test
    void anImportIntoAnIntegrationThatDoesNotExistIsRefused() throws Exception {
        EnvironmentVariables inbox = new EnvironmentVariables();
        inbox.setKey("inbox");
        inbox.setValue("/data/in");
        inbox.setEncrypted(false);
        orders.addEnvironmentVariables(inbox);
        environmentVariablesRepository.save(inbox);
        // a Variable the Gateway doesn't have yet
        String backup = backupThenChangeTheSettings().replace("<key>inbox</key>", "<key>outbox</key>");
        assertThat(backup).contains("<key>outbox</key>");

        assertThatThrownBy(() -> importInto(987654321L, backup))
            .isInstanceOf(ApiRuleException.class)
            .hasMessage("Integration 987654321 doesn't exist.");

        assertThat(integrationRepository.findAll()).containsExactly(orders);
        assertThat(environmentVariablesRepository.findAll()).noneMatch(variable -> "outbox".equals(variable.getKey()));
    }

    @Test
    void anIntegrationUpdatedWithoutSettingsIsStillExported() throws Exception {
        integrationService.saveGatewaySettings(OF_THE_GATEWAY);
        IntegrationDTO update = new IntegrationDTO();
        update.setId(orders.getId());
        update.setName("Order processing");

        integrationService.save(update);

        assertThat(dilExport.convertDBToConfiguration(orders.getId(), "application/xml", false)).contains(
            "<name>Order processing</name>",
            "<type>FULL</type>",
            "<stage>PRODUCTION</stage>"
        );
    }

    private String backupThenChangeTheSettings() throws Exception {
        integrationService.saveGatewaySettings(IN_THE_FILE);
        String backup = dilExport.convertDBToConfiguration(orders.getId(), "application/xml", false);
        integrationService.saveGatewaySettings(OF_THE_GATEWAY);
        return backup;
    }

    private void importInto(Long integrationId, String backup) throws Exception {
        dilImport.convertConfigurationToDB(integrationId, "application/xml", backup);
    }

    private static void assertHasTheSettingsOfTheGateway(Integration integration) {
        assertThat(integration.getType()).isEqualTo(OF_THE_GATEWAY.type());
        assertThat(integration.getStage()).isEqualTo(OF_THE_GATEWAY.stage());
        assertThat(integration.getEnvironmentName()).isEqualTo(OF_THE_GATEWAY.environmentName());
        assertThat(integration.getConnectorType()).isEqualTo(OF_THE_GATEWAY.connectorType());
        assertThat(integration.getDefaultFromComponentType()).isEqualTo(OF_THE_GATEWAY.defaultFromComponentType());
        assertThat(integration.getDefaultToComponentType()).isEqualTo(OF_THE_GATEWAY.defaultToComponentType());
        assertThat(integration.getDefaultErrorComponentType()).isEqualTo(OF_THE_GATEWAY.defaultErrorComponentType());
    }

    private Integration integration(String name) {
        Integration integration = new Integration();
        integration.setName(name);
        return integrationRepository.save(integration);
    }
}
