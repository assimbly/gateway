package org.assimbly.gateway.config.database;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import liquibase.Contexts;
import liquibase.Liquibase;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.ClassLoaderResourceAccessor;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Runs only the changelog that turns the old Flow type into the editor type, on the few columns it uses. */
class FlowEditorTypeMigrationTest {

    private static final String CHANGELOG = "config/liquibase/changelog/20261214120000_renamed_flow_type_to_editor_type.xml";

    /** What a database stored that ran the editor type changeset before it was corrected. */
    private static final String OLD_CHECKSUM = "9:b4e0c2887149316a076813a69a87b956";

    private final String url = "jdbc:h2:mem:" + UUID.randomUUID();

    // The in-memory database lives as long as this connection is open
    private Connection connection;

    @BeforeEach
    void createOldTables() throws SQLException {
        connection = DriverManager.getConnection(url);
        execute("create table flow (id bigint primary key, type varchar(255))");
        execute("create table step (flow_id bigint, step_type varchar(255), component_type varchar(255))");
        execute("create table api_operation (handler_flow_id bigint)");
    }

    @AfterEach
    void closeConnection() throws SQLException {
        connection.close();
    }

    @ParameterizedTest
    @CsvSource(
        delimiter = '|',
        value = {
            "connector | SOURCE:file ACTION:mapper SINK:file ERROR:log            | mapper",
            "connector | SOURCE:file ACTION:Mapper SINK:file ERROR:log            | mapper",
            "connector | SOURCE:file ACTION:mapper SINK:file                      | mapper",
            "connector | SOURCE:file ACTION:mapper ERROR:log                      | visual",
            "connector | SOURCE:file ACTION:mapper ACTION:log SINK:file ERROR:log | visual",
            "connector | SOURCE:file ACTION:log SINK:file ERROR:log               | visual",
            "SCRIPT    | SOURCE:file ACTION:mapper SINK:file ERROR:log            | script",
            "route     | ''                                                       | route",
            "connector | ''                                                       | visual",
            "          | ''                                                       | visual",
        }
    )
    void theEditorTypeComesFromTheOldTypeAndTheSteps(String oldType, String steps, String editorType) throws Exception {
        insertFlow(oldType, steps);

        migrate();

        assertThat(query("select editor_type from flow")).isEqualTo(editorType);
    }

    @Test
    void aHandlerFlowIsAnApiFlow() throws Exception {
        insertFlow("connector", "SOURCE:direct ACTION:mapper SINK:log ERROR:log");
        execute("insert into api_operation values (1)");

        migrate();

        assertThat(query("select editor_type from flow")).isEqualTo("api");
    }

    @Test
    void theFlowHasNoRoleYet() throws Exception {
        insertFlow("connector", "");

        migrate();

        assertThat(query("select type from flow")).isNull();
    }

    @Test
    void aDatabaseThatRanTheOldChangesetIsAcceptedAndLeftAsItIs() throws Exception {
        insertFlow("connector", "SOURCE:file ACTION:mapper SINK:file ERROR:log");
        migrate();
        execute("update flow set editor_type = 'visual'");
        execute("update databasechangelog set md5sum = '" + OLD_CHECKSUM + "' where id = '20261214120000-2'");

        migrate();

        assertThat(query("select editor_type from flow")).isEqualTo("visual");
    }

    private void migrate() throws Exception {
        JdbcConnection own = new JdbcConnection(DriverManager.getConnection(url));
        try (Liquibase liquibase = new Liquibase(CHANGELOG, new ClassLoaderResourceAccessor(), own)) {
            liquibase.update(new Contexts());
        }
    }

    /** Adds Flow 1 with Steps written as {@code STEP_TYPE:component}, separated by spaces. */
    private void insertFlow(String oldType, String steps) throws SQLException {
        try (PreparedStatement flow = connection.prepareStatement("insert into flow values (1, ?)")) {
            flow.setString(1, oldType);
            flow.executeUpdate();
        }
        for (String step : steps.isEmpty() ? new String[0] : steps.split(" ")) {
            execute("insert into step values (1, '" + step.replace(":", "', '") + "')");
        }
    }

    private void execute(String sql) throws SQLException {
        try (Statement statement = connection.createStatement()) {
            statement.execute(sql);
        }
    }

    private String query(String sql) throws SQLException {
        try (Statement statement = connection.createStatement(); ResultSet result = statement.executeQuery(sql)) {
            assertThat(result.next()).isTrue();
            return result.getString(1);
        }
    }
}
