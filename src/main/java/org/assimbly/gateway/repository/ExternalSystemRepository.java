package org.assimbly.gateway.repository;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.ExternalSystem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ExternalSystemRepository extends JpaRepository<ExternalSystem, Long> {
    List<ExternalSystem> findAllByOrderByNameAsc();

    Optional<ExternalSystem> findFirstByNameIgnoreCase(String name);
}
