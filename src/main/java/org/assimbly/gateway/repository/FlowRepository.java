package org.assimbly.gateway.repository;

import jakarta.persistence.OrderBy;
import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.Flow;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

/**
 * Spring Data  repository for the Flow entity.
 */
@SuppressWarnings("unused")
@Repository
public interface FlowRepository extends JpaRepository<Flow, Long> {
    @OrderBy("name ASC")
    Page<Flow> findAllByIntegrationId(Pageable pageable, Long integrationid);

    @OrderBy("name ASC")
    List<Flow> findAllByIntegrationId(Long integrationid);

    long countByIntegrationId(Long integrationId);

    Optional<Flow> findByName(String flowName);

    /** The Flow with this name; names aren't unique, so this takes the oldest of several. */
    Optional<Flow> findFirstByNameOrderByIdAsc(String flowName);

    /** The Flow with this name in any case, the oldest of several. */
    Optional<Flow> findFirstByNameIgnoreCaseOrderByIdAsc(String flowName);
}
