package org.assimbly.gateway.jdbc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.util.concurrent.atomic.AtomicReference;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.config.security.OutboundEgressPolicy;
import org.assimbly.gateway.jdbc.domain.JDBCConnection;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class JdbcConnectionValidatorTest {

    private ValidationDecryptionService decryptionService;
    private ApplicationProperties properties;
    private InetAddress publicIp;

    @BeforeEach
    void setUp() throws Exception {
        decryptionService = new ValidationDecryptionService(() -> null);
        properties = new ApplicationProperties();
        publicIp = InetAddress.getByAddress("db.example.com", new byte[] { 93, (byte) 184, (byte) 216, 34 });
    }

    @Test
    void pinsResolvedIpWhenNotUsingTlsAndPreservesHostnameWhenUsingTls() {
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIp });
        AtomicReference<JDBCConnection> captured = new AtomicReference<>();

        JdbcConnectionValidator validator = new JdbcConnectionValidator(decryptionService, policy, (conn, adapter) -> {
            captured.set(conn);
            return null;
        });

        assertThat(validator.validate("mysql8", "u", "db.example.com", "", "secret", 3306, false, "", "orders")).isNull();
        assertThat(captured.get().getHost()).isEqualTo("93.184.216.34");
        assertThat(captured.get().getPort()).isEqualTo(3306);
        assertThat(captured.get().getDatabase()).isEqualTo("orders");

        assertThat(validator.validate("postgres", "u", "db.example.com", "", "secret", 5432, true, "TLSv1.3", "orders")).isNull();
        assertThat(captured.get().getHost()).isEqualTo("db.example.com");
        assertThat(captured.get().getEnabledTLSProtocols()).isEqualTo("TLSv1.3");
    }

    @Test
    void rejectsDisallowedHostPortAndInjectedParametersBeforeConnecting() throws Exception {
        InetAddress privateIp = InetAddress.getByName("10.0.0.5");
        OutboundEgressPolicy privatePolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { privateIp });
        JdbcConnectionValidator privateValidator = new JdbcConnectionValidator(decryptionService, privatePolicy, (conn, adapter) -> {
            throw new AssertionError("Connection must not be opened for disallowed targets");
        });

        assertThatThrownBy(() -> privateValidator.validate("mysql", "u", "db.internal", "", "p", 3306, false, "", "orders"))
            .isInstanceOf(ResponseStatusException.class)
            .extracting(ex -> ((ResponseStatusException) ex).getStatusCode())
            .isEqualTo(HttpStatus.BAD_REQUEST);

        OutboundEgressPolicy publicPolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIp });
        JdbcConnectionValidator publicValidator = new JdbcConnectionValidator(decryptionService, publicPolicy, (conn, adapter) -> {
            throw new AssertionError("Connection must not be opened for invalid parameters");
        });

        assertThatThrownBy(() -> publicValidator.validate("mysql", "u", "db.example.com", "", "p", 8080, false, "", "orders")).isInstanceOf(
            ResponseStatusException.class
        );
        assertThatThrownBy(() ->
            publicValidator.validate("mysql", "u", "db.example.com", "", "p", 3306, false, "", "orders?autoDeserialize=true")
        ).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() ->
            publicValidator.validate("sqlserver", "u", "db.example.com", "inst;encrypt=false", "p", 1433, false, "", "orders")
        ).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() ->
            publicValidator.validate("mysql", "u", "db.example.com", "", "p", 3306, true, "TLSv1.3&allowLoadLocalInfile=true", "orders")
        ).isInstanceOf(ResponseStatusException.class);
    }
}
