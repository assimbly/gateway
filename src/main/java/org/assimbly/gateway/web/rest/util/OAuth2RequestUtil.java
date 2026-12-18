package org.assimbly.gateway.web.rest.util;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import org.apache.commons.lang3.StringUtils;

/**
 * Utility class for the form bodies sent to an OAuth2 token endpoint.
 */
public final class OAuth2RequestUtil {

    /** Tenant variable suffix of the PKCE code verifier the front-end stores (oauth2_[stepId]_code_verifier). */
    public static final String OAUTH2_CODE_VERIFIER_SUFFIX = "_code_verifier";

    private OAuth2RequestUtil() {}

    /**
     * Body of the authorization code request (RFC 6749 4.1.3), with the RFC 7636 code_verifier when one is set.
     */
    public static String buildAuthorizationCodeRequest(
        String clientId,
        String clientSecret,
        String scope,
        String redirectUri,
        String code,
        String codeVerifier
    ) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("client_id", clientId);
        if (StringUtils.isNotBlank(scope)) {
            params.put("scope", scope);
        }
        params.put("redirect_uri", redirectUri);
        params.put("grant_type", "authorization_code");
        params.put("client_secret", clientSecret);
        params.put("code", code);
        if (StringUtils.isNotEmpty(codeVerifier)) {
            params.put("code_verifier", codeVerifier);
        }
        return formEncode(params);
    }

    // application/x-www-form-urlencoded, so values with spaces, '&', '+' or '=' reach the server unchanged
    private static String formEncode(Map<String, String> params) {
        return params
            .entrySet()
            .stream()
            .map(
                entry -> entry.getKey() + "=" + URLEncoder.encode(entry.getValue() == null ? "" : entry.getValue(), StandardCharsets.UTF_8)
            )
            .collect(Collectors.joining("&"));
    }
}
