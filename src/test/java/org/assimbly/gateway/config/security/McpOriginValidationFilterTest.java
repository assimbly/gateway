package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.cors.CorsConfiguration;

class McpOriginValidationFilterTest {

    private static final Set<String> DEFAULT_PREFIXES = Set.of("/mcp");

    @Test
    void requestWithoutOriginHeaderIsAllowed() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), false);
        MockHttpServletRequest request = mcpRequest("/mcp/integration");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void sameOriginRequestIsAllowed() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), false);
        MockHttpServletRequest request = mcpRequest("/mcp/integration");
        request.setScheme("https");
        request.setServerName("gateway.example.com");
        request.setServerPort(443);
        request.addHeader(HttpHeaders.ORIGIN, "https://gateway.example.com");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void corsConfiguredOriginIsAllowed() throws Exception {
        CorsConfiguration cors = new CorsConfiguration();
        cors.setAllowedOrigins(List.of("https://agent.example.com"));
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, cors, false);

        MockHttpServletRequest request = mcpRequest("/mcp/broker");
        request.addHeader(HttpHeaders.ORIGIN, "https://agent.example.com");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void untrustedOriginIsRejectedWithForbidden() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), false);
        MockHttpServletRequest request = mcpRequest("/mcp/integration");
        request.addHeader(HttpHeaders.ORIGIN, "https://evil.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(chain.getRequest()).isNull();
    }

    @Test
    void malformedOrNullOriginIsRejectedWithForbidden() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), true);
        for (String badOrigin : List.of("null", "not a uri", "file:///etc/passwd")) {
            MockHttpServletRequest request = mcpRequest("/mcp/integration");
            request.addHeader(HttpHeaders.ORIGIN, badOrigin);
            MockHttpServletResponse response = new MockHttpServletResponse();
            MockFilterChain chain = new MockFilterChain();

            filter.doFilter(request, response, chain);

            assertThat(response.getStatus()).as("origin=%s", badOrigin).isEqualTo(403);
            assertThat(chain.getRequest()).isNull();
        }
    }

    @Test
    void localhostOriginOnDifferentPortAllowedInDevButRejectedOutsideDev() throws Exception {
        MockHttpServletRequest devRequest = mcpRequest("/mcp/integration");
        devRequest.addHeader(HttpHeaders.ORIGIN, "http://localhost:6274");
        MockHttpServletResponse devResponse = new MockHttpServletResponse();
        MockFilterChain devChain = new MockFilterChain();

        new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), true).doFilter(devRequest, devResponse, devChain);
        assertThat(devResponse.getStatus()).isEqualTo(200);
        assertThat(devChain.getRequest()).isNotNull();

        MockHttpServletRequest prodRequest = mcpRequest("/mcp/integration");
        prodRequest.addHeader(HttpHeaders.ORIGIN, "http://localhost:6274");
        MockHttpServletResponse prodResponse = new MockHttpServletResponse();
        MockFilterChain prodChain = new MockFilterChain();

        new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), false).doFilter(prodRequest, prodResponse, prodChain);
        assertThat(prodResponse.getStatus()).isEqualTo(403);
        assertThat(prodChain.getRequest()).isNull();
    }

    @Test
    void nonMcpPathIsNotFiltered() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(DEFAULT_PREFIXES, new CorsConfiguration(), false);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/flows");
        request.addHeader(HttpHeaders.ORIGIN, "https://evil.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void customMcpPrefixIsValidated() throws Exception {
        McpOriginValidationFilter filter = new McpOriginValidationFilter(Set.of("/mcp", "/custom-mcp"), new CorsConfiguration(), false);
        MockHttpServletRequest request = mcpRequest("/custom-mcp");
        request.addHeader(HttpHeaders.ORIGIN, "https://evil.example");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(403);
        assertThat(chain.getRequest()).isNull();
    }

    private static MockHttpServletRequest mcpRequest(String path) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setScheme("http");
        request.setServerName("localhost");
        request.setServerPort(8080);
        return request;
    }
}
