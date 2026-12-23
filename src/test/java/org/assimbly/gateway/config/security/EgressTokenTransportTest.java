package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.google.api.client.http.GenericUrl;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.auth.oauth2.ServiceAccountCredentials;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.util.ArrayList;
import java.util.List;
import org.assimbly.gateway.config.ApplicationProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class EgressTokenTransportTest {

    private static final String TOKEN_URI = "https://oauth2.example.com/token";

    private final List<String> opened = new ArrayList<>();
    private OutboundEgressPolicy policy;
    private HttpServer server;

    @BeforeEach
    void setUp() throws Exception {
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { 93, (byte) 184, (byte) 216, 34 });
        policy = new OutboundEgressPolicy(new ApplicationProperties(), host -> new InetAddress[] {
            host.endsWith(".example.com") ? publicIp : InetAddress.getByName("169.254.169.254"),
        });
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.start();
    }

    @AfterEach
    void stopServer() {
        server.stop(0);
    }

    @Test
    void requestsATokenAtAnAllowedAddress() throws Exception {
        byte[] token = "{\"access_token\":\"abc\",\"token_type\":\"Bearer\",\"expires_in\":3600}".getBytes(StandardCharsets.UTF_8);
        server.createContext("/", exchange -> {
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, token.length);
            exchange.getResponseBody().write(token);
            exchange.close();
        });

        assertThat(credentials().refreshAccessToken().getTokenValue()).isEqualTo("abc");
        assertThat(opened).containsExactly(TOKEN_URI);
    }

    @Test
    void doesNotFollowARedirectToADisallowedAddress() throws Exception {
        for (String location : List.of("https://metadata.internal/token", "http://oauth2.example.com/token")) {
            opened.clear();
            server.createContext("/", exchange -> {
                exchange.getResponseHeaders().add("Location", location);
                exchange.sendResponseHeaders(307, -1);
                exchange.close();
            });

            assertThatThrownBy(() -> credentials().refreshAccessToken()).isInstanceOf(IOException.class);
            assertThat(opened).isNotEmpty().containsOnly(TOKEN_URI);
            server.removeContext("/");
        }
    }

    @Test
    void refusesADisallowedAddress() {
        EgressTokenTransport transport = new EgressTokenTransport(policy, this::openLocally);

        for (String address : List.of("https://metadata.internal/token", "http://oauth2.example.com/token")) {
            assertThatThrownBy(() ->
                transport.create().createRequestFactory().buildGetRequest(new GenericUrl(address)).execute()
            ).hasMessageContaining("Token address is not allowed");
        }
        assertThat(opened).isEmpty();
    }

    /** Set up like the mail endpoint does, with a scope and a user. */
    private GoogleCredentials credentials() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        PrivateKey key = generator.generateKeyPair().getPrivate();
        return ServiceAccountCredentials.newBuilder()
            .setClientEmail("service@example.com")
            .setPrivateKeyId("key")
            .setPrivateKey(key)
            .setTokenServerUri(URI.create(TOKEN_URI))
            .setHttpTransportFactory(new EgressTokenTransport(policy, this::openLocally))
            .build()
            .createScoped("mail")
            .createDelegated("user@example.com");
    }

    /** The checked address, answered by the local server. */
    private HttpURLConnection openLocally(URL url) throws IOException {
        opened.add(url.toString());
        URI local = URI.create("http://" + server.getAddress().getAddress().getHostAddress() + ":" + server.getAddress().getPort() + "/");
        return (HttpURLConnection) local.toURL().openConnection();
    }
}
