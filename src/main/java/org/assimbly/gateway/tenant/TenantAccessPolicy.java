package org.assimbly.gateway.tenant;

import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import org.assimbly.gateway.authenticate.util.helper.ConfigHelper;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.db.mongo.MongoDao;
import org.assimbly.gateway.security.AuthoritiesConstants;
import org.assimbly.gateway.security.SecurityUtils;
import org.jspecify.annotations.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/**
 * Resolves and enforces the tenant bound to the authenticated session and Gateway configuration.
 */
@Component
public class TenantAccessPolicy {

    private static final Pattern TENANT_NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,62}$");
    private static final Set<String> RESERVED_DATABASES = Set.of("admin", "local", "config");
    private static final String DEFAULT_BASE_DATABASE = "base";

    private final ApplicationProperties applicationProperties;

    public TenantAccessPolicy(ApplicationProperties applicationProperties) {
        this.applicationProperties = applicationProperties;
        MongoDao.setConfiguredTenantSupplier(() -> applicationProperties.getGateway().getTenant());
    }

    /**
     * Resolve the authorized tenant for the current request, rejecting unbound or mismatched tenants.
     */
    public String resolveAuthorizedTenant(@Nullable String requestedTenant) {
        return resolveAuthorizedTenant(
            requestedTenant,
            applicationProperties.getGateway().getTenant(),
            SecurityUtils.getCurrentUserTenant()
        );
    }

    /**
     * Resolve the authorized tenant from the authenticated principal claim and configured Gateway tenant.
     * When {@code requestedTenant} is supplied, it must match the authorized tenant.
     */
    public static String resolveAuthorizedTenant(
        @Nullable String requestedTenant,
        @Nullable String configuredTenant,
        Optional<String> principalTenant
    ) {
        String boundConfigured = normalize(configuredTenant);
        String boundPrincipal = principalTenant.map(TenantAccessPolicy::normalize).orElse(null);

        String authorized;
        if (boundPrincipal != null && boundConfigured != null) {
            if (!boundPrincipal.equals(boundConfigured)) {
                throw new AccessDeniedException("Authenticated tenant does not match gateway tenant");
            }
            authorized = boundPrincipal;
        } else if (boundPrincipal != null) {
            authorized = boundPrincipal;
        } else if (boundConfigured != null) {
            authorized = boundConfigured;
        } else {
            throw new AccessDeniedException("No tenant is bound to the current session or gateway");
        }

        authorized = validateTenantName(authorized);

        String normalizedRequested = normalize(requestedTenant);
        if (normalizedRequested != null && !authorized.equals(normalizedRequested)) {
            throw new AccessDeniedException("Requested tenant is not authorized for the current session");
        }

        return authorized;
    }

    /**
     * Enforce tenant binding for MongoDB tenant-variable access.
     * In an authenticated request context, access must match the session/gateway tenant binding.
     */
    public static String enforceMongoTenantAccess(@Nullable String tenant, @Nullable String configuredTenant) {
        String normalizedTenant = validateTenantName(tenant);
        String boundConfigured = normalize(configuredTenant);

        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (isAuthenticatedRequest(authentication)) {
            return resolveAuthorizedTenant(normalizedTenant, boundConfigured, SecurityUtils.getCurrentUserTenant());
        }

        if (boundConfigured != null && !boundConfigured.equals(normalizedTenant)) {
            throw new AccessDeniedException("Requested tenant does not match gateway tenant");
        }

        return normalizedTenant;
    }

    /**
     * Validate that a tenant database identifier is well-formed and not a reserved database name.
     */
    public static String validateTenantName(@Nullable String tenant) {
        String normalized = normalize(tenant);
        if (normalized == null || !TENANT_NAME_PATTERN.matcher(normalized).matches()) {
            throw new AccessDeniedException("Invalid tenant identifier");
        }
        if (RESERVED_DATABASES.contains(normalized) || baseDatabaseName().equals(normalized)) {
            throw new AccessDeniedException("Invalid tenant identifier");
        }
        return normalized;
    }

    public static @Nullable String normalize(@Nullable String tenant) {
        if (tenant == null || tenant.isBlank()) {
            return null;
        }
        return tenant.trim().toLowerCase(Locale.ROOT);
    }

    private static boolean isAuthenticatedRequest(@Nullable Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated() || authentication instanceof AnonymousAuthenticationToken) {
            return false;
        }
        return authentication
            .getAuthorities()
            .stream()
            .noneMatch(authority -> AuthoritiesConstants.ANONYMOUS.equals(authority.getAuthority()));
    }

    private static String baseDatabaseName() {
        String configuredBase = normalize(ConfigHelper.get("baseDatabaseName"));
        return configuredBase != null ? configuredBase : DEFAULT_BASE_DATABASE;
    }
}
