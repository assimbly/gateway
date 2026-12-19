import { Observable, forkJoin, map, of, switchMap } from 'rxjs';

import { LinkService } from 'app/entities/link/link.service';
import { StepService } from 'app/entities/step/step.service';
import { IStep } from 'app/shared/model/step.model';

import { FlowGraph, linksToSave } from './flow-graph';

/** What stores a Flow's Steps and Links. */
export interface GraphStoreServices {
  steps: Pick<StepService, 'updateMultiple' | 'delete'>;
  links: Pick<LinkService, 'deleteByStepId' | 'create'>;
}

/**
 * Stores a Flow's graph once the Flow itself is stored, as the Flow editor saves it: `steps`, the Steps of `keys` in that
 * order, are updated; the Links of those and of the `removed` Steps are deleted; the `removed` Steps are deleted; and
 * every Link of `graph` is created anew, named after the Step it leads to. Emits the saved id of each key.
 */
export function storeFlowGraph(
  services: GraphStoreServices,
  graph: FlowGraph,
  flowId: number,
  keys: string[],
  steps: IStep[],
  removed: IStep[],
): Observable<Map<string, number>> {
  return services.steps.updateMultiple(steps).pipe(
    switchMap(saved => {
      const stepIds = new Map<string, number>(keys.map((key, i) => [key, saved.body[i].id]));
      const linkDeletes = [...saved.body, ...removed].map(step => services.links.deleteByStepId(step.id));
      return forkJoin(linkDeletes).pipe(map(() => stepIds));
    }),
    switchMap(stepIds => {
      const stepDeletes = removed.map(step => services.steps.delete(step.id!));
      return (stepDeletes.length ? forkJoin(stepDeletes) : of([])).pipe(map(() => stepIds));
    }),
    switchMap(stepIds => {
      const links = linksToSave(graph, flowId, stepIds).map(link => services.links.create(link));
      return (links.length ? forkJoin(links) : of([])).pipe(map(() => stepIds));
    }),
  );
}

const INCOMPLETE = 'The Links of this Flow are incomplete. Open it in the Flow editor, which shows them repaired, and save it there first.';

/**
 * Why the graph can only be changed in the Flow editor: it is read-only there too, or loading it repaired its Links or
 * added Steps, which only the editor shows before it stores them.
 */
export function storeRefusal(graph: FlowGraph): string | undefined {
  if (graph.readOnlyReason) {
    return graph.readOnlyReason;
  }
  return graph.repaired || graph.steps.some(step => step.id == null) ? INCOMPLETE : undefined;
}
