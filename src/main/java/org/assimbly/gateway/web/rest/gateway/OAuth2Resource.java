package org.assimbly.gateway.web.rest.gateway;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.tenant.TenantVariableManager;
import org.assimbly.gateway.web.rest.util.OAuth2RequestUtil;
import org.assimbly.oauth2token.exception.OAuth2TokenException;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST controller for managing oauth2 (Open Authorization v2).
 */
@Tag(name = "OAuth2", description = "OAuth2 token exchange")
@RestController
@RequestMapping("/api/oauth2token")
public class OAuth2Resource {

    private static final Logger log = LoggerFactory.getLogger(OAuth2Resource.class);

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

    /**
     * GET  /info : requests oauth2 access token info
     * @return Map token information
     */
    @Operation(summary = "Exchange an authorization code for token info")
    @GetMapping(path = "/info", produces = { MediaType.APPLICATION_JSON_VALUE })
    public Map<String, String> tokenInfo(
        @RequestParam(value = "id") String id,
        @RequestParam(value = "tenant") String tenant,
        @RequestParam(value = "code") String code
    ) throws IOException {
        log.debug("REST request to register two-factor authentication");

        Map<String, String> tokenInfoMap = new ConcurrentHashMap<>();

        tenant = tenant.toLowerCase();
        String environment = System.getenv("ASSIMBLY_ENV");

        // specific tenant environment variables names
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

        // check if there's a tenant variable inside tenantVar, and return real value
        String scope = TenantVariableManager.getTenantVariableValue(scopeVarName, tenant, environment);
        String clientId = TenantVariableManager.getTenantVariableValue(clientIdVarName, tenant, environment);
        String clientSecret = TenantVariableManager.getTenantVariableValue(clientSecretVarName, tenant, environment);
        String redirectUri = TenantVariableManager.getTenantVariableValue(redirectUriVarName, tenant, environment);
        String uriToken = TenantVariableManager.getTenantVariableValue(uriTokenVarName, tenant, environment);
        String credentialsType = TenantVariableManager.getTenantVariableValue(credentialsTypeVarName, tenant, environment);
        String tokenTenantVar = TenantVariableManager.getTenantVariableValue(tokenTenantVarName, tenant, environment);
        // PKCE (RFC 7636): set by the front-end when the authorization request carried a code challenge
        String codeVerifier = TenantVariableManager.getTenantVariableValue(codeVerifierVarName, tenant, environment);

        boolean customCredentialsType = StringUtils.isEmpty(credentialsType) || credentialsType.equals(CREDENTIALS_TYPE_CUSTOM);

        // prepare data to send
        String urlParameters = OAuth2RequestUtil.buildAuthorizationCodeRequest(
            customCredentialsType ? clientId : GOOGLE_CLIENT_ID,
            customCredentialsType ? clientSecret : GOOGLE_CLIENT_SECRET,
            scope,
            redirectUri,
            code,
            codeVerifier
        );

        // call service
        try {
            callService(tokenInfoMap, uriToken, urlParameters);
        } finally {
            // a code verifier is only valid for one authorization code
            if (StringUtils.isNotEmpty(codeVerifier)) {
                TenantVariableManager.saveTenantVariable(codeVerifierVarName, "", tenant, environment);
            }
        }

        // save token info into tenant vars
        String expiresIn = tokenInfoMap.get(SERVICE_PARAM_EXPIRES_IN);
        if (expiresIn != null && !expiresIn.isEmpty()) {
            TenantVariableManager.saveTenantVariable(expireDateVarName, expiresIn, tenant, environment);
        }
        String accessToken = tokenInfoMap.get(SERVICE_PARAM_ACCESS_TOKEN);
        if (accessToken != null && !accessToken.isEmpty()) {
            TenantVariableManager.saveTenantVariable(accessTokenVarName, accessToken, tenant, environment);
            TenantVariableManager.discoverAndSaveTenantVariable(tokenTenantVar, accessToken, tenant, environment);
        }
        String refreshToken = tokenInfoMap.get(SERVICE_PARAM_REFRESH_TOKEN);
        if (refreshToken != null && !refreshToken.isEmpty()) {
            TenantVariableManager.saveTenantVariable(refreshTokenVarName, refreshToken, tenant, environment);
        }

        // set refresh flag to inactive
        TenantVariableManager.saveTenantVariable(refreshFlagVarName, "0", tenant, environment);

        // return token info hashmap
        return tokenInfoMap;
    }

    // call service
    private static void callService(Map<String, String> tokenInfoMap, String uriToken, String urlParameters) throws IOException {
        HttpURLConnection con;
        // prepare connection
        URI uri = URI.create(uriToken);
        URL url = uri.toURL();
        con = (HttpURLConnection) url.openConnection();
        con.setDoOutput(true);
        con.setInstanceFollowRedirects(false);
        con.setRequestMethod("POST");
        con.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        con.setUseCaches(false);

        try (OutputStreamWriter wr = new OutputStreamWriter(con.getOutputStream())) {
            InputStream stream;
            String tokenInfoResp;

            // get token info from uri_token service

            wr.write(urlParameters);
            wr.flush();

            int codeResp = con.getResponseCode();
            if (codeResp >= 200 && codeResp < 400) {
                stream = con.getInputStream();
            } else {
                stream = con.getErrorStream();
            }

            BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8));
            tokenInfoResp = reader.lines().collect(Collectors.joining(System.lineSeparator()));

            JSONObject tokenInfoJson = new JSONObject(tokenInfoResp);
            if (!tokenInfoJson.isNull(SERVICE_PARAM_ERROR)) {
                log.info("tokenInfoResp > {}", tokenInfoResp);
                String error = tokenInfoJson.has(SERVICE_PARAM_ERROR) ? tokenInfoJson.getString(SERVICE_PARAM_ERROR) : "";
                String errorDescription = tokenInfoJson.has(SERVICE_PARAM_ERROR_DESCRIPTION)
                    ? tokenInfoJson.getString(SERVICE_PARAM_ERROR_DESCRIPTION)
                    : "";
                throw new OAuth2TokenException(error + " - " + errorDescription);
            } else {
                // expire_date
                int expiresIn = tokenInfoJson.getInt(SERVICE_PARAM_EXPIRES_IN);
                Instant expireDate = Instant.now().plusSeconds(expiresIn);
                // access_token
                String accessToken = tokenInfoJson.getString(SERVICE_PARAM_ACCESS_TOKEN);
                // refresh_token
                String refreshToken = tokenInfoJson.optString(SERVICE_PARAM_REFRESH_TOKEN);
                // add token info into hashmap
                tokenInfoMap.put(SERVICE_PARAM_EXPIRES_IN, String.valueOf(expireDate.toEpochMilli()));
                tokenInfoMap.put(SERVICE_PARAM_ACCESS_TOKEN, accessToken);
                tokenInfoMap.put(SERVICE_PARAM_REFRESH_TOKEN, refreshToken);
            }
        } catch (IOException e) {
            log.error("Error calling the service, with the following parameters: {}", urlParameters, e);
        }
    }
}
