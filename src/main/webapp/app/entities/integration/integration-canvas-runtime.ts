import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Signal, WritableSignal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { Params } from '@angular/router';
import { Observable, Subscription, catchError, finalize, forkJoin, map, merge, of } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { ConnectionService } from 'app/entities/connection/connection.service';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { isDraft, loadFlowGraph, opensOnCanvas, problems } from 'app/entities/flow/designer/flow-graph';
import { FlowService } from 'app/entities/flow/flow.service';
import {
  FlowAction,
  FlowFailure,
  RuntimeStatus,
  failureOfError,
  flowEventOf,
  flowFailureOf,
  polledStatus,
  runtimeStatusOf,
} from 'app/entities/flow/flow-status';
import { RouteService } from 'app/entities/route/route.service';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import { IRoute } from 'app/shared/model/route.model';
import { IntegrationAction, outcomeMessage, progressLabel } from './integration-actions';
import { FlowStatsRead, NodeView, flowStatsPanel, testModeQuery } from './integration-canvas-view';
import { SelectedFlowStats } from './integration-stats-panel.component';
import { brokersOf } from './integration-edit';
import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { IntegrationGraph, NodePosition } from './integration-graph';
import { xmlByRoute } from './integration-route';
import { TestedFlow } from './integration-test-panel.component';
import { IntegrationService } from './integration.service';

/** Every Flow of the Gateway at once, as the Flows list reads them: a Channel may lead to a Flow of any Integration. */
const ALL_FLOWS = 1000;

export interface CanvasRunMessage {
  text: string;
  failed: boolean;
  flows: { id: number; name?: string; reason: string; query?: Params }[];
}

export interface CanvasRuntimeHost {
  readonly integrationService: IntegrationService;
  readonly flowService: FlowService;
  readonly flowsService: IntegrationFlowsService;
  readonly apiService: ApiService;
  readonly connectionService: ConnectionService;
  readonly routeService: RouteService;
  readonly schemas: ComponentSchemas;

  readonly id: Signal<string | undefined>;
  readonly testMode: Signal<boolean>;
  readonly integration: WritableSignal<IIntegration | undefined>;
  readonly nameControl: FormControl<string>;
  readonly nameChanged: Signal<boolean>;
  readonly loading: WritableSignal<boolean>;
  readonly loadFailed: WritableSignal<boolean>;
  readonly notFound: WritableSignal<boolean>;
  readonly statuses: WritableSignal<Map<number, RuntimeStatus>>;
  readonly alerts: WritableSignal<Map<number, number>>;
  readonly acting: WritableSignal<Map<number, FlowAction>>;
  readonly failures: WritableSignal<Map<number, FlowFailure>>;
  readonly restartNeeded: WritableSignal<Set<number>>;
  readonly brokers: WritableSignal<IConnection[]>;
  readonly integrationNames: WritableSignal<Map<number, string>>;
  readonly shownId: WritableSignal<number | undefined>;
  readonly handlers: WritableSignal<Record<number, IApiHandler>>;
  readonly routes: WritableSignal<Map<number, string>>;
  readonly savedFlows: WritableSignal<IFlow[]>;
  readonly flows: WritableSignal<IFlow[]>;
  readonly savedPlacements: WritableSignal<ISystemPlacement[]>;
  readonly placements: WritableSignal<ISystemPlacement[]>;
  readonly allSystems: WritableSignal<Map<number, ISystem>>;
  readonly moves: WritableSignal<Map<number, NodePosition>>;
  readonly refusal: WritableSignal<{ reason: string; endpoint?: string } | undefined>;
  readonly flowStats: WritableSignal<Map<number, FlowStatsRead>>;
  readonly graph: Signal<IntegrationGraph | undefined>;
  readonly nodes: Signal<NodeView[]>;
  readonly selectedId: Signal<number | undefined>;
  readonly ownFlows: Signal<IntegrationFlowState[] | undefined>;
  readonly runProgress: WritableSignal<string | undefined>;
  readonly runMessage: WritableSignal<CanvasRunMessage | undefined>;
  readonly runBlocked: Signal<string | undefined>;
  readonly runBusy: Signal<boolean>;

  readStatuses(): void;
  readStats(): void;
}

/**
 * Reads the Integration, every Flow of the Gateway and the Handler Flows' Operations, then the Flow statuses. Emits
 * once, also when reading failed, which the canvas then says.
 */
export function readCanvasData(host: CanvasRuntimeHost): Observable<void> {
  const id = Number(host.id());
  host.loading.set(true);
  host.loadFailed.set(false);
  host.notFound.set(false);
  return forkJoin({
    integration: host.integrationService.find(id),
    integrations: host.integrationService.query(),
    flows: host.flowService.query({ page: 0, size: ALL_FLOWS, sort: ['name,asc'] }),
    handlers: host.apiService.handlers().pipe(catchError(() => of<Record<number, IApiHandler>>({}))),
    // Without them the canvas still works; only Queue and Topic can't be chosen.
    connections: host.connectionService.getAllConnections().pipe(
      map(response => response.body ?? []),
      catchError(() => of<IConnection[]>([])),
    ),
    // Without them the canvas still works, without Systems.
    systems: host.integrationService.findSystems(id).pipe(catchError(() => of<ISystemPlacement[]>([]))),
    // Without them a System's panel only lacks the other Integrations it is on.
    allSystems: host.integrationService.querySystems().pipe(catchError(() => of<ISystem[]>([]))),
    // Without them the canvas still works, only without the Channels of Camel route Flows.
    routes: host.routeService.query().pipe(
      map(response => response.body ?? []),
      catchError(() => of<IRoute[]>([])),
    ),
  }).pipe(
    map(({ integration, integrations, flows, handlers, connections, systems, allSystems, routes }) => {
      host.brokers.set(brokersOf(connections));
      host.routes.set(xmlByRoute(routes));
      host.savedPlacements.set(systems);
      host.placements.set(systems);
      host.allSystems.set(new Map(allSystems.map(system => [system.id!, system])));
      showLoadedCanvas(host, id, integration, integrations.body ?? [], flows, handlers);
    }),
    catchError((error: HttpErrorResponse) => {
      host.loading.set(false);
      (error.status === 404 ? host.notFound : host.loadFailed).set(true);
      return of(undefined);
    }),
  );
}

function showLoadedCanvas(
  host: CanvasRuntimeHost,
  id: number,
  integration: HttpResponse<IIntegration>,
  integrations: IIntegration[],
  flows: HttpResponse<IFlow[]>,
  handlers: Record<number, IApiHandler>,
): void {
  // A typed name survives a Refresh, as moved Flows do; otherwise the field takes the name as read.
  if (!host.nameChanged()) {
    host.nameControl.reset(integration.body?.name ?? '');
  }
  host.integration.set(integration.body ?? undefined);
  host.integrationNames.set(new Map(integrations.map(other => [other.id!, other.name ?? ''])));
  host.handlers.set(handlers);
  host.savedFlows.set(flows.body ?? []);
  host.flows.set(host.savedFlows());
  host.shownId.set(id);
  host.refusal.set(undefined);
  const nodes = host.graph()!.nodes;
  // Unsaved moves survive a Refresh, except of a Flow that is no longer a Flow of this Integration.
  const own = (flowId: number): boolean => nodes.some(n => !n.foreign && n.flow.id === flowId);
  host.moves.update(moves => new Map([...moves].filter(([flowId]) => own(flowId))));
  host.loading.set(false);
  host.readStatuses();
  if (host.testMode()) {
    host.readStats();
  }
}

/**
 * The Flow status and Alerts of this Integration's Flows in one request via the backend runtime summary endpoint,
 * plus the status of any foreign Flows shown on the canvas.
 */
export function readCanvasStatuses(host: CanvasRuntimeHost): { alertsReads?: Subscription; statusReads?: Subscription } {
  const integrationId = host.shownId();
  const nodes = host.graph()?.nodes ?? [];
  if (integrationId === undefined) {
    return {};
  }
  const applyStatus = (id: number, reported: string | null | undefined): void => {
    // An action on the Flow that runs meanwhile sets the status with its own answer.
    if (host.acting().has(id)) {
      return;
    }
    // As in a Flows row, an Error stays while the runtime only says the Flow isn't running.
    const shown = host.statuses().get(id);
    const status = shown ? polledStatus(shown, reported) : (reported ?? '');
    if (status !== null) {
      setFlowStatus(host, id, runtimeStatusOf(status));
    }
  };

  const ownRuntime$ = host.integrationService.getRuntime(integrationId).pipe(
    map(runtime => runtime.flows),
    catchError(() => of(nodes.filter(node => !node.foreign).map(node => ({ flow: node.flow, status: '', alerts: 0 })))),
  );
  const alertsReads = ownRuntime$.subscribe(entries => {
    for (const entry of entries) {
      const id = entry.flow.id!;
      applyStatus(id, entry.status);
      setFlowAlerts(host, { id, total: entry.alerts });
    }
  });

  const foreignIds = nodes.filter(node => node.foreign).map(node => node.flow.id!);
  const statusReads = foreignIds.length
    ? merge(
        ...foreignIds.map(id =>
          host.flowService.getFlowStatus(id).pipe(
            map(response => response.body),
            // A read that fails counts as Stopped.
            catchError(() => of(null)),
            map(reported => ({ id, reported })),
          ),
        ),
      ).subscribe(({ id, reported }) => applyStatus(id, reported))
    : undefined;
  return { alertsReads, statusReads };
}

/**
 * The stats of every Flow of this Integration, and of the selected Flow when it belongs to another, a request per
 * Flow; each is shown as it arrives. Also right after a test message, so the counts follow it through the Flows.
 */
export function readCanvasStats(host: CanvasRuntimeHost): Subscription {
  const ids = host
    .nodes()
    .filter(node => !node.foreign || node.id === host.selectedId())
    .map(node => node.id);
  return merge(
    ...ids.map(id =>
      host.flowService.getFlowStats(id).pipe(
        map((response): FlowStatsRead => response.body?.flow ?? null),
        catchError(() => of<FlowStatsRead>('unread')),
        map(read => ({ id, read })),
      ),
    ),
  ).subscribe(({ id, read }) => host.flowStats.update(all => new Map(all).set(id, read)));
}

/** A Flow seen stopped runs whatever was saved last once it starts again, so it no longer needs a restart. */
export function setFlowStatus(host: CanvasRuntimeHost, id: number, status: RuntimeStatus): void {
  host.statuses.update(all => new Map(all).set(id, status));
  if (status === 'inactive' || status === 'inactiveError') {
    host.restartNeeded.update(ids => new Set([...ids].filter(other => other !== id)));
  }
}

export function setFlowAlerts(host: CanvasRuntimeHost, { id, total }: { id: number; total: number }): void {
  host.alerts.update(all => new Map(all).set(id, total));
}

/** A Flow as the Tester tests it: a message goes through a visual Flow, as in the Flow editor. */
export function testedFlowOf(host: CanvasRuntimeHost, node: NodeView): TestedFlow | undefined {
  const shown = host.graph()?.nodes.find(other => other.flow.id === node.id);
  if (!shown) {
    return undefined;
  }
  const graph = opensOnCanvas(shown.flow.editorType) ? loadFlowGraph(shown.flow, shown.handler) : undefined;
  return {
    id: node.id,
    name: node.name,
    graph,
    draftReason: graph && node.draft ? (problems(graph, host.schemas.pathRule)[0]?.message ?? 'Finish its design first.') : null,
    outdated: host.restartNeeded().has(node.id),
    testQuery: testModeQuery(node.editorQuery),
  };
}

/**
 * Acts on one Flow with the calls a Flows row makes; its answer sets the Flow status at once. `then` runs once the
 * action is done, such as the Tester sending its message; a Flow that restarted runs what was saved.
 */
export function actOnCanvasFlow(host: CanvasRuntimeHost, id: number, action: FlowAction, then?: () => void): void {
  if (host.runProgress()) {
    return;
  }
  host.acting.update(all => new Map(all).set(id, action));
  host.failures.update(all => withoutKey(all, id));
  // Not cancelled when the page is left: the Flow should still start or stop.
  host.flowsService
    .actOnFlow(action, id)
    .pipe(
      map(response => ({ failure: flowFailureOf(response.body), event: flowEventOf(response.body) })),
      catchError((error: HttpErrorResponse) => of({ failure: failureOfError(error.error), event: undefined })),
    )
    .subscribe(({ failure, event }) => {
      host.acting.update(all => withoutKey(all, id));
      if (failure) {
        host.failures.update(all => new Map(all).set(id, failure));
      }
      setFlowStatus(host, id, failure ? 'inactiveError' : runtimeStatusOf(event));
      // The runtime records the failure as an Alert, as a Flows row counts it.
      if (failure) {
        host.flowService
          .getFlowAlertsPage(id, 0, 0)
          .pipe(
            map(response => ({ id, total: response.body?.total ?? 0 })),
            catchError(() => of({ id, total: 0 })),
          )
          .subscribe(read => setFlowAlerts(host, read));
      }
      if (!failure && action === 'restart') {
        host.restartNeeded.update(ids => new Set([...ids].filter(other => other !== id)));
      }
      if (!failure) {
        then?.();
      }
    });
}

/**
 * Runs the action on this Integration's Flows as its tile does, says what was done and reads the Flow statuses at once.
 * `then` runs once the action is done on every Flow, none failed or skipped, such as the Tester sending its message.
 */
export function runCanvasIntegration(host: CanvasRuntimeHost, action: IntegrationAction, then?: () => void): void {
  const flows = host.ownFlows();
  const integration = host.integration();
  if (!flows || !integration || host.runBlocked() || host.runBusy()) {
    return;
  }
  // Not cancelled when the page is left: the Flows should still start or stop.
  host.flowsService
    .run(action, flows, integration.id!)
    .pipe(finalize(() => host.runProgress.set(undefined)))
    .subscribe(progress => {
      if (!progress.outcome) {
        host.runProgress.set(progressLabel(action, progress.total ? progress.done : undefined, progress.total || undefined));
        return;
      }
      // Another Integration opened meanwhile isn't what this says.
      if (host.shownId() === integration.id) {
        const { failed } = progress.outcome;
        // The editor's breadcrumb leads back here, as from the Flow's panel.
        const failedFlows = failed.map(flow => ({
          id: flow.id,
          name: flow.name,
          reason: flow.reason,
          query: host.nodes().find(node => node.id === flow.id)?.editorQuery,
        }));
        host.runMessage.set({
          text: outcomeMessage(integration.name ?? '', action, progress.outcome),
          failed: !!failed.length,
          flows: failedFlows,
        });
        host.readStatuses();
        if (then && !failed.length && !progress.outcome.skipped.length) {
          // Cleared before `then`: an action on a Flow it asks for, such as a restart, does nothing while this one runs.
          host.runProgress.set(undefined);
          then();
        }
      }
    });
}

export function withoutKey<T>(all: Map<number, T>, id: number): Map<number, T> {
  const rest = new Map(all);
  rest.delete(id);
  return rest;
}

export function computeDrafts(graph: IntegrationGraph | undefined, pathRule: ComponentSchemas['pathRule']): Set<number> {
  return new Set(
    (graph?.nodes ?? [])
      .filter(node => opensOnCanvas(node.flow.editorType) && isDraft(loadFlowGraph(node.flow, node.handler), pathRule))
      .map(node => node.flow.id!),
  );
}

export function computeOwnFlows(
  id: number | undefined,
  savedFlows: IFlow[],
  statuses: Map<number, RuntimeStatus>,
  alerts: Map<number, number>,
  handlers: Record<number, IApiHandler>,
  pathRule: ComponentSchemas['pathRule'],
): IntegrationFlowState[] | undefined {
  const own = savedFlows.filter(flow => flow.integrationId === id);
  if (id === undefined || own.some(flow => !statuses.has(flow.id!))) {
    return undefined;
  }
  return own.map(design => {
    const handler = handlers[design.id!];
    const draft = opensOnCanvas(design.editorType) && isDraft(loadFlowGraph(design, handler), pathRule);
    return {
      id: design.id!,
      name: design.name,
      status: statuses.get(design.id!)!,
      draft,
      alerts: alerts.get(design.id!) ?? 0,
      design,
      handler,
    };
  });
}

export function computeSelectedStats(
  node: NodeView | undefined,
  statsTab: boolean,
  graph: IntegrationGraph | undefined,
  flowStats: Map<number, FlowStatsRead>,
): SelectedFlowStats | undefined {
  if (!node || !statsTab) {
    return undefined;
  }
  const editorType = graph?.nodes.find(shown => shown.flow.id === node.id)?.flow.editorType;
  return {
    node,
    ...flowStatsPanel(flowStats.get(node.id)),
    detailsLink: opensOnCanvas(editorType) ? ['/flow', node.id, 'stats'] : undefined,
    testQuery: testModeQuery(node.editorQuery, 'stats'),
  };
}
