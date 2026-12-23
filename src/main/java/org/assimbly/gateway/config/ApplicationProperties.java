package org.assimbly.gateway.config;

import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Properties specific to Gateway.
 * <p>
 * Properties are configured in the application.yml file.
 * See {@link tech.jhipster.config.JHipsterProperties} for a good example.
 */
@ConfigurationProperties(prefix = "application", ignoreUnknownFields = false)
public class ApplicationProperties {

    public final Info info = new Info();
    public final Documentation documentation = new Documentation();
    public final Gateway gateway = new Gateway();
    public final DeployDirectory deployDirectory = new DeployDirectory();
    public final Security security = new Security();

    public Info getInfo() {
        return info;
    }

    public Documentation getDocumentation() {
        return documentation;
    }

    public Gateway getGateway() {
        return gateway;
    }

    public DeployDirectory getDeployDirectory() {
        return deployDirectory;
    }

    public Security getSecurity() {
        return security;
    }

    /** What the Gateway opens up beyond its secure defaults. */
    public static class Security {

        /** Lets anyone create an account from the sign-in page. Off: an administrator adds users. */
        private boolean registration = false;

        /** Lets Prometheus scrape /management/prometheus without signing in. */
        private boolean publicPrometheus = false;

        /**
         * Optional allow-list of hostnames (exact host or {@code *.domain} suffix) for OAuth2 token endpoint requests.
         * Listed hosts may be on an internal network.
         */
        private List<String> oauth2AllowedTokenHosts = new ArrayList<>();

        /** Outbound egress policy for connection-testing, domain certificate-fetching and mail-sending endpoints. */
        private final Egress egress = new Egress();

        public boolean isRegistration() {
            return registration;
        }

        public void setRegistration(boolean registration) {
            this.registration = registration;
        }

        public boolean isPublicPrometheus() {
            return publicPrometheus;
        }

        public void setPublicPrometheus(boolean publicPrometheus) {
            this.publicPrometheus = publicPrometheus;
        }

        public List<String> getOauth2AllowedTokenHosts() {
            return oauth2AllowedTokenHosts;
        }

        public void setOauth2AllowedTokenHosts(List<String> oauth2AllowedTokenHosts) {
            this.oauth2AllowedTokenHosts = oauth2AllowedTokenHosts == null ? new ArrayList<>() : new ArrayList<>(oauth2AllowedTokenHosts);
        }

        public Egress getEgress() {
            return egress;
        }

        public static class Egress {

            /** Whether connection tests and mails may reach RFC 1918 / loopback / CGNAT private ranges (link-local/metadata stay blocked). */
            private boolean allowPrivateAddresses = false;

            /**
             * Optional allow-list of hostnames (exact host or {@code *.domain} suffix) for outbound requests.
             * Listed hosts may have a private address, but not a loopback one, also without {@link #allowPrivateAddresses}.
             */
            private List<String> allowedHosts = new ArrayList<>();

            /** Optional extra destination ports permitted in addition to each endpoint's standard service ports. */
            private List<Integer> allowedPorts = new ArrayList<>();

            public boolean isAllowPrivateAddresses() {
                return allowPrivateAddresses;
            }

            public void setAllowPrivateAddresses(boolean allowPrivateAddresses) {
                this.allowPrivateAddresses = allowPrivateAddresses;
            }

            public List<String> getAllowedHosts() {
                return allowedHosts;
            }

            public void setAllowedHosts(List<String> allowedHosts) {
                this.allowedHosts = allowedHosts == null ? new ArrayList<>() : new ArrayList<>(allowedHosts);
            }

            public List<Integer> getAllowedPorts() {
                return allowedPorts;
            }

            public void setAllowedPorts(List<Integer> allowedPorts) {
                this.allowedPorts = allowedPorts == null ? new ArrayList<>() : new ArrayList<>(allowedPorts);
            }
        }
    }

    public static class Info {

        private String version;

        public String getVersion() {
            return version;
        }

        public void setVersion(String version) {
            this.version = version;
        }
    }

    public static class Documentation {

        private String url;
        private String camelUrl;

        public String getUrl() {
            return url;
        }

        public void setUrl(String url) {
            this.url = url;
        }

        public String getCamelUrl() {
            return camelUrl;
        }

        public void setCamelUrl(String camelUrl) {
            this.camelUrl = camelUrl;
        }
    }

    public static class Gateway {

        private String name;
        private String baseDirectory;
        private boolean tracing;
        private boolean debugging;
        private boolean cache;
        /**
         * The tenant whose REST paths get the {@code /_<tenant>} prefix; none by default.
         * Tenant variables and the OAuth2 token exchange are bound to it, and refused without it.
         */
        private String tenant;
        /** Where the runtime serves REST Sources: Try it calls Operations there, and an OpenAPI export names its port. */
        private String restListenerUrl = "https://localhost:9001";
        /** Whether a new Gateway gets an example Flow and a default broker on its first start. */
        private boolean firstStartSetup = true;
        /** Whether the Gateway opens its Local URL in the default browser once started (ignored when headless or in a container). */
        private boolean openBrowser = true;
        /** Set by the Windows and Mac bundles: one Gateway per base directory, started from a tray / menu-bar icon. */
        private boolean desktop;

        public boolean getFirstStartSetup() {
            return firstStartSetup;
        }

        public void setFirstStartSetup(boolean firstStartSetup) {
            this.firstStartSetup = firstStartSetup;
        }

        public boolean getOpenBrowser() {
            return openBrowser;
        }

        public void setOpenBrowser(boolean openBrowser) {
            this.openBrowser = openBrowser;
        }

        public boolean getDesktop() {
            return desktop;
        }

        public void setDesktop(boolean desktop) {
            this.desktop = desktop;
        }

        public String getTenant() {
            return tenant;
        }

        public void setTenant(String tenant) {
            this.tenant = tenant;
        }

        public String getRestListenerUrl() {
            return restListenerUrl;
        }

        public void setRestListenerUrl(String restListenerUrl) {
            this.restListenerUrl = restListenerUrl;
        }

        public String getName() {
            return name;
        }

        public void setName(String name) {
            this.name = name;
        }

        public String getBaseDirectory() {
            return baseDirectory;
        }

        public void setBaseDirectory(String baseDirectory) {
            this.baseDirectory = baseDirectory;
        }

        public boolean getTracing() {
            return tracing;
        }

        public void setTracing(boolean tracing) {
            this.tracing = tracing;
        }

        public boolean getDebugging() {
            return debugging;
        }

        public void setDebugging(boolean debugging) {
            this.debugging = debugging;
        }

        public boolean getCache() {
            return cache;
        }

        public void setCache(boolean cache) {
            this.cache = cache;
        }
    }

    public static class DeployDirectory {

        private boolean deployOnStart;
        private boolean deployOnChange;

        public boolean getDeployOnStart() {
            return deployOnStart;
        }

        public void setDeployOnStart(boolean deployOnStart) {
            this.deployOnStart = deployOnStart;
        }

        public boolean getDeployOnChange() {
            return deployOnChange;
        }

        public void setDeployOnChange(boolean deployOnChange) {
            this.deployOnChange = deployOnChange;
        }
    }
}
