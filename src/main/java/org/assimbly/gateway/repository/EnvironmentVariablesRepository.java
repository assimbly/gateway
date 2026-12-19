package org.assimbly.gateway.repository;

import java.util.List;
import org.assimbly.gateway.domain.EnvironmentVariables;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

/**
 * Spring Data  repository for the EnvironmentVariables entity.
 */
@SuppressWarnings("unused")
@Repository
public interface EnvironmentVariablesRepository extends JpaRepository<EnvironmentVariables, Long> {
    boolean existsByKey(String key);

    List<EnvironmentVariables> findAllByIntegrationId(Long integrationId);
}
