package org.assimbly.gateway.repository;

import java.util.Optional;
import org.assimbly.gateway.domain.Integration;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

/**
 * Spring Data  repository for the Integration entity.
 */
@SuppressWarnings("unused")
@Repository
public interface IntegrationRepository extends JpaRepository<Integration, Long> {
    /** The oldest Integration, whose Gateway settings hold for all of them. */
    Optional<Integration> findFirstByOrderByIdAsc();

    /** The oldest Integration other than this one. */
    Optional<Integration> findFirstByIdNotOrderByIdAsc(Long id);
}
