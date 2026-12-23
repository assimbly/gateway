package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.assimbly.gateway.config.ApplicationProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class OutboundEgressFilterTest {

    private final ApplicationProperties properties = new ApplicationProperties();
    private OutboundEgressFilter filter;

    @BeforeEach
    void setUp() throws Exception {
        InetAddress publicIp = InetAddress.getByAddress(new byte[] { 93, (byte) 184, (byte) 216, 34 });
        InetAddress metadataIp = InetAddress.getByName("169.254.169.254");
        InetAddress loopbackIp = InetAddress.getByName("127.0.0.1");
        InetAddress privateIp = InetAddress.getByName("10.0.0.15");

        OutboundEgressPolicy policy = new OutboundEgressPolicy(properties, host -> {
            if ("169.254.169.254".equals(host) || "metadata.local".equals(host)) {
                return new InetAddress[] { metadataIp };
            }
            if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
                return new InetAddress[] { loopbackIp };
            }
            if ("mail.internal".equals(host)) {
                return new InetAddress[] { privateIp };
            }
            return new InetAddress[] { publicIp };
        });
        filter = new OutboundEgressFilter(policy);
    }

    @Test
    void skipsUnrelatedEndpoints() {
        MockHttpServletRequest flows = new MockHttpServletRequest("GET", "/api/flows");
        MockHttpServletRequest regex = new MockHttpServletRequest("POST", "/api/validation/regex");

        assertThat(filter.shouldNotFilter(flows)).isTrue();
        assertThat(filter.shouldNotFilter(regex)).isTrue();
    }

    @Test
    void blocksAndAllowsUrlAndCertificateValidators() throws Exception {
        MockHttpServletRequest badUrl = new MockHttpServletRequest("GET", "/api/validation/url");
        badUrl.addParameter("httpUrl", "http://169.254.169.254/latest/meta-data/");
        MockHttpServletResponse badUrlResp = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean(false);

        filter.doFilter(badUrl, badUrlResp, (req, res) -> called.set(true));

        assertThat(badUrlResp.getStatus()).isEqualTo(400);
        assertThat(called.get()).isFalse();

        MockHttpServletRequest goodCert = new MockHttpServletRequest("GET", "/api/validation/certificate");
        goodCert.addParameter("httpsUrl", "https://api.example.com");
        MockHttpServletResponse goodCertResp = new MockHttpServletResponse();

        filter.doFilter(goodCert, goodCertResp, (req, res) -> called.set(true));

        assertThat(goodCertResp.getStatus()).isEqualTo(200);
        assertThat(called.get()).isTrue();
    }

    @Test
    void blocksAndAllowsConnectionPathValidator() throws Exception {
        MockHttpServletRequest badPort = new MockHttpServletRequest("GET", "/api/validation/connection/api.example.com/2375/1000");
        MockHttpServletResponse badPortResp = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean(false);

        filter.doFilter(badPort, badPortResp, (req, res) -> called.set(true));
        assertThat(badPortResp.getStatus()).isEqualTo(400);
        assertThat(called.get()).isFalse();

        MockHttpServletRequest goodConn = new MockHttpServletRequest("GET", "/api/validation/connection/api.example.com/443/1000");
        MockHttpServletResponse goodConnResp = new MockHttpServletResponse();

        filter.doFilter(goodConn, goodConnResp, (req, res) -> called.set(true));
        assertThat(goodConnResp.getStatus()).isEqualTo(200);
        assertThat(called.get()).isTrue();
    }

    @Test
    void filtersFtpAndSql2JsonBodiesAndPreservesBodyForDownstreamHandlers() throws Exception {
        MockHttpServletRequest badFtp = new MockHttpServletRequest("POST", "/api/validation/ftp");
        badFtp.setContent("{\"host\":\"127.0.0.1\",\"port\":21,\"protocol\":\"ftp\"}".getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse badFtpResp = new MockHttpServletResponse();

        filter.doFilter(badFtp, badFtpResp, (req, res) -> {
            throw new AssertionError("Disallowed FTP host must not reach handler");
        });
        assertThat(badFtpResp.getStatus()).isEqualTo(400);

        String validFtpBody = "{\"host\":\"ftp.example.com\",\"port\":22,\"protocol\":\"sftp\"}";
        MockHttpServletRequest goodFtp = new MockHttpServletRequest("POST", "/api/validation/ftp");
        goodFtp.setContent(validFtpBody.getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse goodFtpResp = new MockHttpServletResponse();
        AtomicReference<String> downstreamBody = new AtomicReference<>();

        filter.doFilter(goodFtp, goodFtpResp, (req, res) ->
            downstreamBody.set(new String(req.getInputStream().readAllBytes(), StandardCharsets.UTF_8))
        );
        assertThat(goodFtpResp.getStatus()).isEqualTo(200);
        assertThat(downstreamBody.get()).isEqualTo(validFtpBody);

        MockHttpServletRequest badSql2 = new MockHttpServletRequest("POST", "/api/validation/sql2");
        badSql2.setContent(
            "{\"dbtype\":\"mysql\",\"host\":\"db.example.com\",\"port\":\"3306\",\"dbname\":\"app?autoDeserialize=true\"}".getBytes(
                StandardCharsets.UTF_8
            )
        );
        MockHttpServletResponse badSql2Resp = new MockHttpServletResponse();
        filter.doFilter(badSql2, badSql2Resp, (req, res) -> {
            throw new AssertionError("Injected SQL2 dbname must not reach handler");
        });
        assertThat(badSql2Resp.getStatus()).isEqualTo(400);
    }

    @Test
    void allowsMailServersOnStandardPortsAndPreservesTheMail() throws Exception {
        String large = "x".repeat(200 * 1024);
        for (String mail : List.of(
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":587,\"body\":\"" + large + "\"}",
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":\"25\"}",
            "{\"protocol\":\"smtps\",\"host\":\"smtp.example.com\",\"port\":465}",
            "{\"protocol\":\"smtps\",\"host\":\"smtp.example.com\"}",
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":0,\"serviceAccount\":{}}",
            mailWithTokenUri("https://oauth2.example.com/token")
        )) {
            assertMailReachesHandler(mail);
        }
    }

    @Test
    void blocksMailToDisallowedTargets() throws Exception {
        for (String mail : List.of(
            "{\"protocol\":\"smtp\",\"host\":\"127.0.0.1\",\"port\":25}",
            "{\"protocol\":\"smtp\",\"host\":\"metadata.local\",\"port\":587}",
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":6379}",
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":-25}",
            "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com/x?y=z\",\"port\":25}",
            "{\"protocol\":\"smtp\",\"port\":25}",
            "{\"protocol\":\"imap\",\"host\":\"smtp.example.com\",\"port\":25}",
            "{\"protocol\":\"SMTP\",\"host\":\"smtp.example.com\",\"port\":25}",
            "{\"host\":\"smtp.example.com\",\"port\":25}",
            mailWithTokenUri("http://oauth2.example.com/token"),
            mailWithTokenUri("https://oauth2.example.com:8443/token"),
            mailWithTokenUri("https://169.254.169.254/token"),
            "not json"
        )) {
            assertBlocked(mailRequest("/api/email/send", mail));
        }
        assertBlocked(mailRequest("/api/%65mail/send", "{\"protocol\":\"smtp\",\"host\":\"127.0.0.1\",\"port\":25}"));
    }

    @Test
    void blocksMailFieldsThatWouldAddEndpointOptions() throws Exception {
        String option = "mail.smtp.proxy.host=127.0.0.1";
        for (String contentType : List.of("text/plain&" + option, "RAW(x)&" + option, "${body}", "text/plain+language:simple:x")) {
            assertBlocked(mailRequest("/api/email/send", mailWithField("contentType", contentType)));
        }
        for (String field : List.of("username", "password", "from", "to", "subject")) {
            for (String value : List.of("x)&" + option, "${body}", "$simple{body}", "{{some.property}}")) {
                assertBlocked(mailRequest("/api/email/send", mailWithField(field, value)));
            }
        }

        assertMailReachesHandler(mailWithField("contentType", "text/html; charset=UTF-8"));
        assertMailReachesHandler(mailWithField("subject", "Costs & benefits (50%) for $5 {draft}"));
        assertMailReachesHandler(mailWithField("password", "p&q)r$s{t}"));
        assertMailReachesHandler(mailWithField("to", "John <john@example.com>, jane@example.com"));
    }

    @Test
    void checksTheDefaultTokenHostUnlessBasicAuthenticationIsUsed() throws Exception {
        String oauth = "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":587,\"typeAuth\":\"oauth\",\"serviceAccount\":{}}";
        String basic = "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":587,\"typeAuth\":\"Basic\"}";
        properties.getSecurity().getEgress().setAllowedHosts(List.of("smtp.example.com"));
        assertBlocked(mailRequest("/api/email/send", oauth));
        assertMailReachesHandler(basic);

        properties.getSecurity().getEgress().setAllowedHosts(List.of("smtp.example.com", "oauth2.googleapis.com"));
        assertMailReachesHandler(oauth);
    }

    @Test
    void allowsAnInternalMailServerOnceConfigured() throws Exception {
        String mail = "{\"protocol\":\"smtp\",\"host\":\"mail.internal\",\"port\":2525,\"typeAuth\":\"basic\"}";
        assertBlocked(mailRequest("/api/email/send", mail));

        properties.getSecurity().getEgress().setAllowPrivateAddresses(true);
        assertBlocked(mailRequest("/api/email/send", mail));

        properties.getSecurity().getEgress().setAllowedPorts(List.of(2525));
        assertMailReachesHandler(mail);

        properties.getSecurity().getEgress().setAllowPrivateAddresses(false);
        assertBlocked(mailRequest("/api/email/send", mail));
        properties.getSecurity().getEgress().setAllowedHosts(List.of("mail.internal"));
        assertMailReachesHandler(mail);
    }

    @Test
    void filtersDomainCertificateEndpoints() throws Exception {
        MockHttpServletRequest badDomain = new MockHttpServletRequest("POST", "/api/certificates/domain/169.254.169.254");
        MockHttpServletResponse badResp = new MockHttpServletResponse();

        filter.doFilter(badDomain, badResp, (req, res) -> {
            throw new AssertionError("Disallowed domain must not reach handler");
        });
        assertThat(badResp.getStatus()).isEqualTo(400);

        MockHttpServletRequest goodDomain = new MockHttpServletRequest("PUT", "/api/certificates/domain/api.example.com");
        MockHttpServletResponse goodResp = new MockHttpServletResponse();
        AtomicBoolean called = new AtomicBoolean(false);

        filter.doFilter(goodDomain, goodResp, (req, res) -> called.set(true));
        assertThat(goodResp.getStatus()).isEqualTo(200);
        assertThat(called.get()).isTrue();
    }

    @Test
    void checksHeadRequestsAndEncodedPathsLikeTheHandlersTheyReach() throws Exception {
        MockHttpServletRequest head = new MockHttpServletRequest("HEAD", "/api/validation/url");
        MockHttpServletRequest encoded = new MockHttpServletRequest("GET", "/api/validation/%75rl");
        MockHttpServletRequest withContext = new MockHttpServletRequest("GET", "/gateway/api/validation/%75rl");
        withContext.setContextPath("/gateway");

        for (MockHttpServletRequest request : List.of(head, encoded, withContext)) {
            request.addParameter("httpUrl", "http://169.254.169.254/");
            assertBlocked(request);
        }
        assertBlocked(new MockHttpServletRequest("HEAD", "/api/validation/connection/127.0.0.1/443/1000"));
        assertBlocked(new MockHttpServletRequest("GET", "/api/validation/connection/%3127.0.0.1/443/1000"));
        assertBlocked(new MockHttpServletRequest("POST", "/api/certificates/%64omain/127.0.0.1"));
    }

    private static String mailWithTokenUri(String tokenUri) {
        return "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":587,\"serviceAccount\":{\"token_uri\":\"" + tokenUri + "\"}}";
    }

    private static String mailWithField(String field, String value) {
        return "{\"protocol\":\"smtp\",\"host\":\"smtp.example.com\",\"port\":587,\"" + field + "\":\"" + value + "\"}";
    }

    private static MockHttpServletRequest mailRequest(String path, String mail) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setContent(mail.getBytes(StandardCharsets.UTF_8));
        return request;
    }

    private void assertMailReachesHandler(String mail) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> downstreamBody = new AtomicReference<>();

        filter.doFilter(mailRequest("/api/email/send", mail), response, (req, res) ->
            downstreamBody.set(new String(req.getInputStream().readAllBytes(), StandardCharsets.UTF_8))
        );

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(downstreamBody.get()).isEqualTo(mail);
    }

    @Test
    void blocksRepeatedParameters() throws Exception {
        MockHttpServletRequest url = new MockHttpServletRequest("GET", "/api/validation/url");
        url.addParameter("httpUrl", "http://api.example.com", "@169.254.169.254/latest/meta-data/");
        assertBlocked(url);

        MockHttpServletRequest certificate = new MockHttpServletRequest("GET", "/api/validation/certificate");
        certificate.addParameter("httpsUrl", "https://api.example.com", "@169.254.169.254/");
        assertBlocked(certificate);

        for (String repeated : List.of("host", "port", "database", "instance", "enabledTLSProtocols")) {
            MockHttpServletRequest jdbc = new MockHttpServletRequest("GET", "/api/validation/jdbc");
            jdbc.addParameter("host", "db.example.com");
            jdbc.addParameter("port", "3306");
            jdbc.setParameter(repeated, valuesTwice(jdbc.getParameter(repeated)));
            assertBlocked(jdbc);
        }
    }

    private static String[] valuesTwice(String value) {
        String repeated = value == null ? "" : value;
        return new String[] { repeated, repeated };
    }

    private void assertBlocked(MockHttpServletRequest request) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (req, res) -> {
            throw new AssertionError(request.getMethod() + " " + request.getRequestURI() + " must not reach the handler");
        });

        assertThat(response.getStatus()).isEqualTo(400);
    }
}
