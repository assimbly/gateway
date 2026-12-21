package org.assimbly.gateway.repository;

import java.util.List;
import org.assimbly.gateway.domain.Step;
import org.assimbly.gateway.domain.enumeration.StepType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

/**
 * Spring Data  repository for the Step entity.
 */

@Repository
public interface StepRepository extends JpaRepository<Step, Long> {
    List<Step> findByFlowId(Long id);

    boolean existsByRouteIdAndFlowIdNot(Integer routeId, Long flowId);

    /**
     * The Steps whose Options may name a Script, each with its Flow and the Flow's Integration. The LIKE is only a
     * coarse filter (it also finds myscriptId=); ScriptService reads the exact id. Columns only, so that no Flow is
     * loaded with all its Steps.
     */
    @Query(
        "select s.options as options, f.id as flowId, f.name as flowName, i.id as integrationId, i.name as integrationName " +
            "from Step s join s.flow f left join f.integration i where s.options like '%scriptId=%'"
    )
    List<ScriptUse> findAllScriptUses();

    interface ScriptUse {
        String getOptions();

        Long getFlowId();

        String getFlowName();

        Long getIntegrationId();

        String getIntegrationName();
    }

    /**
     * Every Step that is in a Flow, with the Flow and the Flow's Integration; StepService derives each Step's Component.
     * Columns only, so that no Flow is loaded with all its Steps.
     */
    @Query(
        "select s.id as stepId, s.name as stepName, s.stepType as stepType, s.componentType as componentType, s.uri as uri, " +
            "s.options as options, f.id as flowId, f.name as flowName, i.id as integrationId, i.name as integrationName " +
            "from Step s join s.flow f left join f.integration i"
    )
    List<StepUse> findAllStepUses();

    interface StepUse {
        Long getStepId();

        String getStepName();

        StepType getStepType();

        String getComponentType();

        String getUri();

        String getOptions();

        Long getFlowId();

        String getFlowName();

        Long getIntegrationId();

        String getIntegrationName();
    }
}
