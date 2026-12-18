package org.assimbly.gateway.web.rest.util;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class OAuth2RequestUtilTest {

    private static final String REDIRECT_URI = "https://localhost:8080/oauth2token/test/step-1/";

    private static Map<String, String> parse(String body) {
        Map<String, String> params = new LinkedHashMap<>();
        for (String pair : body.split("&")) {
            String[] keyValue = pair.split("=", 2);
            params.put(keyValue[0], URLDecoder.decode(keyValue[1], StandardCharsets.UTF_8));
        }
        return params;
    }

    @Test
    void sendsTheCodeVerifier() {
        Map<String, String> params = parse(
            OAuth2RequestUtil.buildAuthorizationCodeRequest(
                "client",
                "secret",
                "openid api offline_access",
                REDIRECT_URI,
                "the-code",
                "verifier-123_abc"
            )
        );

        assertThat(params)
            .containsEntry("grant_type", "authorization_code")
            .containsEntry("code", "the-code")
            .containsEntry("code_verifier", "verifier-123_abc")
            .containsEntry("redirect_uri", REDIRECT_URI)
            .containsEntry("scope", "openid api offline_access");
    }

    @Test
    void leavesOutAnEmptyVerifierAndScope() {
        Map<String, String> params = parse(
            OAuth2RequestUtil.buildAuthorizationCodeRequest("client", "secret", " ", REDIRECT_URI, "the-code", null)
        );

        assertThat(params).doesNotContainKeys("code_verifier", "scope");
    }

    @Test
    void encodesSpecialCharacters() {
        String body = OAuth2RequestUtil.buildAuthorizationCodeRequest(
            "client",
            "s3cr+t&x=1 !",
            "offline_access",
            REDIRECT_URI,
            "a/b+c",
            null
        );

        assertThat(parse(body)).containsEntry("client_secret", "s3cr+t&x=1 !").containsEntry("code", "a/b+c");
        assertThat(body).contains("client_secret=s3cr%2Bt%26x%3D1+%21");
    }
}
