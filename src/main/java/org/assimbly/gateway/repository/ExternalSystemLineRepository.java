package org.assimbly.gateway.repository;

import java.util.List;
import org.assimbly.gateway.domain.ExternalSystemLine;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ExternalSystemLineRepository extends JpaRepository<ExternalSystemLine, Long> {
    List<ExternalSystemLine> findAllByPlacementIdOrderByIdAsc(Long placementId);

    /** The lines of every System on the Integration's canvas. */
    List<ExternalSystemLine> findAllByPlacementIntegrationIdOrderByIdAsc(Long integrationId);

    void deleteByPlacementId(Long placementId);

    void deleteByFlowId(Long flowId);

    void deleteByFlowIdAndPlacementIntegrationId(Long flowId, Long integrationId);
}
