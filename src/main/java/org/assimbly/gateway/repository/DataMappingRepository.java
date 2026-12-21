package org.assimbly.gateway.repository;

import java.util.List;
import java.util.Optional;
import org.assimbly.gateway.domain.DataMapping;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface DataMappingRepository extends JpaRepository<DataMapping, Long> {
    List<DataMapping> findAllByOrderByNameAsc();

    Optional<DataMapping> findByNameIgnoreCase(String name);

    List<DataMapping> findAllByIntegrationId(Long integrationId);
}
