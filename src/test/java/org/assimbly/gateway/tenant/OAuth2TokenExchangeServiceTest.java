package org.assimbly.gateway.tenant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.db.mongo.MongoDao;
import org.assimbly.gateway.security.SecurityUtils;
import org.assimbly.gateway.web.rest.util.OAuth2RequestUtil;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

class OAuth2TokenExchangeServiceTest {

    private ApplicationProperties properties;
    private TenantAccessPolicy tenantAccessPolicy;
    private Map<String, Map<String, String>> variablesByTenant;

    @BeforeEach
    void setUp() {
        properties = new ApplicationProperties();
        tenantAccessPolicy = new TenantAccessPolicy(properties);
        variablesByTenant = new HashMap<>();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        MongoDao.setConfiguredTenantSupplier(null);
    }

    @Test
    void exchangesCodeOnlyWithinAuthorizedTenantAndClearsCodeVerifier() throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> acmeVars = new HashMap<>();
        acmeVars.put("oauth2_step1_uri_token", "https://oauth2.googleapis.com/token");
        acmeVars.put("oauth2_step1_client_id", "acme-client");
        acmeVars.put("oauth2_step1_client_secret", "acme-secret");
        acmeVars.put("oauth2_step1_scope", "openid");
        acmeVars.put("oauth2_step1_redirect_uri", "https://app.example.com/callback");
        acmeVars.put("oauth2_step1_credentials_type", "custom");
        acmeVars.put("oauth2_step1_code_verifier", "pkce-verifier-123");
        acmeVars.put("oauth2_step1_token_global_var", "shared_token");
        variablesByTenant.put("acme", acmeVars);

        AtomicReference<URI> calledUri = new AtomicReference<>();
        AtomicReference<String> postedBody = new AtomicReference<>();
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { (byte) 142, (byte) 250, 74, 10 });

        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { publicIp },
            (uri, formBody) -> {
                calledUri.set(uri);
                postedBody.set(formBody);
                return "{\"access_token\":\"tok-123\",\"refresh_token\":\"ref-456\",\"expires_in\":3600}";
            }
        );

        Map<String, String> result = service.exchangeAuthorizationCode("step1", null, "auth-code-1");

        assertThat(calledUri.get()).hasToString("https://oauth2.googleapis.com/token");
        assertThat(postedBody.get()).contains("code=auth-code-1").contains("code_verifier=pkce-verifier-123");
        assertThat(result).containsEntry("access_token", "tok-123").containsEntry("refresh_token", "ref-456");
        assertThat(acmeVars)
            .containsEntry("oauth2_step1_code_verifier", "")
            .containsEntry("oauth2_step1_access_token", "tok-123")
            .containsEntry("oauth2_step1_refresh_token", "ref-456")
            .containsEntry("oauth2_step1_refresh_flag", "0")
            .containsEntry("shared_token", "tok-123");
    }

    @Test
    void savesTokenWhenNoGlobalTokenVariableIsSet() throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> acmeVars = new HashMap<>();
        acmeVars.put("oauth2_step1_uri_token", "https://oauth2.googleapis.com/token");
        variablesByTenant.put("acme", acmeVars);

        InetAddress publicIp = InetAddress.getByAddress(new byte[] { (byte) 142, (byte) 250, 74, 10 });
        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { publicIp },
            (uri, formBody) -> "{\"access_token\":\"tok-123\",\"expires_in\":3600}"
        );

        service.exchangeAuthorizationCode("step1", null, "auth-code-1");

        assertThat(acmeVars).containsEntry("oauth2_step1_access_token", "tok-123").doesNotContainKey(null);
    }

    @Test
    void rejectsCrossTenantRequestBeforeTouchingStoreOrNetwork() throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> victimVars = new HashMap<>();
        victimVars.put("oauth2_step1_uri_token", "https://oauth2.googleapis.com/token");
        variablesByTenant.put("victim", victimVars);

        InetAddress publicIp = InetAddress.getByAddress(new byte[] { (byte) 142, (byte) 250, 74, 10 });
        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { publicIp },
            (uri, formBody) -> {
                throw new AssertionError("Token endpoint must not be called for unauthorized tenant");
            }
        );

        assertThatThrownBy(() -> service.exchangeAuthorizationCode("step1", "victim", "auth-code-1")).isInstanceOf(
            AccessDeniedException.class
        );
        assertThat(victimVars).doesNotContainKey("oauth2_step1_refresh_flag");
    }

    @Test
    void rejectsInternalTokenEndpointUriWithBadRequest() throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> acmeVars = new HashMap<>();
        acmeVars.put("oauth2_step1_uri_token", "https://internal.local/token");
        acmeVars.put("oauth2_step1" + OAuth2RequestUtil.OAUTH2_CODE_VERIFIER_SUFFIX, "keep-me");
        variablesByTenant.put("acme", acmeVars);

        InetAddress metadataIp = InetAddress.getByName("169.254.169.254");
        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { metadataIp },
            (uri, formBody) -> {
                throw new AssertionError("Disallowed token URI must never be contacted");
            }
        );

        assertThatThrownBy(() -> service.exchangeAuthorizationCode("step1", "acme", "auth-code-1"))
            .isInstanceOf(ResponseStatusException.class)
            .extracting(ex -> ((ResponseStatusException) ex).getStatusCode())
            .isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(acmeVars).containsEntry("oauth2_step1_code_verifier", "keep-me");
    }

    @Test
    void reportsBadGatewayAndSavesNoTokenWhenTokenEndpointFails() throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> acmeVars = new HashMap<>();
        acmeVars.put("oauth2_step1_uri_token", "https://oauth2.googleapis.com/token");
        acmeVars.put("oauth2_step1_refresh_flag", "1");
        acmeVars.put("oauth2_step1" + OAuth2RequestUtil.OAUTH2_CODE_VERIFIER_SUFFIX, "pkce-verifier-123");
        variablesByTenant.put("acme", acmeVars);

        InetAddress publicIp = InetAddress.getByAddress(new byte[] { (byte) 142, (byte) 250, 74, 10 });
        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { publicIp },
            (uri, formBody) -> {
                throw new IOException("Connection timed out");
            }
        );

        assertThatThrownBy(() -> service.exchangeAuthorizationCode("step1", "acme", "auth-code-1"))
            .isInstanceOf(ResponseStatusException.class)
            .hasNoCause()
            .extracting(ex -> ((ResponseStatusException) ex).getStatusCode())
            .isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat(acmeVars)
            .doesNotContainKey("oauth2_step1_access_token")
            .containsEntry("oauth2_step1_refresh_flag", "1")
            .containsEntry("oauth2_step1_code_verifier", "");
    }

    @ParameterizedTest
    @ValueSource(
        strings = {
            "",
            "<html>Service unavailable</html>",
            "{\"access_token\":\"tok-123\"}",
            "{\"access_token\":\"tok-123\",\"expires_in\":\"soon\"}",
            "{\"access_token\":[\"tok-123\"],\"expires_in\":3600}",
            "{\"expires_in\":3600}",
        }
    )
    void reportsBadGatewayAndSavesNoTokenWhenTokenResponseIsUnusable(String response) throws Exception {
        authenticateWithTenant("acme");

        Map<String, String> acmeVars = new HashMap<>();
        acmeVars.put("oauth2_step1_uri_token", "https://oauth2.googleapis.com/token");
        acmeVars.put("oauth2_step1_refresh_flag", "1");
        variablesByTenant.put("acme", acmeVars);

        InetAddress publicIp = InetAddress.getByAddress(new byte[] { (byte) 142, (byte) 250, 74, 10 });
        OAuth2TokenExchangeService service = new OAuth2TokenExchangeService(
            tenantAccessPolicy,
            properties,
            inMemoryStore(),
            host -> new InetAddress[] { publicIp },
            (uri, formBody) -> response
        );

        assertThatThrownBy(() -> service.exchangeAuthorizationCode("step1", "acme", "auth-code-1"))
            .isInstanceOf(ResponseStatusException.class)
            .hasNoCause()
            .hasMessageNotContaining("tok-123")
            .extracting(ex -> ((ResponseStatusException) ex).getStatusCode())
            .isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat(acmeVars).doesNotContainKey("oauth2_step1_access_token").containsEntry("oauth2_step1_refresh_flag", "1");
    }

    private OAuth2TokenExchangeService.TenantVariableStore inMemoryStore() {
        return new OAuth2TokenExchangeService.TenantVariableStore() {
            @Override
            public String get(String name, String tenant, String environment) {
                return variablesByTenant.getOrDefault(tenant, Map.of()).get(name);
            }

            @Override
            public void save(String name, String value, String tenant, String environment) {
                variablesByTenant.computeIfAbsent(tenant, k -> new HashMap<>()).put(name, value);
            }

            @Override
            public void discoverAndSave(String name, String value, String tenant, String environment) {
                variablesByTenant.computeIfAbsent(tenant, k -> new HashMap<>()).put(name, value);
            }
        };
    }

    private static void authenticateWithTenant(String tenant) {
        Map<String, Object> claims = Map.of(
            "sub",
            "operator",
            SecurityUtils.AUTHORITIES_KEY,
            "ROLE_USER",
            SecurityUtils.TENANT_KEY,
            tenant
        );
        Jwt jwt = new Jwt("token-value", Instant.now(), Instant.now().plusSeconds(3600), Map.of("alg", "HS512"), claims);
        SecurityContextHolder.getContext().setAuthentication(
            new JwtAuthenticationToken(jwt, List.of(new SimpleGrantedAuthority("ROLE_USER")))
        );
    }
}
