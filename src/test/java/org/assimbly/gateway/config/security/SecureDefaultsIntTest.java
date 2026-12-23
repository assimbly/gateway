package org.assimbly.gateway.config.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import jakarta.servlet.Filter;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.assimbly.gateway.GatewayApp;
import org.assimbly.gateway.config.OpenApiDocsConfiguration;
import org.assimbly.gateway.config.OpenApiGroupsConfiguration;
import org.assimbly.gateway.config.SwaggerConfiguration;
import org.assimbly.gateway.config.SwaggerUiGroupsOrderAdvice;
import org.assimbly.gateway.repository.UserRepository;
import org.assimbly.gateway.security.jwt.TokenProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springdoc.webmvc.api.OpenApiWebMvcResource;
import org.springdoc.webmvc.ui.SwaggerConfigResource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.actuate.info.Info;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

/** Outside dev, a Gateway is locked down: no open registration, management for administrators, no default passwords. */
@SpringBootTest(classes = GatewayApp.class)
class SecureDefaultsIntTest {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private TokenProvider tokenProvider;

    @Autowired
    private PasswordChangeGate gate;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RegistrationInfoContributor registrationInfo;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        Filter securityFilterChain = context.getBean("springSecurityFilterChain", Filter.class);
        mockMvc = MockMvcBuilders.webAppContextSetup(context).addFilters(securityFilterChain).build();
    }

    @AfterEach
    void openTheGate() {
        gate.clear("operator");
    }

    @Test
    void theDefaultAccountsMustChooseANewPassword() {
        assertThat(gate.isRequired("admin")).isTrue();
        assertThat(gate.isRequired("user")).isTrue();
        assertThat(userRepository.findOneByLogin("admin")).hasValueSatisfying(admin ->
            assertThat(admin.isPasswordChangeRequired()).isTrue()
        );
    }

    @Test
    void aUserWithADefaultPasswordCanOnlyChooseANewOne() throws Exception {
        gate.require("operator");
        String token = token("operator", "ROLE_USER");

        mockMvc
            .perform(get("/api/flows").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.type").value(PasswordChangeFilter.PROBLEM_TYPE));
        mockMvc.perform(get("/management/info").header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isOk());

        // What choosing a new password needs stays open (the operator has no account here, so it isn't found)
        mockMvc
            .perform(get("/api/account").header(HttpHeaders.AUTHORIZATION, bearer(token)))
            .andExpect(result -> assertThat(result.getResponse().getStatus()).isNotEqualTo(403));
        mockMvc
            .perform(
                post("/api/account/change-password")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"currentPassword\":\"operator\",\"newPassword\":\"a-new-password\"}")
            )
            .andExpect(result -> assertThat(result.getResponse().getStatus()).isNotEqualTo(403));

        gate.clear("operator");
        mockMvc.perform(get("/api/flows").header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isOk());
    }

    @Test
    void nobodyCanRegisterThemselves() throws Exception {
        String body = "{\"login\":\"stranger\",\"email\":\"stranger@example.com\",\"password\":\"stranger-password\"}";
        mockMvc.perform(post("/api/register").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isUnauthorized());
        mockMvc
            .perform(
                post("/api/register")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER")))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(body)
            )
            .andExpect(status().isNotFound());
        assertThat(userRepository.findOneByLogin("stranger")).isEmpty();
    }

    @Test
    void managementIsForAdministrators() throws Exception {
        for (String endpoint : List.of(
            "/management/env",
            "/management/jolokia",
            "/management/metrics",
            "/management/prometheus",
            "/management/loggers"
        )) {
            mockMvc.perform(get(endpoint)).andExpect(status().isUnauthorized());
            mockMvc
                .perform(get(endpoint).header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER"))))
                .andExpect(status().isForbidden());
        }
        mockMvc
            .perform(get("/management/env").header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER", "ROLE_ADMIN"))))
            .andExpect(status().isOk());
    }

    @Test
    void userAdministrationIsForAdministrators() throws Exception {
        assertForAdministratorsOnly(SecureDefaultsIntTest::userAdministration);
    }

    @Test
    void tryingAScriptIsForAdministrators() throws Exception {
        assertForAdministratorsOnly(SecureDefaultsIntTest::scriptTrials);

        // The other validations are for every user
        mockMvc
            .perform(
                get("/api/validation/cron")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER")))
                    .param("expression", "0 0 12 * * ?")
                    .accept(MediaType.APPLICATION_JSON)
            )
            .andExpect(status().isNoContent());
    }

    @Test
    void loadingFlowsAndSendingMessagesIsForAdministrators() throws Exception {
        assertForAdministratorsOnly(SecureDefaultsIntTest::flowLoadsAndMessages);
    }

    @Test
    void savingFlowsIsForAdministrators() throws Exception {
        assertForAdministratorsOnly(SecureDefaultsIntTest::flowWrites);
    }

    @Test
    void managingBrokersAndCertificatesIsForAdministrators() throws Exception {
        assertForAdministratorsOnly(SecureDefaultsIntTest::brokerAndCertificateWrites);
        assertForAdministratorsOnly(SecureDefaultsIntTest::brokerAndIntegrationOperations);

        // Every user can read them, and count messages (it lacks an Accept header, so it doesn't reach the Broker)
        String token = token("operator", "ROLE_USER");
        for (String endpoint : List.of("/api/brokers", "/api/queues", "/api/topics", "/api/certificate-resources")) {
            mockMvc.perform(get(endpoint).header(HttpHeaders.AUTHORIZATION, bearer(token))).andExpect(status().isOk());
        }
        mockMvc
            .perform(post("/api/brokers/classic/messages/count").header(HttpHeaders.AUTHORIZATION, bearer(token)).content("x"))
            .andExpect(status().isBadRequest());
    }

    @Test
    void aNewPasswordNeedsTwelveCharactersOfAnyKind() throws Exception {
        String token = token("operator", "ROLE_USER");

        mockMvc
            .perform(
                post("/api/account/change-password")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"currentPassword\":\"operator\",\"newPassword\":\"elevenchars\"}")
            )
            .andExpect(status().isBadRequest());
        mockMvc
            .perform(
                post("/api/account/change-password")
                    .header(HttpHeaders.AUTHORIZATION, bearer(token))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"currentPassword\":\"operator\",\"newPassword\":\"twelve chars\"}")
            )
            .andExpect(result -> assertThat(result.getResponse().getStatus()).isNotEqualTo(400));
    }

    @Test
    void theSignInPageTellsOnlyAFirstTimeUserOnThisComputerHowToSignIn() throws Exception {
        mockMvc.perform(get("/api/account/first-sign-in")).andExpect(status().isOk()).andExpect(content().string("true"));
        mockMvc
            .perform(
                get("/api/account/first-sign-in").with(request -> {
                    request.setRemoteAddr("192.168.1.20");
                    return request;
                })
            )
            .andExpect(content().string("false"));

        gate.clear("admin");
        try {
            mockMvc.perform(get("/api/account/first-sign-in")).andExpect(content().string("false"));
        } finally {
            gate.require("admin");
        }
    }

    @Test
    void whetherTheGatewayIsUpStaysPublic() throws Exception {
        mockMvc.perform(get("/management/health")).andExpect(status().isOk());
        mockMvc.perform(get("/management/info")).andExpect(status().isOk());
    }

    @Test
    void theSignInPageIsToldThatRegistrationIsOff() {
        Info.Builder info = new Info.Builder();
        registrationInfo.contribute(info);

        assertThat(info.build().get("registration")).isEqualTo(false);
    }

    @Test
    void springDocAndSwaggerAreDisabledByDefault() throws Exception {
        assertThat(context.getBeanNamesForType(OpenApiGroupsConfiguration.class)).isEmpty();
        assertThat(context.getBeanNamesForType(OpenApiDocsConfiguration.class)).isEmpty();
        assertThat(context.getBeanNamesForType(SwaggerConfiguration.class)).isEmpty();
        assertThat(context.getBeanNamesForType(SwaggerUiGroupsOrderAdvice.class)).isEmpty();
        assertThat(context.getBeanNamesForType(OpenApiWebMvcResource.class)).isEmpty();
        assertThat(context.getBeanNamesForType(SwaggerConfigResource.class)).isEmpty();

        mockMvc.perform(get("/v3/api-docs")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/swagger-ui/index.html")).andExpect(status().isUnauthorized());

        String adminToken = token("operator", "ROLE_USER", "ROLE_ADMIN");
        mockMvc.perform(get("/v3/api-docs").header(HttpHeaders.AUTHORIZATION, bearer(adminToken))).andExpect(status().isNotFound());
        mockMvc
            .perform(get("/swagger-ui/index.html").header(HttpHeaders.AUTHORIZATION, bearer(adminToken)))
            .andExpect(status().isNotFound());
    }

    /** A request can be sent once, so every role gets new ones. */
    private void assertForAdministratorsOnly(Supplier<Map<MockHttpServletRequestBuilder, HttpStatus>> requests) throws Exception {
        for (MockHttpServletRequestBuilder request : requests.get().keySet()) {
            mockMvc.perform(request).andExpect(status().isUnauthorized());
        }
        for (MockHttpServletRequestBuilder request : requests.get().keySet()) {
            mockMvc
                .perform(request.header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER"))))
                .andExpect(status().isForbidden());
        }
        for (Map.Entry<MockHttpServletRequestBuilder, HttpStatus> request : requests.get().entrySet()) {
            mockMvc
                .perform(request.getKey().header(HttpHeaders.AUTHORIZATION, bearer(token("operator", "ROLE_USER", "ROLE_ADMIN"))))
                .andExpect(status().is(request.getValue().value()));
        }
    }

    /** Saves are sent as an image, and deletes without an id that is a number, so an administrator changes nothing either. */
    private static Map<MockHttpServletRequestBuilder, HttpStatus> flowWrites() {
        Stream<MockHttpServletRequestBuilder> saves = Stream.concat(
            Stream.of(
                "/api/flows",
                "/api/flows/0/test-runs",
                "/api/step",
                "/api/steps",
                "/api/link",
                "/api/routes",
                "/api/messages",
                "/api/header",
                "/api/connections",
                "/api/connection-keys",
                "/api/environment-variables",
                "/api/integrations",
                "/api/environment/0",
                "/api/environment/0/flow/0",
                "/api/import/flow",
                "/api/import/camel",
                "/api/import/script",
                "/api/mapper/preview",
                "/api/mappers",
                "/api/apis",
                "/api/apis/import",
                "/api/apis/0/operations",
                "/api/apis/0/operations/0/try"
            ).map(endpoint -> post(endpoint)),
            Stream.of(
                "/api/flows",
                "/api/step",
                "/api/steps",
                "/api/link",
                "/api/routes",
                "/api/messages",
                "/api/header",
                "/api/connections",
                "/api/connection-keys",
                "/api/environment-variables",
                "/api/integrations",
                "/api/mappers/0",
                "/api/apis/0",
                "/api/apis/0/operations/0"
            ).map(endpoint -> put(endpoint))
        );
        Stream<MockHttpServletRequestBuilder> deletes = Stream.of(
            "/api/flows/nobody",
            "/api/steps",
            "/api/steps/nobody",
            "/api/link/nobody",
            "/api/link/bystepid/nobody",
            "/api/routes/nobody",
            "/api/messages/nobody",
            "/api/header/nobody",
            "/api/connections/nobody",
            "/api/connection-keys/nobody",
            "/api/environment-variables/nobody",
            "/api/integrations/nobody",
            "/api/mappers/nobody",
            "/api/apis/nobody",
            "/api/apis/nobody/operations/nobody"
        ).map(endpoint -> delete(endpoint));

        Map<MockHttpServletRequestBuilder, HttpStatus> requests = new HashMap<>();
        saves.forEach(request -> requests.put(request.contentType(MediaType.IMAGE_PNG).content("x"), HttpStatus.UNSUPPORTED_MEDIA_TYPE));
        deletes.forEach(request -> requests.put(request, HttpStatus.BAD_REQUEST));
        return requests;
    }

    /** Like {@link #flowWrites}, an administrator changes nothing either: the keystore of the deletes doesn't exist. */
    private static Map<MockHttpServletRequestBuilder, HttpStatus> brokerAndCertificateWrites() {
        Map<MockHttpServletRequestBuilder, HttpStatus> requests = new HashMap<>();
        for (String endpoint : List.of("/api/brokers", "/api/queues", "/api/topics", "/api/certificate-resources")) {
            requests.put(post(endpoint).contentType(MediaType.IMAGE_PNG).content("x"), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
            requests.put(put(endpoint).contentType(MediaType.IMAGE_PNG).content("x"), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
            requests.put(delete(endpoint + "/nobody"), HttpStatus.BAD_REQUEST);
        }
        for (String endpoint : List.of("/api/certificates/nobody", "/api/certificates/identity/nobody")) {
            requests.put(post(endpoint).contentType(MediaType.IMAGE_PNG).content("x"), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
            requests.put(put(endpoint).contentType(MediaType.IMAGE_PNG).content("x"), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
            requests.put(delete(endpoint).header("keystoreName", "nokeystore"), HttpStatus.OK);
        }
        requests.put(delete("/api/certificates/expired").header("keystoreName", "nokeystore"), HttpStatus.BAD_REQUEST);
        return requests;
    }

    /** Without an Accept header or another required value, so none of them reaches a Broker, a host or the Integration. */
    private static Map<MockHttpServletRequestBuilder, HttpStatus> brokerAndIntegrationOperations() {
        Stream<MockHttpServletRequestBuilder> reads = Stream.of(
            "/api/brokers/0/start",
            "/api/brokers/0/stop",
            "/api/brokers/0/restart",
            "/api/integration/start",
            "/api/integration/stop"
        ).map(endpoint -> get(endpoint));
        Stream<MockHttpServletRequestBuilder> posts = Stream.of(
            "/api/brokers/0/configure",
            "/api/brokers/classic/queue/nobody",
            "/api/brokers/classic/queue/nobody/clear",
            "/api/brokers/classic/queues/clear",
            "/api/brokers/classic/topic/nobody",
            "/api/brokers/classic/topic/nobody/clear",
            "/api/brokers/classic/topics/clear",
            "/api/brokers/classic/message/nobody/send",
            "/api/brokers/classic/message/nobody/nobody/0",
            "/api/brokers/classic/messages/nobody/nobody",
            "/api/certificates/identity/generate",
            "/api/integration/basedirectory",
            "/api/integration/collectors/add",
            "/api/integration/collector/0/add",
            "/api/integration/list/soap/action"
        ).map(endpoint -> post(endpoint).contentType(MediaType.TEXT_PLAIN).content("x"));
        Stream<MockHttpServletRequestBuilder> llmTrials = Stream.of("/api/integration/llm/models", "/api/integration/llm/validate").map(
            endpoint -> post(endpoint).contentType(MediaType.APPLICATION_JSON).content("{}")
        );
        Stream<MockHttpServletRequestBuilder> deletes = Stream.of(
            "/api/brokers/classic/queue/nobody",
            "/api/brokers/classic/topic/nobody",
            "/api/brokers/classic/message/nobody/0",
            "/api/brokers/classic/messages/nobody",
            "/api/integration/collectors/remove",
            "/api/integration/collector/0/remove"
        ).map(endpoint -> delete(endpoint));

        return Stream.of(reads, posts, llmTrials, deletes)
            .flatMap(requests -> requests)
            .collect(Collectors.toMap(request -> request, _ -> HttpStatus.BAD_REQUEST));
    }

    /** Without a definition or an address, so none of them loads or sends anything. */
    private static Map<MockHttpServletRequestBuilder, HttpStatus> flowLoadsAndMessages() {
        return Stream.of(
            "/api/integration/flow/nobody/configure",
            "/api/integration/flow/nobody/install",
            "/api/integration/flow/nobody/test",
            "/api/integration/route/nobody/install",
            "/api/integration/send/1",
            "/api/integration/sendrequest"
        ).collect(
            Collectors.toMap(
                endpoint -> post(endpoint).contentType(MediaType.APPLICATION_XML).accept(MediaType.APPLICATION_JSON),
                _ -> HttpStatus.BAD_REQUEST
            )
        );
    }

    private static Map<MockHttpServletRequestBuilder, HttpStatus> scriptTrials() {
        String script = "{\"exchange\":{\"body\":\"world\"},\"script\":{\"language\":\"mustache\",\"script\":\"Hello {{body}}\"}}";
        String stylesheet = "{\"xsltBody\":\"<xsl:stylesheet version='3.0' xmlns:xsl='http://www.w3.org/1999/XSL/Transform'/>\"}";
        return Map.of(
            post("/api/validation/script").contentType(MediaType.APPLICATION_JSON).accept(MediaType.APPLICATION_JSON).content(script),
            HttpStatus.OK,
            post("/api/validation/xslt").contentType(MediaType.APPLICATION_JSON).accept(MediaType.APPLICATION_JSON).content(stylesheet),
            HttpStatus.OK
        );
    }

    /** Every operation with what an administrator gets. They name a user that doesn't exist, so none of them changes anything. */
    private static Map<MockHttpServletRequestBuilder, HttpStatus> userAdministration() {
        String body = "{\"id\":999999,\"login\":\"nobody\",\"email\":\"nobody@example.com\",\"authorities\":[\"ROLE_USER\"]}";
        return Map.of(
            get("/api/admin/users"),
            HttpStatus.OK,
            get("/api/admin/users/nobody"),
            HttpStatus.NOT_FOUND,
            // A new user can't have an id yet
            post("/api/admin/users").contentType(MediaType.APPLICATION_JSON).content(body),
            HttpStatus.BAD_REQUEST,
            put("/api/admin/users").contentType(MediaType.APPLICATION_JSON).content(body),
            HttpStatus.NOT_FOUND,
            delete("/api/admin/users/nobody"),
            HttpStatus.NO_CONTENT
        );
    }

    private String token(String login, String... authorities) {
        return tokenProvider.createToken(
            new UsernamePasswordAuthenticationToken(login, null, Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList()),
            false
        );
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }
}
