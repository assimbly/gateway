package org.assimbly.gateway.jdbc;

import java.lang.reflect.InvocationTargetException;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Locale;
import org.assimbly.gateway.config.security.OutboundEgressPolicy;
import org.assimbly.gateway.jdbc.adapter.DatabaseAdapter;
import org.assimbly.gateway.jdbc.domain.ConnectionType;
import org.assimbly.gateway.jdbc.domain.JDBCConnection;
import org.assimbly.util.error.ValidationErrorMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Shared JDBC connection validation logic used by both the full and headless Gateway controllers.
 * Enforces {@link OutboundEgressPolicy}, sanitizes JDBC URL components, and pins resolved IPs when not using TLS.
 */
@Service
public class JdbcConnectionValidator {

    private static final Logger log = LoggerFactory.getLogger(JdbcConnectionValidator.class);

    @FunctionalInterface
    interface ConnectionOpener {
        Connection open(JDBCConnection jdbcConnection, DatabaseAdapter adapter) throws SQLException;
    }

    private final ValidationDecryptionService validationDecryptionService;
    private final OutboundEgressPolicy egressPolicy;
    private final ConnectionOpener connectionOpener;

    @Autowired
    public JdbcConnectionValidator(ValidationDecryptionService validationDecryptionService, OutboundEgressPolicy egressPolicy) {
        this(validationDecryptionService, egressPolicy, JDBCConnection::connect);
    }

    JdbcConnectionValidator(
        ValidationDecryptionService validationDecryptionService,
        OutboundEgressPolicy egressPolicy,
        ConnectionOpener connectionOpener
    ) {
        this.validationDecryptionService = validationDecryptionService;
        this.egressPolicy = egressPolicy;
        this.connectionOpener = connectionOpener;
    }

    public ValidationErrorMessage validate(
        String type,
        String userName,
        String host,
        String instance,
        String password,
        int port,
        boolean useSSL,
        String enabledTLSProtocols,
        String database
    ) {
        OutboundEgressPolicy.ResolvedTarget resolved;
        String safeDatabase;
        String safeInstance;
        String safeTlsProtocols;
        ConnectionType connectionType;
        try {
            if (type == null || type.isBlank()) {
                throw new IllegalArgumentException("Database type is missing");
            }
            connectionType = ConnectionType.valueOf(type.trim().toUpperCase(Locale.ROOT));
            resolved = egressPolicy.validateHostPort(host, port, OutboundEgressPolicy.JDBC_PORTS);
            safeDatabase = OutboundEgressPolicy.validateJdbcDatabase(database);
            safeInstance = OutboundEgressPolicy.validateJdbcInstance(instance);
            safeTlsProtocols = OutboundEgressPolicy.validateTlsProtocols(enabledTLSProtocols);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }

        String plainPassword;
        try {
            plainPassword = validationDecryptionService.decrypt(password, "pwd");
        } catch (IllegalStateException e) {
            return new ValidationErrorMessage(e.getMessage());
        }

        Connection connection = null;
        try {
            JDBCConnection jdbcConnection = JDBCConnection.builder()
                .setUsername(userName)
                .setPassword(plainPassword)
                .setHost(resolved.connectHost(useSSL))
                .setInstance(safeInstance)
                .setPort(resolved.port())
                .setSecure(useSSL)
                .setEnabledTLSProtocols(safeTlsProtocols)
                .setDatabase(safeDatabase)
                .build();

            DatabaseAdapter adapter = connectionType.getAdapter();
            connection = connectionOpener.open(jdbcConnection, adapter);
        } catch (
            SQLException
            | ClassNotFoundException
            | InstantiationException
            | IllegalAccessException
            | NoSuchMethodException
            | InvocationTargetException e
        ) {
            return new ValidationErrorMessage(e.getMessage());
        } finally {
            close(connection);
        }

        return null;
    }

    private void close(Connection connection) {
        if (connection == null) {
            return;
        }
        try {
            connection.close();
        } catch (SQLException e) {
            log.warn("Failed to close database connection", e);
        }
    }
}
