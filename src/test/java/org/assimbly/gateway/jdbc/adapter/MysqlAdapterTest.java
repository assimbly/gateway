package org.assimbly.gateway.jdbc.adapter;

import static org.assertj.core.api.Assertions.assertThat;

import org.assimbly.gateway.jdbc.domain.JDBCConnection;
import org.junit.jupiter.api.Test;

class MysqlAdapterTest {

    @Test
    void disablesUnsafeDriverPropertiesInGeneratedJdbcUrl() {
        JDBCConnection conn = JDBCConnection.builder()
            .setHost("93.184.216.34")
            .setPort(3306)
            .setDatabase("orders")
            .setSecure(false)
            .setEnabledTLSProtocols(null)
            .build();

        String url = new Mysql8Adapter().buildJdbcUrl(conn);

        assertThat(url)
            .startsWith("jdbc:mysql://93.184.216.34:3306/orders?")
            .contains("allowLoadLocalInfile=false")
            .contains("allowUrlInLocalInfile=false")
            .contains("autoDeserialize=false");
    }
}
