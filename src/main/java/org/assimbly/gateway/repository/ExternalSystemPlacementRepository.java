package org.assimbly.gateway.repository;

import java.util.List;
import org.assimbly.gateway.domain.ExternalSystemPlacement;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

@Repository
public interface ExternalSystemPlacementRepository extends JpaRepository<ExternalSystemPlacement, Long> {
    // With the System, which every canvas shows by name, so it isn't read once per placement
    @EntityGraph(attributePaths = "system")
    List<ExternalSystemPlacement> findAllByIntegrationIdOrderBySystemNameAsc(Long integrationId);

    List<ExternalSystemPlacement> findAllBySystemId(Long systemId);

    long countByIntegrationId(Long integrationId);

    /** The number of placements per Integration; an Integration without any is left out. */
    @Query("select p.integration.id as integrationId, count(p) as placements from ExternalSystemPlacement p group by p.integration.id")
    List<IntegrationCount> countPerIntegration();

    interface IntegrationCount {
        Long getIntegrationId();

        long getPlacements();
    }
}
