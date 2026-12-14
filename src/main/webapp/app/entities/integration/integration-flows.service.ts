import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, concat, concatMap, defer, forkJoin, from, map, of, switchMap } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { FlowService } from 'app/entities/flow/flow.service';
import { RuntimeStatus, flowFailureOf, runtimeStatusOf } from 'app/entities/flow/flow-status';
import { isDraft, loadFlowGraph, opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { IFlow } from 'app/shared/model/flow.model';
import { IntegrationAction, actionPlan } from './integration-actions';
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
}

/** How far an action on an Integration got; the last report also says what it did. */
export interface IntegrationRun {
  done: number;
  total: number;
  outcome?: { done: IntegrationFlowState[]; failed: IntegrationFlowState[]; skipped: IntegrationFlowState[] };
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

  /** The state of each Flow, by Integration id. */
  states(integrationIds: number[]): Observable<Map<number, IntegrationFlowState[]>> {
    return this.apiService.handlers().pipe(
      catchError(() => of<Record<number, IApiHandler>>({})),
      switchMap(handlers => forkJoin(integrationIds.map(id => this.statesOf(id, handlers)))),
      map(states => new Map(integrationIds.map((id, i) => [id, states[i]]))),
    );
  }

  /** Runs the action on the Flows one after another. A Flow that fails doesn't stop the others. */
  run(action: IntegrationAction, flows: IntegrationFlowState[]): Observable<IntegrationRun> {
    return defer(() => {
      const { steps, skipped } = actionPlan(action, flows);
      const done: IntegrationFlowState[] = [];
      const failed: IntegrationFlowState[] = [];
      const total = steps.length;
      return concat(
        of({ done: 0, total }),
        from(steps).pipe(
          concatMap(({ flow, call }) =>
            this.actOnFlow(call, flow.id).pipe(
              map(response => !flowFailureOf(response.body)),
              catchError(() => of(false)),
              map(ok => {
                (ok ? done : failed).push(flow);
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

  private statesOf(integrationId: number, handlers: Record<number, IApiHandler>): Observable<IntegrationFlowState[]> {
    return this.flowService.getFlowByIntegrationId(integrationId, { size: ALL_FLOWS }).pipe(
      switchMap(response => {
        const flows = response.body ?? [];
        return flows.length ? forkJoin(flows.map(flow => this.state(flow, handlers[flow.id!]))) : of([]);
      }),
    );
  }

  private state(flow: IFlow, handler: IApiHandler | undefined): Observable<IntegrationFlowState> {
    const draft = opensOnCanvas(flow.editorType) && isDraft(loadFlowGraph(flow, handler));
    const status$ = this.flowService.getFlowStatus(flow.id!).pipe(
      map(response => runtimeStatusOf(response.body)),
      catchError(() => of<RuntimeStatus>('inactive')),
    );
    const alerts$ = this.flowService.getFlowAlertsPage(flow.id!, 0, 0).pipe(
      map(response => response.body?.total ?? 0),
      catchError(() => of(0)),
    );
    return forkJoin([status$, alerts$]).pipe(map(([status, alerts]) => ({ id: flow.id!, name: flow.name, status, draft, alerts })));
  }
}
