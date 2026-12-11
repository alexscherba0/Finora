package com.scherba.backend;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("local")
class BackendApplicationTests {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void startsWithPostgresAndInitializesLiquibase() {
        assertThat(jdbcTemplate.queryForObject("select current_database()", String.class))
                .isNotBlank();
        assertThat(jdbcTemplate.queryForObject("select locked from databasechangeloglock where id = 1", Boolean.class))
                .isFalse();
    }

}
