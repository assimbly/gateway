package org.assimbly.gateway.config.security;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.assimbly.gateway.config.ApplicationProperties;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Centralized outbound egress policy for connection-testing, domain certificate-fetching and mail-sending endpoints.
 * Enforces allowed schemes, ports, optional host allow-lists, DNS resolution checks (blocking private,
 * loopback, link-local, metadata, CGNAT, multicast, and reserved IP ranges by default), and returns a
 * resolved target suitable for resolve-then-pin connections.
 */
@Component
public class OutboundEgressPolicy {

    public static final Set<Integer> HTTP_PORTS = Set.of(80, 443, 8080, 8443);
    public static final Set<Integer> HTTPS_PORTS = Set.of(443, 8443);
    public static final Set<Integer> FTP_PORTS = Set.of(21, 22, 990);
    public static final Set<Integer> JDBC_PORTS = Set.of(1433, 1521, 2484, 3306, 5432, 9088, 50000, 50001);
    public static final Set<Integer> KERBEROS_PORTS = Set.of(88);
    public static final Set<Integer> MAIL_PORTS = Set.of(25, 465, 587);
    private static final Set<Integer> TOKEN_PORTS = Set.of(443);
    public static final Set<Integer> CONNECTION_TEST_PORTS = Set.of(
        21,
        22,
        25,
        80,
        389,
        443,
        465,
        587,
        636,
        990,
        993,
        995,
        1433,
        1521,
        1883,
        2484,
        3306,
        5432,
        5671,
        5672,
        6379,
        8080,
        8443,
        8883,
        9088,
        9092,
        27017,
        50000,
        50001,
        61616
    );

    private static final Pattern HOST_SYNTAX = Pattern.compile("^[a-z0-9._:-]{1,253}$");
    private static final Pattern IPV4_LITERAL = Pattern.compile("^\\d{1,3}(\\.\\d{1,3}){3}$");
    private static final Pattern JDBC_IDENTIFIER_PATTERN = Pattern.compile("^[A-Za-z0-9_.$@-]{1,128}$");
    private static final Pattern JDBC_INSTANCE_PATTERN = Pattern.compile("^[A-Za-z0-9_.-]{1,128}$");
    private static final Pattern TLS_PROTOCOL_PATTERN = Pattern.compile("^TLSv1(\\.[123])?$");

    @FunctionalInterface
    public interface DnsResolver {
        InetAddress[] resolve(String host) throws UnknownHostException;
    }

    public record ResolvedTarget(String host, InetAddress pinnedAddress, int port) {
        public String pinnedHostLiteral() {
            String literal = pinnedAddress.getHostAddress();
            return pinnedAddress instanceof Inet6Address ? "[" + literal + "]" : literal;
        }

        /**
         * Returns the pinned IP address for non-TLS connections (preventing DNS rebinding),
         * or preserves the hostname when TLS certificate hostname verification requires it.
         */
        public String connectHost(boolean preserveHostnameForTls) {
            if (preserveHostnameForTls && !isIpLiteral(host)) {
                return host;
            }
            return pinnedHostLiteral();
        }
    }

    private final ApplicationProperties applicationProperties;
    private final DnsResolver dnsResolver;

    @Autowired
    public OutboundEgressPolicy(ApplicationProperties applicationProperties) {
        this(applicationProperties, InetAddress::getAllByName);
    }

    public OutboundEgressPolicy(ApplicationProperties applicationProperties, DnsResolver dnsResolver) {
        this.applicationProperties = applicationProperties;
        this.dnsResolver = dnsResolver;
    }

    public ResolvedTarget validateUri(@Nullable String rawUri, Set<String> allowedSchemes, Set<Integer> standardPorts) {
        if (rawUri == null || rawUri.isBlank()) {
            throw new IllegalArgumentException("Target URL is missing");
        }

        URI uri;
        try {
            uri = URI.create(rawUri.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Target URL is invalid", e);
        }

        String scheme = uri.getScheme();
        if (scheme == null || allowedSchemes.stream().noneMatch(s -> s.equalsIgnoreCase(scheme))) {
            throw new IllegalArgumentException("Target URL scheme is not allowed");
        }

        if (uri.getRawUserInfo() != null) {
            throw new IllegalArgumentException("Target URL must not contain user info");
        }

        String rawHost = uri.getHost();
        if (rawHost == null || rawHost.isBlank()) {
            throw new IllegalArgumentException("Target URL must contain a valid host");
        }

        int port = uri.getPort();
        if (port == -1) {
            port = "https".equalsIgnoreCase(scheme) ? 443 : 80;
        }

        return validateHostPort(rawHost, port, standardPorts);
    }

    /** Validates an address that an OAuth2 access token is requested from. */
    public ResolvedTarget validateTokenUri(@Nullable String rawUri) {
        return validateUri(rawUri, Set.of("https"), TOKEN_PORTS);
    }

    /**
     * Parses a domain specification such as {@code example.com}, {@code example.com:8443}, or {@code [2001:db8::1]:443}
     * and validates it against the egress policy.
     */
    public ResolvedTarget validateDomainSpec(@Nullable String rawDomain, Set<Integer> standardPorts) {
        if (rawDomain == null || rawDomain.isBlank()) {
            throw new IllegalArgumentException("Target domain is missing");
        }

        String trimmed = rawDomain.trim();
        if (
            trimmed.contains("://") ||
            trimmed.contains("/") ||
            trimmed.contains("?") ||
            trimmed.contains("#") ||
            trimmed.contains("@") ||
            trimmed.contains("\\")
        ) {
            throw new IllegalArgumentException("Target domain must not contain a scheme, path, or user info");
        }

        String host;
        int port = 443;

        if (trimmed.startsWith("[")) {
            int closing = trimmed.indexOf(']');
            if (closing < 2) {
                throw new IllegalArgumentException("Invalid IPv6 host syntax");
            }
            host = trimmed.substring(1, closing);
            if (closing + 1 < trimmed.length()) {
                if (trimmed.charAt(closing + 1) != ':') {
                    throw new IllegalArgumentException("Invalid domain port syntax");
                }
                port = parsePort(trimmed.substring(closing + 2));
            }
        } else {
            int colon = trimmed.indexOf(':');
            if (colon >= 0) {
                if (trimmed.indexOf(':', colon + 1) >= 0) {
                    throw new IllegalArgumentException("IPv6 addresses with ports must use brackets");
                }
                host = trimmed.substring(0, colon);
                port = parsePort(trimmed.substring(colon + 1));
            } else {
                host = trimmed;
            }
        }

        return validateHostPort(host, port, standardPorts);
    }

    public ResolvedTarget validateHostPort(@Nullable String rawHost, int port, Set<Integer> standardPorts) {
        String normalizedHost = validateAndNormalizeHost(rawHost);

        if (port < 1 || port > 65535) {
            throw new IllegalArgumentException("Target port is out of range");
        }

        ApplicationProperties.Security.Egress egress = applicationProperties.getSecurity().getEgress();
        Set<Integer> permittedPorts = new LinkedHashSet<>(standardPorts);
        if (egress.getAllowedPorts() != null) {
            permittedPorts.addAll(egress.getAllowedPorts());
        }
        if (!permittedPorts.contains(port)) {
            throw new IllegalArgumentException("Target port " + port + " is not allowed by egress policy");
        }

        List<String> effectiveAllowList =
            egress.getAllowedHosts() == null
                ? List.of()
                : egress
                      .getAllowedHosts()
                      .stream()
                      .filter(h -> h != null && !h.isBlank())
                      .map(OutboundEgressPolicy::normalizeHost)
                      .toList();

        if (!effectiveAllowList.isEmpty() && !matchesAllowList(normalizedHost, effectiveAllowList)) {
            throw new IllegalArgumentException("Target host is not in the configured egress allow-list");
        }

        InetAddress[] addresses;
        try {
            addresses = dnsResolver.resolve(normalizedHost);
        } catch (UnknownHostException e) {
            throw new IllegalArgumentException("Target host could not be resolved", e);
        }

        if (addresses == null || addresses.length == 0) {
            throw new IllegalArgumentException("Target host resolved to no addresses");
        }

        // A host that got past a configured allow-list was named by the operator, so it may be on a private network,
        // but not on the Gateway's own machine
        boolean allowLoopback = egress.isAllowPrivateAddresses();
        boolean allowPrivate = allowLoopback || !effectiveAllowList.isEmpty();
        for (InetAddress address : addresses) {
            if (address == null || isBlockedAddress(address, allowPrivate) || (address.isLoopbackAddress() && !allowLoopback)) {
                throw new IllegalArgumentException("Target host resolves to a disallowed network address");
            }
        }

        return new ResolvedTarget(normalizedHost, addresses[0], port);
    }

    public static String validateJdbcDatabase(@Nullable String database) {
        if (database == null || database.isBlank()) {
            return "";
        }
        String trimmed = database.trim();
        if (!JDBC_IDENTIFIER_PATTERN.matcher(trimmed).matches()) {
            throw new IllegalArgumentException("Database name contains disallowed characters");
        }
        return trimmed;
    }

    public static String validateJdbcInstance(@Nullable String instance) {
        if (instance == null || instance.isBlank()) {
            return "";
        }
        String trimmed = instance.trim();
        if (!JDBC_INSTANCE_PATTERN.matcher(trimmed).matches()) {
            throw new IllegalArgumentException("Database instance name contains disallowed characters");
        }
        return trimmed;
    }

    public static String validateTlsProtocols(@Nullable String protocols) {
        if (protocols == null || protocols.isBlank()) {
            return "";
        }
        String[] parts = protocols.split(",");
        StringBuilder sanitized = new StringBuilder();
        for (String part : parts) {
            String trimmed = part.trim();
            if (!TLS_PROTOCOL_PATTERN.matcher(trimmed).matches()) {
                throw new IllegalArgumentException("TLS protocol value is not valid");
            }
            if (!sanitized.isEmpty()) {
                sanitized.append(',');
            }
            sanitized.append(trimmed);
        }
        return sanitized.toString();
    }

    static boolean isBlockedAddress(InetAddress address, boolean allowPrivateAddresses) {
        if (address.isAnyLocalAddress() || address.isLinkLocalAddress() || address.isMulticastAddress()) {
            return true;
        }
        if (address.isLoopbackAddress()) {
            return !allowPrivateAddresses; // 127.0.0.0/8 and ::1
        }
        if (!allowPrivateAddresses && address.isSiteLocalAddress()) {
            return true;
        }

        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            return isBlockedIpv4(bytes, allowPrivateAddresses);
        }
        if (bytes.length == 16) {
            return isBlockedIpv6(bytes, allowPrivateAddresses);
        }
        return true;
    }

    private static boolean isBlockedIpv4(byte[] bytes, boolean allowPrivateAddresses) {
        int b0 = bytes[0] & 0xFF;
        int b1 = bytes[1] & 0xFF;
        int b2 = bytes[2] & 0xFF;

        // Always blocked (unspecified, link-local / cloud metadata, documentation, benchmarking, multicast, reserved/broadcast)
        if (b0 == 0) {
            return true; // 0.0.0.0/8
        }
        if (b0 == 169 && b1 == 254) {
            return true; // 169.254.0.0/16 (link-local / cloud metadata)
        }
        if (b0 == 192 && b1 == 0 && (b2 == 0 || b2 == 2)) {
            return true; // 192.0.0.0/24 and 192.0.2.0/24
        }
        if (b0 == 198 && (b1 == 18 || b1 == 19)) {
            return true; // 198.18.0.0/15
        }
        if (b0 == 198 && b1 == 51 && b2 == 100) {
            return true; // 198.51.100.0/24
        }
        if (b0 == 203 && b1 == 0 && b2 == 113) {
            return true; // 203.0.113.0/24
        }
        if (b0 >= 224) {
            return true; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255 broadcast
        }

        if (!allowPrivateAddresses) {
            if (b0 == 10) {
                return true; // 10.0.0.0/8
            }
            if (b0 == 100 && (b1 & 0xC0) == 64) {
                return true; // 100.64.0.0/10 (CGNAT)
            }
            if (b0 == 127) {
                return true; // 127.0.0.0/8
            }
            if (b0 == 172 && b1 >= 16 && b1 <= 31) {
                return true; // 172.16.0.0/12
            }
            if (b0 == 192 && b1 == 168) {
                return true; // 192.168.0.0/16
            }
        }
        return false;
    }

    private static boolean isBlockedIpv6(byte[] bytes, boolean allowPrivateAddresses) {
        int b0 = bytes[0] & 0xFF;
        int b1 = bytes[1] & 0xFF;
        int b2 = bytes[2] & 0xFF;
        int b3 = bytes[3] & 0xFF;

        if (b0 == 0xFE && ((b1 & 0xC0) == 0x80 || (b1 & 0xC0) == 0xC0)) {
            return true; // fe80::/10 link-local and fec0::/10 deprecated site-local
        }
        if (b0 == 0xFF) {
            return true; // ff00::/8 multicast
        }
        if (b0 == 0x20 && b1 == 0x01 && b2 == 0x0D && b3 == 0xB8) {
            return true; // 2001:db8::/32 documentation
        }
        if (b0 == 0x20 && b1 == 0x01 && b2 == 0x00 && b3 == 0x00) {
            return true; // 2001::/32 Teredo, which embeds an IPv4 address
        }
        if (b0 == 0x01 && b1 == 0x00 && allZero(bytes, 2, 8)) {
            return true; // 100::/64 discard-only
        }
        if (!allowPrivateAddresses && (b0 & 0xFE) == 0xFC) {
            return true; // fc00::/7 unique local addresses
        }
        if (b0 == 0x00 && b1 == 0x64 && b2 == 0xFF && b3 == 0x9B) {
            if (allZero(bytes, 4, 12)) {
                return isBlockedIpv4(new byte[] { bytes[12], bytes[13], bytes[14], bytes[15] }, allowPrivateAddresses);
            }
            if (bytes[4] == 0x00 && bytes[5] == 0x01) {
                return !allowPrivateAddresses;
            }
        }
        if (allZero(bytes, 0, 10)) {
            boolean ipv4Mapped = (bytes[10] & 0xFF) == 0xFF && (bytes[11] & 0xFF) == 0xFF;
            boolean ipv4Compatible = bytes[10] == 0 && bytes[11] == 0;
            if (ipv4Mapped || ipv4Compatible) {
                return isBlockedIpv4(new byte[] { bytes[12], bytes[13], bytes[14], bytes[15] }, allowPrivateAddresses);
            }
        }
        if (b0 == 0x20 && b1 == 0x02) {
            return isBlockedIpv4(new byte[] { bytes[2], bytes[3], bytes[4], bytes[5] }, allowPrivateAddresses);
        }
        return false;
    }

    private static boolean allZero(byte[] bytes, int fromInclusive, int toExclusive) {
        for (int i = fromInclusive; i < toExclusive; i++) {
            if (bytes[i] != 0) {
                return false;
            }
        }
        return true;
    }

    private static String validateAndNormalizeHost(@Nullable String rawHost) {
        if (rawHost == null || rawHost.isBlank()) {
            throw new IllegalArgumentException("Target host is missing");
        }
        String normalized = normalizeHost(rawHost);
        if (normalized.isEmpty() || !HOST_SYNTAX.matcher(normalized).matches()) {
            throw new IllegalArgumentException("Target host is invalid");
        }
        if (normalized.startsWith(".") || normalized.startsWith("-") || normalized.contains("..")) {
            throw new IllegalArgumentException("Target host is invalid");
        }
        return normalized;
    }

    private static String normalizeHost(String host) {
        String normalized = host.trim().toLowerCase(Locale.ROOT);
        if (normalized.startsWith("[") && normalized.endsWith("]")) {
            normalized = normalized.substring(1, normalized.length() - 1);
        }
        while (normalized.endsWith(".")) {
            normalized = normalized.substring(0, normalized.length() - 1);
        }
        return normalized;
    }

    private static boolean isIpLiteral(String host) {
        return host.contains(":") || IPV4_LITERAL.matcher(host).matches();
    }

    private static int parsePort(String rawPort) {
        try {
            return Integer.parseInt(rawPort.trim());
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Target port is invalid", e);
        }
    }

    private static boolean matchesAllowList(String normalizedHost, Collection<String> allowedHosts) {
        for (String pattern : allowedHosts) {
            if (pattern.startsWith("*.") && pattern.length() > 2) {
                String suffix = pattern.substring(1);
                if (normalizedHost.endsWith(suffix) && normalizedHost.length() > suffix.length() && normalizedHost.charAt(0) != '.') {
                    return true;
                }
            } else if (normalizedHost.equals(pattern)) {
                return true;
            }
        }
        return false;
    }
}
