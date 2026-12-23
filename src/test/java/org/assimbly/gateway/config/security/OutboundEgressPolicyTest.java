package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Set;
import org.assimbly.gateway.config.ApplicationProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class OutboundEgressPolicyTest {

    private ApplicationProperties properties;
    private InetAddress publicIpv4;

    @BeforeEach
    void setUp() throws Exception {
        properties = new ApplicationProperties();
        publicIpv4 = InetAddress.getByAddress("api.example.com", new byte[] { 93, (byte) 184, (byte) 216, 34 });
    }

    @Test
    void allowsPublicHttpsUrlAndPinsResolvedAddress() {
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4 });

        OutboundEgressPolicy.ResolvedTarget target = policy.validateUri(
            "https://api.example.com/health",
            Set.of("http", "https"),
            OutboundEgressPolicy.HTTP_PORTS
        );

        assertThat(target.host()).isEqualTo("api.example.com");
        assertThat(target.port()).isEqualTo(443);
        assertThat(target.pinnedAddress()).isEqualTo(publicIpv4);
        assertThat(target.connectHost(false)).isEqualTo("93.184.216.34");
        assertThat(target.connectHost(true)).isEqualTo("api.example.com");
    }

    @ParameterizedTest
    @ValueSource(
        strings = {
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.1.10",
            "198.18.0.1",
            "224.0.0.1",
            "255.255.255.255",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "fd12:3456:789a::1",
            "ff02::1",
            "::ffff:169.254.169.254",
            "64:ff9b::10.0.0.1",
            "2001:0:a00:1::1",
        }
    )
    void blocksPrivateLoopbackMetadataAndReservedAddressesByDefault(String ipLiteral) throws Exception {
        InetAddress resolved = InetAddress.getByName(ipLiteral);
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { resolved });

        assertThatThrownBy(() -> policy.validateHostPort("db.example.com", 5432, OutboundEgressPolicy.JDBC_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @Test
    void allowPrivateAddressesPermitsRfc1918ButStillBlocksMetadataAndLinkLocal() throws Exception {
        properties.getSecurity().getEgress().setAllowPrivateAddresses(true);
        InetAddress rfc1918 = InetAddress.getByName("10.0.0.15");
        InetAddress metadata = InetAddress.getByName("169.254.169.254");
        InetAddress ipv6LinkLocal = InetAddress.getByName("fe80::1");

        OutboundEgressPolicy privatePolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { rfc1918 });
        assertThat(privatePolicy.validateHostPort("internal-db.corp", 5432, OutboundEgressPolicy.JDBC_PORTS).pinnedHostLiteral()).isEqualTo(
            "10.0.0.15"
        );

        OutboundEgressPolicy metadataPolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { metadata });
        assertThatThrownBy(() -> metadataPolicy.validateHostPort("metadata.internal", 80, OutboundEgressPolicy.HTTP_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );

        OutboundEgressPolicy linkLocalPolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { ipv6LinkLocal });
        assertThatThrownBy(() -> linkLocalPolicy.validateHostPort("fe80::1", 443, OutboundEgressPolicy.HTTPS_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @ParameterizedTest
    @ValueSource(strings = { "127.0.0.1", "::1" })
    void allowPrivateAddressesPermitsLoopbackOnIpv4AndIpv6(String loopback) throws Exception {
        properties.getSecurity().getEgress().setAllowPrivateAddresses(true);
        InetAddress address = InetAddress.getByName(loopback);
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { address });

        assertThat(policy.validateHostPort("localhost", 5432, OutboundEgressPolicy.JDBC_PORTS).pinnedAddress()).isEqualTo(address);
    }

    @Test
    void blocksWhenAnyResolvedAddressIsDisallowed() throws Exception {
        InetAddress privateIp = InetAddress.getByName("10.0.0.5");
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4, privateIp });

        assertThatThrownBy(() -> policy.validateHostPort("dual.example.com", 443, OutboundEgressPolicy.HTTPS_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @Test
    void enforcesStandardPortsAndSupportsConfiguredExtraPorts() {
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4 });

        assertThatThrownBy(() -> policy.validateHostPort("api.example.com", 2375, OutboundEgressPolicy.CONNECTION_TEST_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
        assertThatThrownBy(() -> policy.validateHostPort("db.example.com", 8080, OutboundEgressPolicy.JDBC_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );

        assertThat(policy.validateUri("http://api.example.com:8080", Set.of("http"), OutboundEgressPolicy.HTTP_PORTS).port()).isEqualTo(
            8080
        );
        assertThat(policy.validateDomainSpec("api.example.com:8443", OutboundEgressPolicy.HTTPS_PORTS).port()).isEqualTo(8443);

        for (int port : List.of(25, 389, 636, 1883, 8883, 27017, 61616)) {
            assertThat(policy.validateHostPort("api.example.com", port, OutboundEgressPolicy.CONNECTION_TEST_PORTS).port()).isEqualTo(port);
        }

        properties.getSecurity().getEgress().setAllowedPorts(List.of(15432));
        assertThat(policy.validateHostPort("db.example.com", 15432, OutboundEgressPolicy.JDBC_PORTS).port()).isEqualTo(15432);
    }

    @Test
    void enforcesConfiguredAllowedHostsWithExactAndWildcardPatterns() {
        properties.getSecurity().getEgress().setAllowedHosts(List.of("api.example.com", "*.trusted.org"));
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4 });

        assertThat(policy.validateHostPort("api.example.com", 443, OutboundEgressPolicy.HTTPS_PORTS).host()).isEqualTo("api.example.com");
        assertThat(policy.validateHostPort("db.trusted.org", 5432, OutboundEgressPolicy.JDBC_PORTS).host()).isEqualTo("db.trusted.org");

        for (String blocked : List.of("trusted.org", "evil-trusted.org", "other.example.net")) {
            assertThatThrownBy(() -> policy.validateHostPort(blocked, 443, OutboundEgressPolicy.HTTPS_PORTS))
                .as("host '%s' should not match allow-list", blocked)
                .isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void allowListedHostsMayHaveAPrivateAddressButNotALinkLocalOne() throws Exception {
        properties.getSecurity().getEgress().setAllowedHosts(List.of("db.internal"));
        InetAddress privateIp = InetAddress.getByName("10.0.0.15");
        InetAddress metadataIp = InetAddress.getByName("169.254.169.254");

        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { privateIp });
        assertThat(policy.validateHostPort("db.internal", 5432, OutboundEgressPolicy.JDBC_PORTS).pinnedAddress()).isEqualTo(privateIp);
        assertThatThrownBy(() -> policy.validateHostPort("other.internal", 5432, OutboundEgressPolicy.JDBC_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );

        OutboundEgressPolicy metadataPolicy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { metadataIp });
        assertThatThrownBy(() -> metadataPolicy.validateHostPort("db.internal", 5432, OutboundEgressPolicy.JDBC_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @Test
    void allowListedHostsMayHaveALoopbackAddressOnlyWithPrivateAddressesAllowed() throws Exception {
        properties.getSecurity().getEgress().setAllowedHosts(List.of("db.internal", "*.example.com"));

        for (String loopback : List.of("127.0.0.1", "127.8.8.8", "::1", "::ffff:127.0.0.1")) {
            InetAddress address = InetAddress.getByName(loopback);
            OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4, address });
            for (String host : List.of("db.internal", "local.example.com")) {
                properties.getSecurity().getEgress().setAllowPrivateAddresses(false);
                assertThatThrownBy(() -> policy.validateHostPort(host, 5432, OutboundEgressPolicy.JDBC_PORTS))
                    .as("%s on %s", host, loopback)
                    .isInstanceOf(IllegalArgumentException.class);

                properties.getSecurity().getEgress().setAllowPrivateAddresses(true);
                assertThat(policy.validateHostPort(host, 5432, OutboundEgressPolicy.JDBC_PORTS).host()).isEqualTo(host);
            }
        }
    }

    @Test
    void rejectsDisallowedSchemesUserInfoAndUnresolvableHosts() {
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4 });

        assertThatThrownBy(() ->
            policy.validateUri("file:///etc/passwd", Set.of("http", "https"), OutboundEgressPolicy.HTTP_PORTS)
        ).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() ->
            policy.validateUri("http://api.example.com", Set.of("https"), OutboundEgressPolicy.HTTPS_PORTS)
        ).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() ->
            policy.validateUri("https://user:pass@api.example.com/path", Set.of("https"), OutboundEgressPolicy.HTTPS_PORTS)
        ).isInstanceOf(IllegalArgumentException.class);

        OutboundEgressPolicy failingDns = new OutboundEgressPolicy(properties, host -> {
            throw new UnknownHostException(host);
        });
        assertThatThrownBy(() -> failingDns.validateHostPort("nonexistent.invalid", 443, OutboundEgressPolicy.HTTPS_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @Test
    void validatesDomainSpecAndRejectsSchemesOrPaths() {
        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> new InetAddress[] { publicIpv4 });

        OutboundEgressPolicy.ResolvedTarget target = policy.validateDomainSpec("api.example.com:443", OutboundEgressPolicy.HTTPS_PORTS);
        assertThat(target.host()).isEqualTo("api.example.com");
        assertThat(target.port()).isEqualTo(443);

        assertThatThrownBy(() -> policy.validateDomainSpec("https://api.example.com", OutboundEgressPolicy.HTTPS_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
        assertThatThrownBy(() -> policy.validateDomainSpec("api.example.com/path", OutboundEgressPolicy.HTTPS_PORTS)).isInstanceOf(
            IllegalArgumentException.class
        );
    }

    @Test
    void validatesJdbcIdentifiersAndTlsProtocols() {
        assertThat(OutboundEgressPolicy.validateJdbcDatabase("orders_prod")).isEqualTo("orders_prod");
        assertThat(OutboundEgressPolicy.validateJdbcDatabase(" ")).isEmpty();
        assertThat(OutboundEgressPolicy.validateJdbcInstance("SQLEXPRESS")).isEqualTo("SQLEXPRESS");
        assertThat(OutboundEgressPolicy.validateTlsProtocols("TLSv1.2, TLSv1.3")).isEqualTo("TLSv1.2,TLSv1.3");

        for (String injectedDb : List.of("db?autoDeserialize=true", "db;encrypt=false", "db/other", "db#frag")) {
            assertThatThrownBy(() -> OutboundEgressPolicy.validateJdbcDatabase(injectedDb)).isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> OutboundEgressPolicy.validateJdbcInstance("inst;evil=1")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> OutboundEgressPolicy.validateTlsProtocols("TLSv1.3&autoDeserialize=true")).isInstanceOf(
            IllegalArgumentException.class
        );
    }
}
