package org.assimbly.gateway.web.filter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class SpaWebFilterTest {

    @Test
    void mcpEndpointsAreNotForwardedToIndexHtml() throws Exception {
        SpaWebFilter filter = new SpaWebFilter();
        for (String path : Set.of("/mcp/integration", "/mcp/broker")) {
            MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
            MockHttpServletResponse response = new MockHttpServletResponse();
            MockFilterChain chain = new MockFilterChain();

            filter.doFilter(request, response, chain);

            assertThat(response.getForwardedUrl()).as("path=%s", path).isNull();
            assertThat(chain.getRequest()).as("path=%s", path).isNotNull();
        }
    }

    @Test
    void customMcpEndpointsAreNotForwardedToIndexHtml() throws Exception {
        SpaWebFilter filter = new SpaWebFilter(Set.of("/mcp", "/custom-mcp"));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/custom-mcp");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getForwardedUrl()).isNull();
        assertThat(chain.getRequest()).isNotNull();
    }

    @Test
    void spaRoutesAreForwardedToIndexHtml() throws Exception {
        SpaWebFilter filter = new SpaWebFilter();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/flows");
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockFilterChain chain = new MockFilterChain();

        filter.doFilter(request, response, chain);

        assertThat(response.getForwardedUrl()).isEqualTo("/index.html");
        assertThat(chain.getRequest()).isNull();
    }
}
