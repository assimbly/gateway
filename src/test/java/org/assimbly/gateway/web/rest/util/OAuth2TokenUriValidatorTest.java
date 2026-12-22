package org.assimbly.gateway.web.rest.util;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class OAuth2TokenUriValidatorTest {

    @Test
    void allowsPublicHttpsEndpoint() throws Exception {
        InetAddress publicIp = InetAddress.getByAddress("oauth2.googleapis.com", new byte[] { (byte) 142, (byte) 250, 74, 10 });

        URI validated = OAuth2TokenUriValidator.validate("https://oauth2.googleapis.com/token", List.of(), host -> new InetAddress[] {
            publicIp,
        });

        assertThat(validated).hasToString("https://oauth2.googleapis.com/token");
    }

    @ParameterizedTest
    @ValueSource(
        strings = {
            "",
            "   ",
            "http://oauth2.googleapis.com/token",
            "file:///etc/passwd",
            "ftp://oauth2.googleapis.com/token",
            "https://user:pass@oauth2.googleapis.com/token",
            "https://oauth2.googleapis.com@169.254.169.254/latest/meta-data/",
            "https:///missing-host",
            "not a uri",
        }
    )
    void rejectsInvalidSchemeOrStructure(String uri) throws Exception {
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { 8, 8, 8, 8 });

        assertThatThrownBy(() -> OAuth2TokenUriValidator.validate(uri, List.of(), host -> new InetAddress[] { publicIp })).isInstanceOf(
            IllegalArgumentException.class
        );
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
        }
    )
    void rejectsInternalAndReservedAddresses(String ipLiteral) throws Exception {
        InetAddress resolved = InetAddress.getByName(ipLiteral);

        assertThatThrownBy(() ->
            OAuth2TokenUriValidator.validate("https://idp.example.com/oauth/token", List.of(), host -> new InetAddress[] { resolved })
        ).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsWhenAnyResolvedAddressIsDisallowed() throws Exception {
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { 93, (byte) 184, (byte) 216, 34 });
        InetAddress privateIp = InetAddress.getByAddress(new byte[] { 10, 0, 0, 5 });

        assertThatThrownBy(() ->
            OAuth2TokenUriValidator.validate("https://idp.example.com/oauth/token", List.of(), host -> new InetAddress[] {
                publicIp,
                privateIp,
            })
        ).isInstanceOf(IllegalArgumentException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = { "10.0.0.5", "172.16.0.1", "192.168.1.10", "fd12:3456:789a::1" })
    void allowsInternalAddressOfAllowListedHost(String ipLiteral) throws Exception {
        InetAddress resolved = InetAddress.getByName(ipLiteral);

        for (String allowed : List.of("keycloak.corp.example", "*.corp.example")) {
            assertThat(
                OAuth2TokenUriValidator.validate("https://keycloak.corp.example/token", List.of(allowed), host -> new InetAddress[] {
                    resolved,
                })
            ).hasHost("keycloak.corp.example");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = { "169.254.169.254", "fe80::1", "0.0.0.0", "224.0.0.1" })
    void rejectsLinkLocalWildcardAndMulticastAddressOfAllowListedHost(String ipLiteral) throws Exception {
        InetAddress resolved = InetAddress.getByName(ipLiteral);
        List<String> allowList = List.of("keycloak.corp.example");

        assertThatThrownBy(() ->
            OAuth2TokenUriValidator.validate("https://keycloak.corp.example/token", allowList, host -> new InetAddress[] { resolved })
        ).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void requiresHttpsForAllowListedHost() throws Exception {
        InetAddress internalIp = InetAddress.getByName("10.0.0.5");
        List<String> allowList = List.of("keycloak.corp.example");

        assertThatThrownBy(() ->
            OAuth2TokenUriValidator.validate("http://keycloak.corp.example/token", allowList, host -> new InetAddress[] { internalIp })
        ).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void rejectsUnresolvableHosts() {
        assertThatThrownBy(() ->
            OAuth2TokenUriValidator.validate("https://unknown.invalid/oauth/token", List.of(), host -> {
                throw new UnknownHostException(host);
            })
        ).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void enforcesConfiguredAllowedHostsWithExactAndWildcardRules() throws Exception {
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { 93, (byte) 184, (byte) 216, 34 });
        List<String> allowList = List.of("oauth2.googleapis.com", "*.okta.com");

        assertThat(
            OAuth2TokenUriValidator.validate("https://oauth2.googleapis.com/token", allowList, host -> new InetAddress[] { publicIp })
        ).hasHost("oauth2.googleapis.com");

        assertThat(
            OAuth2TokenUriValidator.validate("https://acme.okta.com/oauth2/v1/token", allowList, host -> new InetAddress[] { publicIp })
        ).hasHost("acme.okta.com");

        for (String blocked : List.of(
            "https://okta.com/oauth2/v1/token",
            "https://evil-okta.com/oauth2/v1/token",
            "https://unlisted.example.com/token"
        )) {
            assertThatThrownBy(() -> OAuth2TokenUriValidator.validate(blocked, allowList, host -> new InetAddress[] { publicIp }))
                .as("URI '%s' should not match allow-list", blocked)
                .isInstanceOf(IllegalArgumentException.class);
        }
    }
}
