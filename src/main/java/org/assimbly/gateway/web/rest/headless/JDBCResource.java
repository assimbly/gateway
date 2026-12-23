package org.assimbly.gateway.web.rest.headless;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.assimbly.gateway.jdbc.JdbcConnectionValidator;
import org.assimbly.util.error.ValidationErrorMessage;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST controller for testing jdbc connections.
 */
@Tag(name = "JDBC", description = "Test database connections")
@RestController
@RequestMapping("/api")
public class JDBCResource {

    private final JdbcConnectionValidator jdbcConnectionValidator;

    public JDBCResource(JdbcConnectionValidator jdbcConnectionValidator) {
        this.jdbcConnectionValidator = jdbcConnectionValidator;
    }

    /**
     * GET /validation/jdbc : test jdbc
     */
    @Operation(summary = "Validate a JDBC connection")
    @GetMapping(path = "/validation/jdbc", produces = { MediaType.APPLICATION_JSON_VALUE })
    public ValidationErrorMessage validateJdbc(
        @RequestParam("type") String type,
        @RequestParam("user") String userName,
        @RequestParam("host") String host,
        @RequestParam("instance") String instance,
        @RequestParam("pwd") String password,
        @RequestParam("port") int port,
        @RequestParam("useSSL") boolean useSSL,
        @RequestParam("enabledTLSProtocols") String enabledTLSProtocols,
        @RequestParam("database") String database
    ) {
        return jdbcConnectionValidator.validate(type, userName, host, instance, password, port, useSSL, enabledTLSProtocols, database);
    }
}
