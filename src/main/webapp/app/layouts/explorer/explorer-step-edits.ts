import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';

import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, catchError, from, map, of, switchMap } from 'rxjs';

import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { ApiService } from 'app/entities/api/api.service';
import {
  DesignStep,
  EditResult,
  FlowGraph,
  defaultBranch,
  deleteStep,
  isDraft,
  loadFlowGraph,
  renameStep,
  routerOf,
  shownName,
  stepLabel,
  stepsToSave,
} from 'app/entities/flow/designer/flow-graph';
import { storeFlowGraph, storeRefusal } from 'app/entities/flow/designer/flow-graph-store';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { OWN_ERRORS } from 'app/entities/flow/flow-path';
import { FlowService } from 'app/entities/flow/flow.service';
import { LinkService } from 'app/entities/link/link.service';
import { StepService } from 'app/entities/step/step.service';
import { Components } from 'app/shared/camel/component-type';
import { IFlow } from 'app/shared/model/flow.model';

/** Why a Step edit was not stored; undefined once it was, or when there was nothing to store. */
export type StepEditOutcome = string | undefined;

export interface StepEdits {
  /** Names the Step; an empty name takes its name away. */
  rename: (flowId: number, stepId: string, name: string) => Observable<StepEditOutcome>;
  /** Deletes the Step, and what goes with it, once the user confirms. */
  remove: (flowId: number, stepId: string) => Observable<StepEditOutcome>;
}

export const STEP_GONE = 'This Step is no longer in the Flow.';

/**
 * Renames and deletes a Step outside the Flow editor: on the Flow read fresh, refused where the editor refuses it, and
 * stored as the editor stores its graph. Call it where `inject` works.
 */
export function stepEdits(): StepEdits {
  const flows = inject(FlowService);
  const apis = inject(ApiService);
  const modals = inject(NgbModal);
  const eventManager = inject(EventManager);
  const services = { steps: inject(StepService), links: inject(LinkService) };
  const titles = new Map(inject(Components).types.map(type => [type.name, type.title ?? type.name]));
  const nameOf = (graph: FlowGraph, step: DesignStep): string => shownName(step) ?? stepLabel(graph, step, titles);

  /** Stores the Steps and Links as the editor does: its own Steps with what the graph changed, the removed ones by id. */
  const store = (flow: IFlow, before: FlowGraph, after: FlowGraph): Observable<unknown> => {
    const flowId = flow.id!;
    const saved = new Map((flow.steps ?? []).map(step => [step.id, step]));
    const steps = stepsToSave(after, flowId).map(({ step }) => ({
      ...saved.get(step.id)!,
      name: step.name,
      options: step.options,
      coordinateX: step.coordinateX,
      coordinateY: step.coordinateY,
      flowId,
    }));
    // Only what the edit took out of the graph: the Error Step and anything else outside it stays as it is.
    const removed = before.steps.filter(step => !after.steps.some(kept => kept.id === step.id)).map(step => saved.get(step.id)!);
    // As the editor's save: a Draft can't run, so it doesn't start automatically.
    const flowStored: Observable<unknown> =
      isDraft(after) && !isDraft(before) ? flows.update({ ...flow, autoStart: false }) : of(undefined);
    const keys = after.steps.map(step => step.key);
    return flowStored.pipe(switchMap(() => storeFlowGraph(services, after, flowId, keys, steps, removed)));
  };

  const edit = (
    flowId: number,
    stepId: string,
    failed: string,
    change: (flow: IFlow, graph: FlowGraph, step: DesignStep) => Observable<EditResult | undefined>,
  ): Observable<StepEditOutcome> =>
    flows.find(flowId, OWN_ERRORS).pipe(
      switchMap(({ body }) => {
        const flow: IFlow = { ...body, id: flowId };
        const handler = flow.editorType === 'api' ? apis.handlerOf(flowId) : of(undefined);
        return handler.pipe(map(info => ({ flow, graph: loadFlowGraph(flow, info) })));
      }),
      switchMap(({ flow, graph }) => {
        const refusal = storeRefusal(graph);
        const step = graph.steps.find(each => each.id != null && String(each.id) === stepId);
        if (refusal || !step) {
          return of(refusal ?? STEP_GONE);
        }
        return change(flow, graph, step).pipe(
          switchMap(result => {
            if (result?.outcome !== 'accepted') {
              return of(result?.reason);
            }
            return store(flow, graph, result.graph).pipe(
              map(() => {
                eventManager.broadcast(new EventWithContent('flowListModification', 'saved'));
                return undefined;
              }),
            );
          }),
        );
      }),
      catchError((error: HttpErrorResponse) => {
        const detail: unknown = error.error?.detail;
        return of(typeof detail === 'string' && detail ? detail : failed);
      }),
    );

  /** Names the Step, its Flow, and every Step that goes with it. */
  const question = (flow: IFlow, before: FlowGraph, step: DesignStep, after: FlowGraph): string => {
    const name = nameOf(before, step);
    const others = before.steps.filter(each => each !== step && !after.steps.some(kept => kept.key === each.key));
    const inbound = before.links.find(link => link.to === step.key);
    const hasNext = before.links.some(link => link.from === step.key);
    const sentences = [`${name} is deleted from the Flow ${flow.name ?? ''}.`];
    if (step.kind === 'ROUTER') {
      sentences.push(`Its ${defaultBranch(before, step) ? 'Default branch' : 'first Branch'} takes its place.`);
    } else if (inbound && routerOf(before, inbound) && !hasNext) {
      sentences.push('Its Branch goes with it.');
    } else if (inbound && hasNext) {
      sentences.push('The Steps before and after it are joined.');
    }
    if (others.length) {
      const count = others.length === 1 ? '1 other Step goes' : `${others.length} other Steps go`;
      sentences.push(`${count} with it: ${others.map(each => nameOf(before, each)).join(', ')}.`);
    }
    if (isDraft(after) && !isDraft(before)) {
      sentences.push('The Flow becomes a Draft, so it no longer starts automatically.');
    }
    sentences.push(`A running Flow keeps ${others.length ? 'these Steps' : 'the Step'} until it is restarted.`);
    return sentences.join(' ');
  };

  return {
    rename: (flowId, stepId, name) =>
      edit(flowId, stepId, 'The Step could not be renamed.', (_, graph, step) =>
        of(name.trim() === (shownName(step) ?? '') ? undefined : renameStep(graph, step.key, name)),
      ),
    remove: (flowId, stepId) =>
      edit(flowId, stepId, 'The Step could not be deleted.', (flow, graph, step) => {
        const result = deleteStep(graph, step.key);
        if (result.outcome === 'rejected') {
          return of(result);
        }
        const asked = confirmChoice(modals, 'Delete this Step?', question(flow, graph, step, result.graph), [
          { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
          { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
        ]);
        return from(asked).pipe(map(choice => (choice === 'delete' ? result : undefined)));
      }),
  };
}
