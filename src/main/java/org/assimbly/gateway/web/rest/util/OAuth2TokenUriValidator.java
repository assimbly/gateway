package org.assimbly.gateway.web.rest.util;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Collection;
import java.util.List;
import java.util.Locale;

/**
 * Validates outbound OAuth2 token endpoint URIs before opening an HTTP connection.
 * Requires HTTPS, rejects private/loopback/link-local/reserved IP ranges, and enforces
 * an optional allow-list of permitted hostnames. An allow-listed host may be on an internal
 * network, but never on a link-local (cloud metadata), wildcard or multicast address.
 */
public final class OAuth2TokenUriValidator {

    @FunctionalInterface
    public interface DnsResolver {
        InetAddress[] resolve(String host) throws UnknownHostException;
    }

    private OAuth2TokenUriValidator() {}

    public static URI validate(String uriToken, Collection<String> allowedHosts) {
        return validate(uriToken, allowedHosts, InetAddress::getAllByName);
    }

    public static URI validate(String uriToken, Collection<String> allowedHosts, DnsResolver dnsResolver) {
        if (uriToken == null || uriToken.isBlank()) {
            throw new IllegalArgumentException("OAuth2 token URI is missing");
        }

        URI uri;
        try {
            uri = URI.create(uriToken.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("OAuth2 token URI is invalid", e);
        }

        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            throw new IllegalArgumentException("OAuth2 token URI must use HTTPS");
        }

        if (uri.getRawUserInfo() != null) {
            throw new IllegalArgumentException("OAuth2 token URI must not contain user info");
        }

        String rawHost = uri.getHost();
        if (rawHost == null || rawHost.isBlank()) {
            throw new IllegalArgumentException("OAuth2 token URI must contain a valid host");
        }

        int port = uri.getPort();
        if (port != -1 && (port < 1 || port > 65535)) {
            throw new IllegalArgumentException("OAuth2 token URI contains an invalid port");
        }

        String normalizedHost = normalizeHost(rawHost);
        if (normalizedHost.isEmpty()) {
            throw new IllegalArgumentException("OAuth2 token URI must contain a valid host");
        }

        List<String> effectiveAllowList =
            allowedHosts == null
                ? List.of()
                : allowedHosts
                      .stream()
                      .filter(h -> h != null && !h.isBlank())
                      .map(OAuth2TokenUriValidator::normalizeHost)
                      .toList();

        boolean allowListed = matchesAllowList(normalizedHost, effectiveAllowList);
        if (!effectiveAllowList.isEmpty() && !allowListed) {
            throw new IllegalArgumentException("OAuth2 token URI host is not allowed");
        }

        InetAddress[] addresses;
        try {
            addresses = dnsResolver.resolve(rawHost);
        } catch (UnknownHostException e) {
            throw new IllegalArgumentException("OAuth2 token URI host could not be resolved", e);
        }

        if (addresses == null || addresses.length == 0) {
            throw new IllegalArgumentException("OAuth2 token URI host resolved to no addresses");
        }

        for (InetAddress address : addresses) {
            if (address == null || (allowListed ? isNeverAllowedAddress(address) : isBlockedAddress(address))) {
                throw new IllegalArgumentException("OAuth2 token URI resolves to a disallowed network address");
            }
        }

        return uri;
    }

    private static boolean isNeverAllowedAddress(InetAddress address) {
        return address.isAnyLocalAddress() || address.isLinkLocalAddress() || address.isMulticastAddress();
    }

    static boolean isBlockedAddress(InetAddress address) {
        if (isNeverAllowedAddress(address) || address.isLoopbackAddress() || address.isSiteLocalAddress()) {
            return true;
        }

        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            return isBlockedIpv4(bytes);
        }
        if (bytes.length == 16) {
            return isBlockedIpv6(bytes);
        }
        return true;
    }

    private static boolean isBlockedIpv4(byte[] bytes) {
        int b0 = bytes[0] & 0xFF;
        int b1 = bytes[1] & 0xFF;
        int b2 = bytes[2] & 0xFF;

        if (b0 == 0) {
            return true; // 0.0.0.0/8 ("this network")
        }
        if (b0 == 10) {
            return true; // 10.0.0.0/8 (RFC 1918)
        }
        if (b0 == 100 && (b1 & 0xC0) == 64) {
            return true; // 100.64.0.0/10 (RFC 6598 CGNAT)
        }
        if (b0 == 127) {
            return true; // 127.0.0.0/8 (loopback)
        }
        if (b0 == 169 && b1 == 254) {
            return true; // 169.254.0.0/16 (link-local / cloud metadata)
        }
        if (b0 == 172 && b1 >= 16 && b1 <= 31) {
            return true; // 172.16.0.0/12 (RFC 1918)
        }
        if (b0 == 192 && b1 == 0 && (b2 == 0 || b2 == 2)) {
            return true; // 192.0.0.0/24 (IETF) and 192.0.2.0/24 (TEST-NET-1)
        }
        if (b0 == 192 && b1 == 168) {
            return true; // 192.168.0.0/16 (RFC 1918)
        }
        if (b0 == 198 && (b1 == 18 || b1 == 19)) {
            return true; // 198.18.0.0/15 (benchmarking)
        }
        if (b0 == 198 && b1 == 51 && b2 == 100) {
            return true; // 198.51.100.0/24 (TEST-NET-2)
        }
        if (b0 == 203 && b1 == 0 && b2 == 113) {
            return true; // 203.0.113.0/24 (TEST-NET-3)
        }
        return b0 >= 224; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255 broadcast
    }

    private static boolean isBlockedIpv6(byte[] bytes) {
        int b0 = bytes[0] & 0xFF;
        int b1 = bytes[1] & 0xFF;
        int b2 = bytes[2] & 0xFF;
        int b3 = bytes[3] & 0xFF;

        if ((b0 & 0xFE) == 0xFC) {
            return true; // fc00::/7 unique local addresses
        }
        if (b0 == 0xFE && ((b1 & 0xC0) == 0x80 || (b1 & 0xC0) == 0xC0)) {
            return true; // fe80::/10 link-local and fec0::/10 deprecated site-local
        }
        if (b0 == 0xFF) {
            return true; // ff00::/8 multicast
        }
        if (b0 == 0x20 && b1 == 0x01 && b2 == 0x0D && b3 == 0xB8) {
            return true; // 2001:db8::/32 documentation
        }
        if (b0 == 0x01 && b1 == 0x00 && allZero(bytes, 2, 8)) {
            return true; // 100::/64 discard-only
        }
        if (b0 == 0x00 && b1 == 0x64 && b2 == 0xFF && b3 == 0x9B) {
            if (allZero(bytes, 4, 12)) {
                return isBlockedIpv4(new byte[] { bytes[12], bytes[13], bytes[14], bytes[15] }); // 64:ff9b::/96 NAT64
            }
            if (bytes[4] == 0x00 && bytes[5] == 0x01) {
                return true; // 64:ff9b:1::/48 local-use NAT64
            }
        }
        if (allZero(bytes, 0, 10)) {
            boolean ipv4Mapped = (bytes[10] & 0xFF) == 0xFF && (bytes[11] & 0xFF) == 0xFF;
            boolean ipv4Compatible = bytes[10] == 0 && bytes[11] == 0;
            if (ipv4Mapped || ipv4Compatible) {
                return isBlockedIpv4(new byte[] { bytes[12], bytes[13], bytes[14], bytes[15] });
            }
        }
        if (b0 == 0x20 && b1 == 0x02) {
            return isBlockedIpv4(new byte[] { bytes[2], bytes[3], bytes[4], bytes[5] }); // 2002::/16 6to4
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

    private static boolean matchesAllowList(String normalizedHost, List<String> allowedHosts) {
        for (String pattern : allowedHosts) {
            if (pattern.startsWith("*.") && pattern.length() > 2) {
                String suffix = pattern.substring(1); // includes leading '.'
                if (normalizedHost.endsWith(suffix) && normalizedHost.length() > suffix.length() && normalizedHost.charAt(0) != '.') {
                    return true;
                }
            } else if (normalizedHost.equals(pattern)) {
                return true;
            }
        }
        return false;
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
}
