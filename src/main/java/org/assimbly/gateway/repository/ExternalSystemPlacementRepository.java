package org.assimbly.gateway.repository;

import java.util.List;
import org.assimbly.gateway.domain.ExternalSystemPlacement;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ExternalSystemPlacementRepository extends JpaRepository<ExternalSystemPlacement, Long> {
    List<ExternalSystemPlacement> findAllByIntegrationIdOrderBySystemNameAsc(Long integrationId);

    List<ExternalSystemPlacement> findAllBySystemId(Long systemId);

    long countByIntegrationId(Long integrationId);
}
