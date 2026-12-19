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

import { DesignStep, FlowGraph, editorParam, loadFlowGraph, opensOnCanvas } from './designer/flow-graph';
import { stepPageName, withStep } from './editor/step-page';
import { FlowService } from './flow.service';

/** A menu of the path says itself that it could not be read, instead of the page's error alert. */
const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

/** Every Flow of an Integration at once, as the Integrations overview reads them. */
const ALL_FLOWS = 1000;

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
  const apis = inject(ApiService);
  const components = inject(Components);
  return {
    // The Default Integration first, as the Integrations overview lists them.
    integrations: current => ({
      label: 'Integrations',
      read: () =>
        integrations.query(undefined, OWN_ERRORS).pipe(
          map(response =>
            [...(response.body ?? [])]
              .sort((a, b) => Number(!!b.standalone) - Number(!!a.standalone))
              .map(integration => ({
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
    // Named as the Step editor's path names them; a Step not saved yet has no address. The current Step is read when the
    // menu opens, as the Flow editor writes it into the address itself.
    steps: (flowId, name, query, current) => ({
      label: `Steps of ${name}`,
      read: () =>
        flows.find(flowId, OWN_ERRORS).pipe(
          switchMap(({ body }) => {
            const flow = body ?? {};
            const handler = flow.editorType === 'api' ? apis.handlerOf(flowId) : of(undefined);
            return handler.pipe(map(info => loadFlowGraph(flow, info)));
          }),
          map(graph => {
            const open = current?.();
            return inFlowOrder(graph)
              .filter(step => step.id != null)
              .map(step => ({
                label: stepPageName(graph, step.key, components.types) ?? '',
                link: ['/flow/editor', flowId],
                queryParams: withStep(query, String(step.id)),
                current: String(step.id) === open,
              }));
          }),
        ),
    }),
  };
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
