package org.assimbly.gateway.web.rest.headless;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.io.IOException;
import java.util.Map;
import org.assimbly.gateway.tenant.OAuth2TokenExchangeService;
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

    public static final String OAUTH2_PREFIX = OAuth2TokenExchangeService.OAUTH2_PREFIX;
    public static final String OAUTH2_URI_TOKEN_SUFFIX = OAuth2TokenExchangeService.OAUTH2_URI_TOKEN_SUFFIX;
    public static final String OAUTH2_SCOPE_SUFFIX = OAuth2TokenExchangeService.OAUTH2_SCOPE_SUFFIX;
    public static final String OAUTH2_CLIENT_ID_SUFFIX = OAuth2TokenExchangeService.OAUTH2_CLIENT_ID_SUFFIX;
    public static final String OAUTH2_CLIENT_SECRET_SUFFIX = OAuth2TokenExchangeService.OAUTH2_CLIENT_SECRET_SUFFIX;
    public static final String OAUTH2_EXPIRE_DATE_SUFFIX = OAuth2TokenExchangeService.OAUTH2_EXPIRE_DATE_SUFFIX;
    public static final String OAUTH2_ACCESS_TOKEN_SUFFIX = OAuth2TokenExchangeService.OAUTH2_ACCESS_TOKEN_SUFFIX;
    public static final String OAUTH2_REFRESH_TOKEN_SUFFIX = OAuth2TokenExchangeService.OAUTH2_REFRESH_TOKEN_SUFFIX;
    public static final String OAUTH2_REFRESH_FLAG_SUFFIX = OAuth2TokenExchangeService.OAUTH2_REFRESH_FLAG_SUFFIX;
    public static final String OAUTH2_REDIRECT_URI_SUFFIX = OAuth2TokenExchangeService.OAUTH2_REDIRECT_URI_SUFFIX;
    public static final String OAUTH2_CREDENTIALS_TYPE_URI_SUFFIX = OAuth2TokenExchangeService.OAUTH2_CREDENTIALS_TYPE_URI_SUFFIX;
    public static final String OAUTH2_TOKEN_TENANT_VAR_SUFFIX = OAuth2TokenExchangeService.OAUTH2_TOKEN_TENANT_VAR_SUFFIX;

    private final OAuth2TokenExchangeService tokenExchangeService;

    public OAuth2Resource(OAuth2TokenExchangeService tokenExchangeService) {
        this.tokenExchangeService = tokenExchangeService;
    }

    /**
     * GET /info : exchanges an authorization code for OAuth2 token info within the authorized tenant.
     *
     * @return Map token information
     */
    @Operation(summary = "Exchange an authorization code for token info")
    @GetMapping(path = "/info", produces = { MediaType.APPLICATION_JSON_VALUE })
    public Map<String, String> tokenInfo(
        @RequestParam(value = "id") String id,
        @RequestParam(value = "tenant", required = false) String tenant,
        @RequestParam(value = "code") String code
    ) throws IOException {
        return tokenExchangeService.exchangeAuthorizationCode(id, tenant, code);
    }
}
