package org.assimbly.gateway.jdbc.adapter;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.apache.commons.lang3.StringUtils;
import org.apache.hc.core5.http.NameValuePair;
import org.apache.hc.core5.http.message.BasicNameValuePair;
import org.apache.hc.core5.net.URLEncodedUtils;
import org.assimbly.gateway.jdbc.domain.JDBCConnection;

public class MysqlAdapter implements DatabaseAdapter {

    @Override
    public Connection connect(JDBCConnection connection) throws SQLException {
        com.mysql.cj.jdbc.Driver driver = new com.mysql.cj.jdbc.Driver();

        String url = buildJdbcUrl(connection);

        DriverManager.setLoginTimeout(5);
        DriverManager.registerDriver(driver);

        return DriverManager.getConnection(url, connection.getUsername(), connection.getPassword());
    }

    String buildJdbcUrl(JDBCConnection connection) {
        List<NameValuePair> parameters = new ArrayList<>(
            putParameters(
                new BasicNameValuePair("useLegacyDatetimeCode", "false"),
                new BasicNameValuePair("serverTimezone", "UTC"),
                new BasicNameValuePair("allowLoadLocalInfile", "false"),
                new BasicNameValuePair("allowUrlInLocalInfile", "false"),
                new BasicNameValuePair("autoDeserialize", "false")
            )
        );

        if (connection.isSecure()) {
            parameters.addAll(
                putParameters(
                    new BasicNameValuePair("verifyServerCertificate", "true"),
                    new BasicNameValuePair("useSSL", "true"),
                    new BasicNameValuePair("requireSSL", "true")
                )
            );

            if (StringUtils.isNotEmpty(connection.getEnabledTLSProtocols())) {
                parameters.add(new BasicNameValuePair("enabledTLSProtocols", connection.getEnabledTLSProtocols()));
            }
        } else {
            parameters.add(new BasicNameValuePair("useSSL", "false"));

            if (this instanceof Mysql8Adapter) {
                parameters.add(new BasicNameValuePair("allowPublicKeyRetrieval", "true"));
            }
        }

        String query = URLEncodedUtils.format(parameters, StandardCharsets.UTF_8);

        return "jdbc:mysql://%s:%s/%s?%s".formatted(connection.getHost(), connection.getPort(), connection.getDatabase(), query);
    }

    private List<NameValuePair> putParameters(NameValuePair... pairs) {
        return Arrays.stream(pairs).toList();
    }
}
