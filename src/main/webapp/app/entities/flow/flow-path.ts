import { HttpContext, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Params } from '@angular/router';
import { Observable, catchError, map, of, switchMap } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ApiService } from 'app/entities/api/api.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { Components } from 'app/shared/camel/component-type';
import { EditorPathPart, PathChildren } from 'app/shared/editor';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

import { DesignStep, FlowGraph, deleteStep, editorParam, loadFlowGraph, opensOnCanvas, shownName, stepLabel } from './designer/flow-graph';
import { storeRefusal } from './designer/flow-graph-store';
import { withStep } from './editor/step-page';
import { FlowService } from './flow.service';

/** A menu of the path says itself that it could not be read, instead of the page's error alert. */
export const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

/** Every Flow of an Integration at once, as the Integrations overview reads them. */
export const ALL_FLOWS = 1000;

/** The Flow an API or a Mapper was opened from: the `flow` query parameter, which a link from a Flow or the canvas adds. */
export function flowParam(params: Params): number | undefined {
  const id = Number(params['flow']);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

/**
 * Integrations / <Integration>, its canvas opened in the view `queryParams` names. With `menus` each part lists what is
 * under it, the Integration and the Flow `flow` marked as where the user is.
 */
export function integrationPath(integration: IIntegration, queryParams?: Params, menus?: PathMenus, flow?: OpenFlow): EditorPathPart[] {
  return [
    { label: 'Integrations', link: '/integrations', children: menus?.integrations(integration.id) },
    {
      label: integration.name ?? '',
      link: ['/integrations', integration.id],
      queryParams,
      children: integration.id ? menus?.flows(integration.id, integration.name ?? '', flow) : undefined,
    },
  ];
}

/** Integrations / <Integration> / <Flow>, as far as it is known; a Flow shows only after its Integration. */
export function flowPath(integration?: IIntegration, flow?: IFlow, menus?: PathMenus): EditorPathPart[] {
  if (!integration?.name) {
    return [{ label: 'Integrations', link: '/integrations', children: menus?.integrations() }];
  }
  const query = flow?.id ? flowEditorQuery(flow) : {};
  const path = integrationPath(integration, undefined, menus, flow?.id ? { id: flow.id, query } : undefined);
  if (flow?.id) {
    const steps = opensOnCanvas(flow.editorType) ? menus?.steps(flow.id, flow.name ?? '', query) : undefined;
    path.push({ label: flow.name ?? '', link: ['/flow/editor', flow.id], queryParams: query, children: steps });
  }
  return path;
}

/** The query parameters of a link to `/flow/editor/<id>` that opens the Flow in its own editor. */
export function flowEditorQuery(flow: IFlow): Params {
  return { mode: 'edit', editor: editorParam(flow.editorType), id: flow.id };
}

/**
 * The Flow the user is in and the address it is open at, where its item in a menu leads: the Flow editor opens its Flow
 * anew, without asking about unsaved changes, at an address of it that differs in more than the Step.
 */
export interface OpenFlow {
  id: number;
  query: Params;
}

/** The menus of a path, each read when it opens; `current` marks where the user is. */
export interface PathMenus {
  integrations: (current?: number) => PathChildren;
  flows: (integrationId: number, name: string, current?: OpenFlow) => PathChildren;
  /** Only for a Flow drawn on the canvas; each Step opens in the Step editor at `query`, the address of the Flow's editor. */
  steps: (flowId: number, name: string, query: Params, current?: () => string | undefined) => PathChildren;
}

/** Makes the menus of a path: the Integrations, the Flows of an Integration and the Steps of a Flow. Call it where `inject` works. */
export function pathMenus(): PathMenus {
  const integrations = inject(IntegrationService);
  const flows = inject(FlowService);
  const savedSteps = savedStepsReader();
  return {
    integrations: current => ({
      label: 'Integrations',
      read: () =>
        integrations.query(undefined, OWN_ERRORS).pipe(
          map(response =>
            defaultFirst(response.body ?? []).map(integration => ({
              label: integration.name ?? '',
              link: ['/integrations', integration.id],
              current: integration.id === current,
            })),
          ),
        ),
    }),
    flows: (integrationId, name, current) => ({
      label: `Flows of ${name}`,
      read: () =>
        flows.getFlowByIntegrationId(integrationId, { size: ALL_FLOWS }, OWN_ERRORS).pipe(
          map(response =>
            (response.body ?? []).map(flow => {
              const open = current !== undefined && flow.id === current.id;
              return {
                label: flow.name ?? '',
                link: ['/flow/editor', flow.id],
                queryParams: open ? current.query : flowEditorQuery(flow),
                current: open,
              };
            }),
          ),
        ),
    }),
    // The current Step is read when the menu opens, as the Flow editor writes it into the address itself.
    steps: (flowId, name, query, current) => ({
      label: `Steps of ${name}`,
      read: () =>
        flows.find(flowId, OWN_ERRORS).pipe(
          switchMap(({ body }) => savedSteps({ ...body, id: flowId })),
          map(steps => {
            const open = current?.();
            return steps.map(step => ({
              label: step.name,
              link: ['/flow/editor', flowId],
              queryParams: withStep(query, step.id),
              current: step.id === open,
            }));
          }),
        ),
    }),
  };
}

/** The Default Integration first, as the Integrations overview lists them. */
export function defaultFirst(integrations: IIntegration[]): IIntegration[] {
  return [...integrations].sort((a, b) => Number(!!b.standalone) - Number(!!a.standalone));
}

/** A saved Step of a Flow: its id as the Step editor's address names it, and its name on the Step editor's path. */
export interface SavedStep {
  id: string;
  name: string;
  /** The name the user gave it; without one it is known by `label`. */
  ownName?: string;
  /** What the canvas shows on it, such as its Component's title or a Handler Flow's Operation. */
  label: string;
  /** Why it can't be renamed or deleted outside the Flow editor, in the words the editor uses. */
  renameBlocked?: string;
  deleteBlocked?: string;
}

/**
 * Reads the saved Steps of a Flow drawn on the canvas, as a message passes them; a Step not saved yet has no address and
 * is left out. A Handler Flow's Source is named after its Operation. Call it where `inject` works.
 */
export function savedStepsReader(): (flow: IFlow) => Observable<SavedStep[]> {
  const apis = inject(ApiService);
  const components = inject(Components);
  return flow =>
    (flow.editorType === 'api' && flow.id ? apis.handlerOf(flow.id) : of(undefined)).pipe(
      map(info => {
        const graph = loadFlowGraph(flow, info);
        const titles = new Map(components.types.map(type => [type.name, type.title ?? type.name]));
        const unchangeable = storeRefusal(graph);
        return inFlowOrder(graph)
          .filter(step => step.id != null)
          .map(step => {
            const ownName = shownName(step);
            const label = stepLabel(graph, step, titles);
            const deleted = deleteStep(graph, step.key);
            const deleteBlocked = unchangeable ?? (deleted.outcome === 'rejected' ? deleted.reason : undefined);
            return { id: String(step.id), name: ownName ?? label, ownName, label, renameBlocked: unchangeable, deleteBlocked };
          });
      }),
    );
}

/** The Steps from the Source on, each Branch in turn, as a message passes them; a Step no Link reaches comes last. */
function inFlowOrder(graph: FlowGraph): DesignStep[] {
  const order: DesignStep[] = [];
  const visit = (step: DesignStep | undefined): void => {
    if (step && !order.includes(step)) {
      order.push(step);
      graph.links.filter(link => link.from === step.key).forEach(link => visit(graph.steps.find(next => next.key === link.to)));
    }
  };
  graph.steps.filter(step => step.kind === 'SOURCE').forEach(visit);
  graph.steps.forEach(visit);
  return order;
}

/**
 * Reads what the path of an editor below a Flow names: the Flow `flowId` and its Integration, or else the Integration
 * `integrationId`. What can't be read, such as a deleted Flow, is left out: the path never keeps the editor from opening.
 * Call it where `inject` works.
 */
export function flowPathReader(): (flowId?: number, integrationId?: number) => Observable<{ integration?: IIntegration; flow?: IFlow }> {
  const flows = inject(FlowService);
  const integrations = inject(IntegrationService);
  const body = <T>(read: Observable<HttpResponse<T>>): Observable<T | undefined> =>
    read.pipe(
      map(response => response.body ?? undefined),
      catchError(() => of(undefined)),
    );
  return (flowId, integrationId) =>
    (flowId ? body(flows.find(flowId)) : of(undefined)).pipe(
      switchMap(flow => {
        const id = flow?.integrationId ?? integrationId;
        return (id ? body(integrations.find(id)) : of(undefined)).pipe(map(integration => ({ integration, flow })));
      }),
    );
}
