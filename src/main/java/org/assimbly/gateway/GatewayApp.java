package org.assimbly.gateway;

import jakarta.annotation.PostConstruct;
import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.lang.reflect.Field;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import org.apache.commons.lang3.StringUtils;
import org.assimbly.gateway.config.ApplicationProperties;
import org.assimbly.gateway.config.CommandsUtil;
import org.assimbly.gateway.config.DefaultProfileUtil;
import org.assimbly.gateway.config.DesktopTray;
import org.assimbly.gateway.config.EncryptionProperties;
import org.assimbly.gateway.config.SingleInstance;
import org.assimbly.gateway.config.security.SecuritySummary;
import org.assimbly.util.BaseDirectory;
import org.assimbly.util.EncryptionUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.liquibase.autoconfigure.LiquibaseProperties;
import org.springframework.core.env.Environment;
import tech.jhipster.config.JHipsterConstants;

// @SpringBootApplication
@SpringBootApplication(scanBasePackages = { "org.assimbly.gateway", "org.assimbly.brokerrest", "org.assimbly.integrationrest" })
@EnableConfigurationProperties({ LiquibaseProperties.class, ApplicationProperties.class, EncryptionProperties.class })
public class GatewayApp {

    protected static Logger log = LoggerFactory.getLogger(GatewayApp.class);

    private final Environment env;

    public GatewayApp(Environment env) {
        this.env = env;
    }

    /**
     * Initializes gateway.
     * <p>
     * Spring profiles can be configured with a program argument --spring.profiles.active=your-active-profile
     * <p>
     * You can find more information on how profiles work with JHipster on <a href="https://www.jhipster.tech/profiles/">https://www.jhipster.tech/profiles/</a>.
     */
    @PostConstruct
    public void initApplication() {
        Collection<String> activeProfiles = Arrays.asList(env.getActiveProfiles());
        if (
            activeProfiles.contains(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT) &&
            activeProfiles.contains(JHipsterConstants.SPRING_PROFILE_PRODUCTION)
        ) {
            log.error(
                "You have misconfigured your application! It should not run " + "with both the 'dev' and 'prod' profiles at the same time."
            );
        }
        if (
            activeProfiles.contains(JHipsterConstants.SPRING_PROFILE_DEVELOPMENT) &&
            activeProfiles.contains(JHipsterConstants.SPRING_PROFILE_CLOUD)
        ) {
            log.error(
                "You have misconfigured your application! It should not " + "run with both the 'dev' and 'cloud' profiles at the same time."
            );
        }
    }

    /**
     * Main method, used to run the application.
     *
     * @param args the command line arguments
     */
    public static void main(String[] args) {
        markUnsafeWarningShown();

        boolean startApplication = CommandsUtil.parseParameters(args);

        if (startApplication) {
            SpringApplication app = new SpringApplication(GatewayApp.class);

            app.setBannerMode(Banner.Mode.OFF);
            app.setLogStartupInfo(false);

            DefaultProfileUtil.addDefaultProfile(app);

            // The bundles start without a console window, so a tray icon shows the start and offers Stop
            boolean desktop = Boolean.getBoolean("application.gateway.desktop");
            DesktopTray tray = desktop ? DesktopTray.showWhenStarting(app) : null;

            Environment env;
            try {
                env = app.run(args).getEnvironment();
            } catch (RuntimeException e) {
                if (desktop) {
                    DesktopTray.startFailed();
                    System.exit(1);
                }
                throw e;
            }

            String localUrl = logApplicationStartup(env);
            if (tray != null) {
                tray.running(localUrl);
            }
            openBrowserIfEnabled(env, localUrl);
        }
    }

    /**
     * Ehcache 3 still calls sun.misc.Unsafe (reported upstream, no fixed release yet). The launchers pass
     * --sun-misc-unsafe-memory-access=allow, but a plain `java -jar` can't, and users can't act on the JDK's
     * deprecation warning. Marking that one-time warning as already shown keeps it out of the log;
     * --sun-misc-unsafe-memory-access=debug still reports every call.
     */
    private static void markUnsafeWarningShown() {
        try {
            Field warned = Class.forName("sun.misc.Unsafe").getDeclaredField("memoryAccessWarned");
            warned.setAccessible(true);
            warned.setBoolean(null, true);
        } catch (ReflectiveOperationException | RuntimeException e) {
            log.debug("Could not mark the sun.misc.Unsafe warning as shown: {}", e.toString());
        }
    }

    private static String logApplicationStartup(Environment env) {
        String protocol = "http";
        if (env.getProperty("server.ssl.key-store") != null) {
            protocol = "https";
        }

        String serverPort = env.getProperty("server.port");
        String contextPath = env.getProperty("server.servlet.context-path");
        String encryptionPassword = env.getProperty("encryption.jasypt.password");
        String encryptionAlgorithm = env.getProperty("encryption.jasypt.algorithm");

        if (encryptionPassword != null && encryptionAlgorithm != null) {
            new EncryptionUtil(encryptionPassword, encryptionAlgorithm);
        }

        List<String> risks = SecuritySummary.risks(env);
        if (!risks.isEmpty()) {
            log.warn("This Gateway is not secured as it should be:\n  - {}", String.join("\n  - ", risks));
        }

        if (StringUtils.isBlank(contextPath)) {
            contextPath = "/";
        }
        String hostAddress = "localhost";
        try {
            hostAddress = InetAddress.getLocalHost().getHostAddress();
        } catch (UnknownHostException _) {
            log.warn("The host name could not be determined, using `localhost` as fallback");
        }

        long vmStartTime = ManagementFactory.getRuntimeMXBean().getStartTime();

        long startupTime = (System.currentTimeMillis() - vmStartTime) / 1000;

        String applicationName = "Assimbly";
        String applicationVersion = env.getProperty("application.info.version");
        String applicationBaseDirectory = BaseDirectory.getInstance().getBaseDirectory();
        String applicationStartupTime = Long.toString(startupTime);
        String javaVersion = Runtime.version().toString();
        String javaWorkingDirectory = Path.of(".").toAbsolutePath().normalize().toString();

        log.info(
            """


            {} is running!

            ----------------------------------------------------------
            Version:         {}
            BaseDir:         {}
            Profile(s):      {}
            Java Version:    {}
            Java WorkingDir: {}
            Local URL:       {}://localhost:{}{}
            External URL:    {}://{}:{}{}
            Startup time:    {} seconds
            ----------------------------------------------------------

            """,
            applicationName,
            applicationVersion,
            applicationBaseDirectory,
            env.getActiveProfiles(),
            javaVersion,
            javaWorkingDirectory,
            protocol,
            serverPort,
            contextPath,
            protocol,
            hostAddress,
            serverPort,
            contextPath,
            applicationStartupTime
        );

        String localUrl = protocol + "://localhost:" + serverPort + contextPath;
        try {
            SingleInstance.publishUrl(localUrl);
        } catch (IOException e) {
            log.warn("Could not note the Local URL for a next start: {}", e.getMessage());
        }
        return localUrl;
    }

    static void openBrowserIfEnabled(Environment env, String url) {
        if (!env.getProperty("application.gateway.open-browser", Boolean.class, true)) {
            return;
        }
        if (
            Arrays.asList(env.getActiveProfiles()).contains("headless") ||
            "true".equalsIgnoreCase(System.getenv("CI")) ||
            System.getenv("CONTAINER") != null ||
            Files.exists(Path.of("/.dockerenv"))
        ) {
            return;
        }
        openBrowser(url);
    }

    public static void openBrowser(String url) {
        try {
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            ProcessBuilder command;
            // Absolute paths, so a writable directory on the PATH cannot put another program in their place
            if (os.contains("win")) {
                String systemRoot = System.getenv().getOrDefault("SystemRoot", "C:\\Windows");
                command = new ProcessBuilder(systemRoot + "\\System32\\rundll32.exe", "url.dll,FileProtocolHandler", url);
            } else if (os.contains("mac")) {
                command = new ProcessBuilder("/usr/bin/open", url);
            } else {
                command = new ProcessBuilder("/usr/bin/xdg-open", url);
            }
            command.start();
        } catch (Exception e) {
            log.debug("Could not open browser for {}: {}", url, e.getMessage());
        }
    }
}
