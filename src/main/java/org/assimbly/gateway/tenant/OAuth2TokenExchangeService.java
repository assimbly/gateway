package org.assimbly.gateway.tenant;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.web.rest.util.OAuth2RequestUtil;
import org.assimbly.gateway.web.rest.util.OAuth2TokenUriValidator;
import org.assimbly.oauth2token.exception.OAuth2TokenException;
import org.json.JSONException;
import org.json.JSONObject;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Shared OAuth2 authorization-code exchange logic used by both the full and headless Gateway controllers.
 */
@Service
public class OAuth2TokenExchangeService {

    private static final Logger log = LoggerFactory.getLogger(OAuth2TokenExchangeService.class);

    public static final String OAUTH2_PREFIX = "oauth2_";
    public static final String OAUTH2_URI_TOKEN_SUFFIX = "_uri_token";
    public static final String OAUTH2_SCOPE_SUFFIX = "_scope";
    public static final String OAUTH2_CLIENT_ID_SUFFIX = "_client_id";
    public static final String OAUTH2_CLIENT_SECRET_SUFFIX = "_client_secret";
    public static final String OAUTH2_EXPIRE_DATE_SUFFIX = "_expire_date";
    public static final String OAUTH2_ACCESS_TOKEN_SUFFIX = "_access_token";
    public static final String OAUTH2_REFRESH_TOKEN_SUFFIX = "_refresh_token";
    public static final String OAUTH2_REFRESH_FLAG_SUFFIX = "_refresh_flag";
    public static final String OAUTH2_REDIRECT_URI_SUFFIX = "_redirect_uri";
    public static final String OAUTH2_CREDENTIALS_TYPE_URI_SUFFIX = "_credentials_type";
    public static final String OAUTH2_TOKEN_TENANT_VAR_SUFFIX = "_token_global_var";

    private static final String SERVICE_PARAM_EXPIRES_IN = "expires_in";
    private static final String SERVICE_PARAM_ACCESS_TOKEN = "access_token";
    private static final String SERVICE_PARAM_REFRESH_TOKEN = "refresh_token";
    private static final String SERVICE_PARAM_ERROR = "error";
    private static final String SERVICE_PARAM_ERROR_DESCRIPTION = "error_description";

    private static final String GOOGLE_CLIENT_ID = System.getenv("GOOGLE_CLIENT_ID");
    private static final String GOOGLE_CLIENT_SECRET = System.getenv("GOOGLE_CLIENT_SECRET");
    private static final String CREDENTIALS_TYPE_CUSTOM = "custom";

    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 15_000;

    interface TenantVariableStore {
        @Nullable
        String get(String name, String tenant, @Nullable String environment);

        void save(String name, String value, String tenant, @Nullable String environment);

        void discoverAndSave(String name, String value, String tenant, @Nullable String environment);
    }

    @FunctionalInterface
    interface TokenEndpointClient {
        String postForm(URI uri, String formBody) throws IOException;
    }

    private final TenantAccessPolicy tenantAccessPolicy;
    private final ApplicationProperties applicationProperties;
    private final TenantVariableStore variableStore;
    private final OAuth2TokenUriValidator.DnsResolver dnsResolver;
    private final TokenEndpointClient tokenEndpointClient;

    @Autowired
    public OAuth2TokenExchangeService(TenantAccessPolicy tenantAccessPolicy, ApplicationProperties applicationProperties) {
        this(
            tenantAccessPolicy,
            applicationProperties,
            defaultStore(),
            java.net.InetAddress::getAllByName,
            OAuth2TokenExchangeService::postFormHttp
        );
    }

    OAuth2TokenExchangeService(
        TenantAccessPolicy tenantAccessPolicy,
        ApplicationProperties applicationProperties,
        TenantVariableStore variableStore,
        OAuth2TokenUriValidator.DnsResolver dnsResolver,
        TokenEndpointClient tokenEndpointClient
    ) {
        this.tenantAccessPolicy = tenantAccessPolicy;
        this.applicationProperties = applicationProperties;
        this.variableStore = variableStore;
        this.dnsResolver = dnsResolver;
        this.tokenEndpointClient = tokenEndpointClient;
    }

    public Map<String, String> exchangeAuthorizationCode(String id, @Nullable String requestedTenant, String code) throws IOException {
        log.debug("REST request to exchange OAuth2 authorization code");

        String tenant = tenantAccessPolicy.resolveAuthorizedTenant(requestedTenant);
        String environment = System.getenv("ASSIMBLY_ENV");

        Map<String, String> tokenInfoMap = new ConcurrentHashMap<>();

        String uriTokenVarName = OAUTH2_PREFIX + id + OAUTH2_URI_TOKEN_SUFFIX;
        String scopeVarName = OAUTH2_PREFIX + id + OAUTH2_SCOPE_SUFFIX;
        String clientIdVarName = OAUTH2_PREFIX + id + OAUTH2_CLIENT_ID_SUFFIX;
        String clientSecretVarName = OAUTH2_PREFIX + id + OAUTH2_CLIENT_SECRET_SUFFIX;
        String expireDateVarName = OAUTH2_PREFIX + id + OAUTH2_EXPIRE_DATE_SUFFIX;
        String accessTokenVarName = OAUTH2_PREFIX + id + OAUTH2_ACCESS_TOKEN_SUFFIX;
        String refreshTokenVarName = OAUTH2_PREFIX + id + OAUTH2_REFRESH_TOKEN_SUFFIX;
        String refreshFlagVarName = OAUTH2_PREFIX + id + OAUTH2_REFRESH_FLAG_SUFFIX;
        String redirectUriVarName = OAUTH2_PREFIX + id + OAUTH2_REDIRECT_URI_SUFFIX;
        String credentialsTypeVarName = OAUTH2_PREFIX + id + OAUTH2_CREDENTIALS_TYPE_URI_SUFFIX;
        String tokenTenantVarName = OAUTH2_PREFIX + id + OAUTH2_TOKEN_TENANT_VAR_SUFFIX;
        String codeVerifierVarName = OAUTH2_PREFIX + id + OAuth2RequestUtil.OAUTH2_CODE_VERIFIER_SUFFIX;

        String scope = variableStore.get(scopeVarName, tenant, environment);
        String clientId = variableStore.get(clientIdVarName, tenant, environment);
        String clientSecret = variableStore.get(clientSecretVarName, tenant, environment);
        String redirectUri = variableStore.get(redirectUriVarName, tenant, environment);
        String uriToken = variableStore.get(uriTokenVarName, tenant, environment);
        String credentialsType = variableStore.get(credentialsTypeVarName, tenant, environment);
        String tokenTenantVar = variableStore.get(tokenTenantVarName, tenant, environment);
        // PKCE (RFC 7636): set by the front-end when the authorization request carried a code challenge
        String codeVerifier = variableStore.get(codeVerifierVarName, tenant, environment);

        URI validatedTokenUri = validateTokenUri(uriToken);

        boolean customCredentialsType = StringUtils.isEmpty(credentialsType) || credentialsType.equals(CREDENTIALS_TYPE_CUSTOM);

        String urlParameters = OAuth2RequestUtil.buildAuthorizationCodeRequest(
            customCredentialsType ? clientId : GOOGLE_CLIENT_ID,
            customCredentialsType ? clientSecret : GOOGLE_CLIENT_SECRET,
            scope,
            redirectUri,
            code,
            codeVerifier
        );

        try {
            callService(tokenInfoMap, validatedTokenUri, urlParameters);
        } finally {
            // a code verifier is only valid for one authorization code
            if (StringUtils.isNotEmpty(codeVerifier)) {
                variableStore.save(codeVerifierVarName, "", tenant, environment);
            }
        }

        String expiresIn = tokenInfoMap.get(SERVICE_PARAM_EXPIRES_IN);
        if (expiresIn != null && !expiresIn.isEmpty()) {
            variableStore.save(expireDateVarName, expiresIn, tenant, environment);
        }
        String accessToken = tokenInfoMap.get(SERVICE_PARAM_ACCESS_TOKEN);
        if (accessToken != null && !accessToken.isEmpty()) {
            variableStore.save(accessTokenVarName, accessToken, tenant, environment);
            if (StringUtils.isNotEmpty(tokenTenantVar)) {
                variableStore.discoverAndSave(tokenTenantVar, accessToken, tenant, environment);
            }
        }
        String refreshToken = tokenInfoMap.get(SERVICE_PARAM_REFRESH_TOKEN);
        if (refreshToken != null && !refreshToken.isEmpty()) {
            variableStore.save(refreshTokenVarName, refreshToken, tenant, environment);
        }

        variableStore.save(refreshFlagVarName, "0", tenant, environment);

        return tokenInfoMap;
    }

    private URI validateTokenUri(@Nullable String uriToken) {
        try {
            return OAuth2TokenUriValidator.validate(
                uriToken,
                applicationProperties.getSecurity().getOauth2AllowedTokenHosts(),
                dnsResolver
            );
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }
    }

    private void callService(Map<String, String> tokenInfoMap, URI uri, String urlParameters) {
        try {
            String tokenInfoResp = tokenEndpointClient.postForm(uri, urlParameters);
            JSONObject tokenInfoJson = new JSONObject(tokenInfoResp);
            if (!tokenInfoJson.isNull(SERVICE_PARAM_ERROR)) {
                String error = tokenInfoJson.has(SERVICE_PARAM_ERROR) ? tokenInfoJson.getString(SERVICE_PARAM_ERROR) : "";
                String errorDescription = tokenInfoJson.has(SERVICE_PARAM_ERROR_DESCRIPTION)
                    ? tokenInfoJson.getString(SERVICE_PARAM_ERROR_DESCRIPTION)
                    : "";
                log.info("OAuth2 token endpoint {} returned error: {}", safeUriForLogging(uri), error);
                throw new OAuth2TokenException(error + " - " + errorDescription);
            } else {
                int expiresIn = tokenInfoJson.getInt(SERVICE_PARAM_EXPIRES_IN);
                Instant expireDate = Instant.now().plusSeconds(expiresIn);
                String accessToken = tokenInfoJson.getString(SERVICE_PARAM_ACCESS_TOKEN);
                String refreshToken = tokenInfoJson.optString(SERVICE_PARAM_REFRESH_TOKEN);
                tokenInfoMap.put(SERVICE_PARAM_EXPIRES_IN, String.valueOf(expireDate.toEpochMilli()));
                tokenInfoMap.put(SERVICE_PARAM_ACCESS_TOKEN, accessToken);
                tokenInfoMap.put(SERVICE_PARAM_REFRESH_TOKEN, refreshToken);
            }
        } catch (IOException e) {
            log.error("Error calling OAuth2 token endpoint {}", safeUriForLogging(uri), e);
            // no cause: ExceptionTranslator would return its message, with network details, to the caller
            throw invalidTokenResponse();
        } catch (JSONException _) {
            // the exception is not logged: its message can contain values from the response, such as a token
            log.error("OAuth2 token endpoint {} returned no valid JSON or misses required fields", safeUriForLogging(uri));
            throw invalidTokenResponse();
        }
    }

    private static ResponseStatusException invalidTokenResponse() {
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "No valid response from the OAuth2 token endpoint");
    }

    private static String postFormHttp(URI uri, String urlParameters) throws IOException {
        HttpURLConnection con = (HttpURLConnection) uri.toURL().openConnection();
        con.setDoOutput(true);
        con.setInstanceFollowRedirects(false);
        con.setConnectTimeout(CONNECT_TIMEOUT_MS);
        con.setReadTimeout(READ_TIMEOUT_MS);
        con.setRequestMethod("POST");
        con.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        con.setUseCaches(false);

        try (OutputStreamWriter wr = new OutputStreamWriter(con.getOutputStream(), StandardCharsets.UTF_8)) {
            wr.write(urlParameters);
            wr.flush();

            int codeResp = con.getResponseCode();
            InputStream stream = codeResp >= 200 && codeResp < 400 ? con.getInputStream() : con.getErrorStream();
            if (stream == null) {
                throw new IOException("Empty response from OAuth2 token endpoint (HTTP " + codeResp + ")");
            }

            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                return reader.lines().collect(Collectors.joining(System.lineSeparator()));
            }
        } finally {
            con.disconnect();
        }
    }

    private static String safeUriForLogging(URI uri) {
        StringBuilder sb = new StringBuilder();
        sb.append(uri.getScheme()).append("://").append(uri.getHost());
        if (uri.getPort() != -1) {
            sb.append(':').append(uri.getPort());
        }
        if (uri.getRawPath() != null) {
            sb.append(uri.getRawPath());
        }
        return sb.toString();
    }

    private static TenantVariableStore defaultStore() {
        return new TenantVariableStore() {
            @Override
            public @Nullable String get(String name, String tenant, @Nullable String environment) {
                return TenantVariableManager.getTenantVariableValue(name, tenant, environment);
            }

            @Override
            public void save(String name, String value, String tenant, @Nullable String environment) {
                TenantVariableManager.saveTenantVariable(name, value, tenant, environment);
            }

            @Override
            public void discoverAndSave(String name, String value, String tenant, @Nullable String environment) {
                TenantVariableManager.discoverAndSaveTenantVariable(name, value, tenant, environment);
            }
        };
    }
}
