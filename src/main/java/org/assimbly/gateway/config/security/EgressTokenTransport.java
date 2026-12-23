package org.assimbly.gateway.config.security;

import com.google.api.client.http.HttpTransport;
import com.google.api.client.http.javanet.ConnectionFactory;
import com.google.api.client.http.javanet.NetHttpTransport;
import com.google.auth.http.HttpTransportFactory;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Checks every address that a Google token request connects to against {@link OutboundEgressPolicy}. The library follows
 * redirects, and opens a new connection for each of them.
 */
public class EgressTokenTransport implements HttpTransportFactory {

    private final OutboundEgressPolicy egressPolicy;
    private final ConnectionFactory connections;

    public EgressTokenTransport(OutboundEgressPolicy egressPolicy) {
        this(egressPolicy, url -> (HttpURLConnection) url.openConnection());
    }

    EgressTokenTransport(OutboundEgressPolicy egressPolicy, ConnectionFactory connections) {
        this.egressPolicy = egressPolicy;
        this.connections = connections;
    }

    @Override
    public HttpTransport create() {
        return new NetHttpTransport.Builder().setConnectionFactory(this::openChecked).build();
    }

    private HttpURLConnection openChecked(URL url) throws IOException {
        try {
            egressPolicy.validateTokenUri(url.toString());
        } catch (IllegalArgumentException e) {
            throw new IOException("Token address is not allowed: " + e.getMessage(), e);
        }
        return connections.openConnection(url);
    }
}
