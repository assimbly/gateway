import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import dayjs from 'dayjs/esm';
import { Observable, catchError, concat, concatMap, defer, forkJoin, from, map, of, switchMap } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { FlowService } from 'app/entities/flow/flow.service';
import { FlowFailure, RuntimeStatus, failureOfError, flowFailureOf, runtimeStatusOf } from 'app/entities/flow/flow-status';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { isDraft, loadFlowGraph, opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { RouteService } from 'app/entities/route/route.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IntegrationAction, actionPlan } from './integration-actions';
import { isRouteFlow, startOrder } from './integration-graph';
import { xmlByRoute } from './integration-route';
import { IntegrationService } from './integration.service';

/** Every Flow of an Integration at once, as the Flows list reads them. */
const ALL_FLOWS = 1000;

/** What the overview shows of a Flow: its Flow status, whether it is a Draft, and how many Alerts it has. */
export interface IntegrationFlowState {
  id: number;
  name?: string;
  status: RuntimeStatus;
  draft: boolean;
  alerts: number;
  /** The Flow as it was read, and its Operation when it is a Handler Flow: an action reads the order and the Drafts from them. */
  design: IFlow;
  handler?: IApiHandler;
  /** It runs or is paused with an older design than the one saved; only Start reads it. */
  outdated?: boolean;
}

/** A Flow the action failed on, with why: what the runtime answered, or else why the request failed. */
export type FailedFlow = IntegrationFlowState & { reason: string };

/** How far an action on an Integration got; the last report also says what it did. */
export interface IntegrationRun {
  done: number;
  total: number;
  outcome?: { done: IntegrationFlowState[]; failed: FailedFlow[]; skipped: IntegrationFlowState[] };
}

/**
 * The Flows of each Integration, read as the Flows list reads them: whether a Flow is a Draft comes from its design,
 * which the list of Flows carries, and a Handler Flow needs its Operation for that. Its Flow status and its Alerts
 * count are a request each. Starting, stopping and so on make the calls a Flows row makes, one Flow at a time.
 */
@Injectable({ providedIn: 'root' })
export class IntegrationFlowsService {
  private readonly flowService = inject(FlowService);
  private readonly apiService = inject(ApiService);
  private readonly integrationService = inject(IntegrationService);
  private readonly routeService = inject(RouteService);
  private readonly schemas = inject(ComponentSchemas);

  /**
   * The state of each Flow, by Integration id; null for an Integration whose Flows could not be read. Emits again once
   * the path rules of the Flows' Components are read, as a Flows row then also knows a Step with an empty path.
   */
  states(integrationIds: number[]): Observable<Map<number, IntegrationFlowState[] | null>> {
    if (!integrationIds.length) {
      return of(new Map());
    }
    return this.apiService.handlers().pipe(
      catchError(() => of<Record<number, IApiHandler>>({})),
      switchMap(handlers => forkJoin(integrationIds.map(id => this.statesOf(id, handlers).pipe(catchError(() => of(null)))))),
      switchMap(states => {
        const byId = (): Map<number, IntegrationFlowState[] | null> =>
          new Map(integrationIds.map((id, i) => [id, states[i]?.map(flow => this.withDraft(flow)) ?? null]));
        const designs = states.flatMap(flows => flows ?? []).map(flow => flow.design);
        return concat(of(byId()), this.schemas.loadFor(designs).pipe(map(byId)));
      }),
    );
  }

  /**
   * Runs the action on the Flows one after another, receivers before senders, or the other way for Stop and Pause. A
   * Flow that fails doesn't stop the others.
   */
  run(action: IntegrationAction, flows: IntegrationFlowState[]): Observable<IntegrationRun> {
    const designs = flows.map(flow => flow.design);
    return concat(
      // Reported before anything is read, so a second click finds the action running.
      of({ done: 0, total: actionPlan(action, flows).steps.length }),
      forkJoin([
        this.routesOf(designs),
        this.schemas.loadFor(designs),
        action === 'start' ? this.outdatedOf(flows) : of(new Set<number>()),
      ]).pipe(
        map(([routes, _, outdated]) =>
          startOrder(designs, routes).map(id => ({ ...this.withDraft(flows.find(flow => flow.id === id)!), outdated: outdated.has(id) })),
        ),
        switchMap(ordered => this.runInOrder(action, ordered)),
      ),
    );
  }

  private runInOrder(action: IntegrationAction, flows: IntegrationFlowState[]): Observable<IntegrationRun> {
    return defer(() => {
      const { steps, skipped } = actionPlan(action, flows);
      const done: IntegrationFlowState[] = [];
      const failed: FailedFlow[] = [];
      const total = steps.length;
      return concat(
        from(steps).pipe(
          concatMap(({ flow, call }) =>
            this.actOnFlow(call, flow.id).pipe(
              map(response => flowFailureOf(response.body)),
              // As FlowService records it: the runtime's answer, else the request's own error.
              catchError(error => of(flowFailureOf(error?.error) ?? failureOfError(error?.message))),
              map(failure => {
                if (failure) {
                  failed.push({ ...flow, reason: reasonOf(failure) });
                } else {
                  done.push(flow);
                }
                return { done: done.length + failed.length, total };
              }),
            ),
          ),
        ),
        defer(() => of({ done: total, total, outcome: { done, failed, skipped } })),
      );
    });
  }

  /** Makes the calls a Flows row makes for the action on one Flow. FlowService records a failure as an Alert. */
  actOnFlow(call: IntegrationAction, flowId: number): Observable<HttpResponse<string>> {
    const flows = this.flowService;
    switch (call) {
      case 'start':
        return flows.configure(flowId).pipe(
          switchMap(() => flows.applyTrace(flowId)),
          switchMap(() => flows.start(flowId)),
        );
      case 'restart':
        return flows.configure(flowId).pipe(
          switchMap(() => flows.applyTrace(flowId)),
          switchMap(() => flows.restart(flowId)),
        );
      case 'resume':
        return flows.configure(flowId).pipe(switchMap(() => flows.resume(flowId)));
      case 'pause':
        return flows.pause(flowId);
      case 'stop':
        // As a row does: the trace collector goes with the Flow, and its answer doesn't matter.
        this.integrationService.removeCollector(flowId).subscribe({ error: () => undefined });
        return flows.stop(flowId);
    }
  }

  /**
   * The running and paused Flows whose design was saved after they started: a running Flow keeps the design it started
   * with. The start is told by the Gateway's own clock, from the Date of the answer, so the browser's clock doesn't count.
   */
  private outdatedOf(flows: IntegrationFlowState[]): Observable<Set<number>> {
    const running = flows.filter(flow => (flow.status === 'active' || flow.status === 'paused') && flow.design.lastModified);
    if (!running.length) {
      return of(new Set<number>());
    }
    const outdated = (flow: IntegrationFlowState): Observable<boolean> =>
      this.flowService.getFlowStats(flow.id).pipe(
        map(response => {
          const uptime = response.body?.flow.uptimeMillis;
          if (uptime === undefined) {
            return false;
          }
          const now = response.headers.get('Date');
          return dayjs(flow.design.lastModified).valueOf() > (now ? Date.parse(now) : Date.now()) - uptime;
        }),
        // Without the stats the Flow is left running as it is, as before.
        catchError(() => of(false)),
      );
    return forkJoin(running.map(outdated)).pipe(map(answers => new Set(running.filter((_, i) => answers[i]).map(flow => flow.id))));
  }

  /** The XML of the Routes, which says where a Camel route Flow sends to; read only when there is one. */
  private routesOf(flows: IFlow[]): Observable<Map<number, string>> {
    return flows.some(isRouteFlow)
      ? this.routeService.query().pipe(
          map(response => xmlByRoute(response.body ?? [])),
          // Without it the action still runs, only without the Channels of those Flows.
          catchError(() => of(new Map<number, string>())),
        )
      : of(new Map());
  }

  private withDraft(flow: IntegrationFlowState): IntegrationFlowState {
    const { design, handler } = flow;
    return { ...flow, draft: opensOnCanvas(design.editorType) && isDraft(loadFlowGraph(design, handler), this.schemas.pathRule) };
  }

  private statesOf(integrationId: number, handlers: Record<number, IApiHandler>): Observable<IntegrationFlowState[]> {
    return this.flowService.getFlowByIntegrationId(integrationId, { size: ALL_FLOWS }).pipe(
      switchMap(response => {
        const flows = response.body ?? [];
        return flows.length ? forkJoin(flows.map(flow => this.state(flow, handlers[flow.id!]))) : of([]);
      }),
    );
  }

  private state(flow: IFlow, handler: IApiHandler | undefined): Observable<IntegrationFlowState> {
    const status$ = this.flowService.getFlowStatus(flow.id!).pipe(
      map(response => runtimeStatusOf(response.body)),
      catchError(() => of<RuntimeStatus>('inactive')),
    );
    const alerts$ = this.flowService.getFlowAlertsPage(flow.id!, 0, 0).pipe(
      map(response => response.body?.total ?? 0),
      catchError(() => of(0)),
    );
    return forkJoin([status$, alerts$]).pipe(
      map(([status, alerts]) => this.withDraft({ id: flow.id!, name: flow.name, status, draft: false, alerts, design: flow, handler })),
    );
  }
}

/** The failed Steps' messages say most; without them, the summary, which is then the runtime's message for the Flow. */
function reasonOf(failure: FlowFailure): string {
  return failure.steps.length ? failure.steps.map(step => step.message).join(' ') : failure.summary;
}
