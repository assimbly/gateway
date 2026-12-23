package org.assimbly.gateway.tenant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assimbly.gateway.db.mongo.MongoDao;
import org.assimbly.gateway.security.SecurityUtils;
import org.assimbly.gateway.variables.domain.TenantVariable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

class TenantAccessPolicyTest {

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        MongoDao.setConfiguredTenantSupplier(null);
    }

    @Test
    void resolvesTenantFromPrincipalClaimWhenRequestMatchesOrOmitsTenant() {
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant("ACME", null, Optional.of("acme"))).isEqualTo("acme");
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant(null, null, Optional.of("acme"))).isEqualTo("acme");
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant("  ", null, Optional.of("acme"))).isEqualTo("acme");
    }

    @Test
    void resolvesTenantFromConfiguredGatewayTenantWhenClaimIsAbsent() {
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant("acme", "Acme", Optional.empty())).isEqualTo("acme");
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant(null, "acme", Optional.empty())).isEqualTo("acme");
    }

    @Test
    void resolvesTenantWhenPrincipalClaimAndConfiguredTenantMatch() {
        assertThat(TenantAccessPolicy.resolveAuthorizedTenant("acme", "acme", Optional.of("acme"))).isEqualTo("acme");
    }

    @Test
    void rejectsWhenRequestedTenantDoesNotMatchPrincipalClaim() {
        assertThatThrownBy(() -> TenantAccessPolicy.resolveAuthorizedTenant("other", null, Optional.of("acme"))).isInstanceOf(
            AccessDeniedException.class
        );
    }

    @Test
    void rejectsWhenRequestedTenantDoesNotMatchConfiguredTenant() {
        assertThatThrownBy(() -> TenantAccessPolicy.resolveAuthorizedTenant("other", "acme", Optional.empty())).isInstanceOf(
            AccessDeniedException.class
        );
    }

    @Test
    void rejectsWhenPrincipalClaimDisagreesWithConfiguredTenant() {
        assertThatThrownBy(() -> TenantAccessPolicy.resolveAuthorizedTenant("acme", "acme", Optional.of("other"))).isInstanceOf(
            AccessDeniedException.class
        );
    }

    @Test
    void rejectsWhenNoTenantIsBound() {
        assertThatThrownBy(() -> TenantAccessPolicy.resolveAuthorizedTenant("acme", null, Optional.empty())).isInstanceOf(
            AccessDeniedException.class
        );
    }

    @Test
    void rejectsReservedAndMalformedTenantIdentifiers() {
        for (String invalid : List.of("admin", "local", "config", "base", "../other", "acme.db", "$bad", "-leading", "")) {
            assertThatThrownBy(() -> TenantAccessPolicy.validateTenantName(invalid))
                .as("tenant '%s' should be rejected", invalid)
                .isInstanceOf(AccessDeniedException.class);
        }
    }

    @Test
    void mongoDaoRejectsCrossTenantAndUnboundAuthenticatedAccess() {
        authenticateWithTenant("acme");

        assertThatThrownBy(() -> MongoDao.findVariableByName("oauth2_1_client_secret", "other")).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> MongoDao.updateTenantVariable(new TenantVariable("oauth2_1_access_token"), "other", false)).isInstanceOf(
            AccessDeniedException.class
        );

        authenticateWithTenant(null);
        assertThatThrownBy(() -> MongoDao.findVariableByName("oauth2_1_client_secret", "acme")).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void mongoDaoRejectsReservedDatabaseNamesEvenWithoutSecurityContext() {
        assertThatThrownBy(() -> MongoDao.findVariableByName("var", "admin")).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> MongoDao.findVariableByName("var", "base")).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void tenantVariablesOutsideRequestAreBoundToGatewayTenant() {
        assertThatThrownBy(() -> MongoDao.findVariableByName("var", "acme")).isInstanceOf(AccessDeniedException.class);

        assertThatThrownBy(() -> TenantAccessPolicy.enforceMongoTenantAccess("other", "acme")).isInstanceOf(AccessDeniedException.class);
        assertThat(TenantAccessPolicy.enforceMongoTenantAccess("Acme", "acme")).isEqualTo("acme");
    }

    private static void authenticateWithTenant(String tenant) {
        Map<String, Object> claims =
            tenant == null
                ? Map.of("sub", "operator", SecurityUtils.AUTHORITIES_KEY, "ROLE_USER")
                : Map.of("sub", "operator", SecurityUtils.AUTHORITIES_KEY, "ROLE_USER", SecurityUtils.TENANT_KEY, tenant);
        Jwt jwt = new Jwt("token-value", Instant.now(), Instant.now().plusSeconds(3600), Map.of("alg", "HS512"), claims);
        SecurityContextHolder.getContext().setAuthentication(
            new JwtAuthenticationToken(jwt, List.of(new SimpleGrantedAuthority("ROLE_USER")))
        );
    }
}
