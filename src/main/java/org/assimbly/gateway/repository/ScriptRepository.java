package org.assimbly.gateway.repository;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.Script;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ScriptRepository extends JpaRepository<Script, Long> {
    List<Script> findAllByOrderByNameAsc();

    Optional<Script> findByNameIgnoreCase(String name);

    List<Script> findAllByIntegrationId(Long integrationId);

    List<Script> findAllByLanguageOrderByIdAsc(String language);
}
