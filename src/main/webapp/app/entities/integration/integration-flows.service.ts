import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, concat, forkJoin, map, of, switchMap } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { FlowService } from 'app/entities/flow/flow.service';
import { RuntimeStatus, runtimeStatusOf } from 'app/entities/flow/flow-status';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { isDraft, loadFlowGraph, opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { EditorType, IFlow } from 'app/shared/model/flow.model';
import { IntegrationAction } from './integration-actions';
import { IntegrationActionResult, IntegrationFlowRuntime, IntegrationService } from './integration.service';

/** What the overview shows of a Flow: its Flow status, whether it is a Draft, and how many Alerts it has. */
export interface IntegrationFlowState {
  id: number;
  name?: string;
  status: RuntimeStatus;
  draft: boolean;
  alerts: number;
  /** The Flow as it was read, and its Operation when it is a Handler Flow: Drafts and links read from them. */
  design: IFlow;
  handler?: IApiHandler;
  /** It runs or is paused with an older design than the one saved. */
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
 * Reads live Integration Flow states from the backend runtime summary endpoints (one request for all Integrations or
 * one Integration) and delegates Integration-level lifecycle actions (start, stop, pause, resume, restart) to the
 * backend so channel dependency ordering and Flow execution happen server-side.
 */
@Injectable({ providedIn: 'root' })
export class IntegrationFlowsService {
  private readonly flowService = inject(FlowService);
  private readonly apiService = inject(ApiService);
  private readonly integrationService = inject(IntegrationService);
  private readonly schemas = inject(ComponentSchemas);

  /**
   * The state of each Flow, by Integration id; null for an Integration whose runtime summary could not be read.
   * Emits again once the path rules of the Flows' Components are read, as a Draft check also knows empty required paths.
   */
  states(integrationIds: number[]): Observable<Map<number, IntegrationFlowState[] | null>> {
    if (!integrationIds.length) {
      return of(new Map());
    }
    const runtimes$ =
      integrationIds.length === 1
        ? this.integrationService.getRuntime(integrationIds[0]).pipe(
            map(runtime => new Map<number, IntegrationFlowRuntime[] | null>([[runtime.integrationId, runtime.flows]])),
            catchError(() => of(new Map<number, IntegrationFlowRuntime[] | null>([[integrationIds[0], null]]))),
          )
        : this.integrationService.getAllRuntimes().pipe(
            map(runtimes => {
              const byId = new Map<number, IntegrationFlowRuntime[] | null>(runtimes.map(r => [r.integrationId, r.flows]));
              return new Map<number, IntegrationFlowRuntime[] | null>(integrationIds.map(id => [id, byId.get(id) ?? []]));
            }),
            catchError(() => of(new Map<number, IntegrationFlowRuntime[] | null>(integrationIds.map(id => [id, null])))),
          );

    return forkJoin({
      handlers: this.apiService.handlers().pipe(catchError(() => of<Record<number, IApiHandler>>({}))),
      runtimes: runtimes$,
    }).pipe(
      switchMap(({ handlers, runtimes }) => {
        const toStates = (): Map<number, IntegrationFlowState[] | null> =>
          new Map(
            integrationIds.map(id => {
              const flows = runtimes.get(id);
              return [id, flows ? flows.map(entry => this.toFlowState(entry, handlers[entry.flow.id!])) : null];
            }),
          );
        const designs = [...runtimes.values()].flatMap(flows => flows ?? []).map(entry => entry.flow);
        return concat(of(toStates()), this.schemas.loadFor(designs).pipe(map(toStates)));
      }),
    );
  }

  /**
   * Runs the action on the Integration's Flows via the backend lifecycle endpoint, which executes them in channel
   * dependency order (receivers before senders for start/resume/restart; senders before receivers for stop/pause).
   */
  run(action: IntegrationAction, flows: IntegrationFlowState[], integrationId?: number): Observable<IntegrationRun> {
    const id = integrationId ?? flows[0]?.design.integrationId;
    const designs = flows.map(flow => flow.design);
    if (id == null) {
      return of({ done: 0, total: 0, outcome: { done: [], failed: [], skipped: [] } });
    }
    return concat(
      // Reported before anything is sent, so a second click finds the action running.
      of({ done: 0, total: 0 }),
      this.schemas.loadFor(designs).pipe(
        switchMap(() => {
          const checked = flows.map(flow => this.withDraft(flow));
          const draftFlowIds = checked.filter(flow => flow.draft).map(flow => flow.id);
          return this.integrationService.runAction(id, action, draftFlowIds).pipe(
            map(result => this.toRun(result, checked)),
            catchError((error: HttpErrorResponse | Error) => {
              const reason =
                error instanceof HttpErrorResponse
                  ? (error.error?.detail ?? error.error?.message ?? (typeof error.error === 'string' && error.error) ?? error.message)
                  : error.message;
              return of<IntegrationRun>({
                done: 0,
                total: 0,
                outcome: {
                  done: [],
                  failed: [{ id: 0, name: 'Integration', status: 'inactiveError', draft: false, alerts: 0, design: {}, reason }],
                  skipped: [],
                },
              });
            }),
          );
        }),
      ),
    );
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

  private toFlowState(entry: IntegrationFlowRuntime, handler: IApiHandler | undefined): IntegrationFlowState {
    return this.withDraft({
      id: entry.flow.id!,
      name: entry.flow.name,
      status: runtimeStatusOf(entry.status),
      draft: false,
      alerts: entry.alerts ?? 0,
      design: entry.flow,
      handler,
    });
  }

  private withDraft(flow: IntegrationFlowState): IntegrationFlowState {
    const { design, handler } = flow;
    return { ...flow, draft: opensOnCanvas(design.editorType) && isDraft(loadFlowGraph(design, handler), this.schemas.pathRule) };
  }

  private toRun(result: IntegrationActionResult, flows: IntegrationFlowState[]): IntegrationRun {
    const byId = new Map(flows.map(flow => [flow.id, flow]));
    const lookup = (item: { id: number; name?: string; editorType?: EditorType }): IntegrationFlowState =>
      byId.get(item.id) ?? {
        id: item.id,
        name: item.name,
        status: 'inactive',
        draft: false,
        alerts: 0,
        design: { id: item.id, name: item.name, editorType: item.editorType },
      };
    const done = result.done.map(lookup);
    const failed = result.failed.map(item => ({ ...lookup(item), reason: item.reason }));
    const skipped = result.skipped.map(lookup);
    const total = done.length + failed.length;
    return { done: total, total, outcome: { done, failed, skipped } };
  }
}
