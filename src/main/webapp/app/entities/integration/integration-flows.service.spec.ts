import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { Observable, Subject, defer, lastValueFrom, map, of, throwError, toArray } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';

import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { IntegrationActionResult, IntegrationRuntime, IntegrationService } from './integration.service';

describe('IntegrationFlowsService', () => {
  let calls: string[];
  let getAllRuntimes: jest.Mock<Observable<IntegrationRuntime[]>>;
  let getRuntime: jest.Mock<Observable<IntegrationRuntime>, [number]>;
  let runAction: jest.Mock<Observable<IntegrationActionResult>>;
  let schemas: Observable<unknown>;

  const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
    ({ id, stepType, componentType, ...extra }) as IStep;
  const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
  const logSink = (id: number): IStep => step(id, 'SINK', 'log', { uri: 'done' });
  const visual = (id: number, uri: string, integrationId = 1): IFlow => ({
    id,
    name: `Flow${id}`,
    integrationId,
    editorType: 'visual',
    steps: [timer(id * 10), step(id * 10 + 1, 'SINK', 'file', { uri })],
  });
  const flow = (id: number, status: IntegrationFlowState['status'], draft = false, design: Partial<IFlow> = {}): IntegrationFlowState => ({
    id,
    name: `Flow${id}`,
    status,
    draft,
    alerts: 0,
    design: { id, integrationId: 1, editorType: 'visual', steps: draft ? [] : [timer(id * 10), logSink(id * 10 + 9)], ...design },
  });

  const schemaOf = (component: string): Observable<unknown> => {
    calls.push(`schema ${component}`);
    const directoryName = { kind: 'path', displayName: 'Directory Name', required: true };
    const body = component === 'file' ? { component: { syntax: 'file:directoryName' }, properties: { directoryName } } : {};
    return schemas.pipe(map(() => new HttpResponse({ body })));
  };

  function service(): IntegrationFlowsService {
    schemas = of(undefined);
    calls = [];
    getAllRuntimes = jest.fn(() => of([]));
    getRuntime = jest.fn((id: number) => of({ integrationId: id, flows: [] }));
    runAction = jest.fn(() => of({ done: [], failed: [], skipped: [] }));
    const call =
      (name: string) =>
      (id: number): Observable<HttpResponse<string>> =>
        defer(() => {
          calls.push(`${name} ${id}`);
          return of(new HttpResponse({ body: '{"flow":{"event":"started"}}' }));
        });
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { handlers: () => of({}) } },
        {
          provide: IntegrationService,
          useValue: {
            getAllRuntimes,
            getRuntime,
            runAction,
            removeCollector: (id: number) => (calls.push(`removeCollector ${id}`), of('')),
          },
        },
        {
          provide: FlowService,
          useValue: {
            ...Object.fromEntries(
              ['configure', 'applyTrace', 'start', 'stop', 'pause', 'resume', 'restart'].map(name => [name, call(name)]),
            ),
            getComponentOptions: (component: string) => defer(() => schemaOf(component)),
          },
        },
      ],
    });
    return TestBed.inject(IntegrationFlowsService);
  }

  describe('Running an action on an Integration', () => {
    it('delegates to POST /api/integrations/{id}/{action} and reports initial progress then outcome', async () => {
      const runner = service();
      runAction.mockReturnValue(
        of({
          done: [{ id: 2, name: 'Flow2', editorType: 'visual' }],
          failed: [{ id: 1, name: 'Flow1', editorType: 'visual', reason: 'Port in use' }],
          skipped: [],
        }),
      );

      const reports = await lastValueFrom(runner.run('start', [flow(1, 'inactive'), flow(2, 'paused')], 1).pipe(toArray()));

      expect(runAction).toHaveBeenCalledWith(1, 'start', []);
      expect(reports).toHaveLength(2);
      expect(reports[0]).toEqual({ done: 0, total: 0 });
      expect(reports[1].outcome!.done.map(f => f.id)).toEqual([2]);
      expect(reports[1].outcome!.failed.map(f => [f.id, f.reason])).toEqual([[1, 'Port in use']]);
      expect(reports[1].outcome!.skipped).toEqual([]);
    });

    it('passes schema-checked draftFlowIds to the backend action endpoint', async () => {
      const runner = service();
      const unfinished = flow(5, 'inactive', false, visual(5, ''));
      runAction.mockReturnValue(of({ done: [], failed: [], skipped: [{ id: 5, name: 'Flow5', editorType: 'visual' }] }));

      const last = await lastValueFrom(runner.run('start', [unfinished], 1));

      expect(runAction).toHaveBeenCalledWith(1, 'start', [5]);
      expect(last.outcome!.skipped.map(state => state.id)).toEqual([5]);
    });

    it('turns a transport error from the backend endpoint into a failed outcome', async () => {
      const runner = service();
      runAction.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500, error: { detail: 'Runtime offline' } })));

      const last = await lastValueFrom(runner.run('stop', [flow(1, 'active')], 1));

      expect(last.outcome!.failed.map(f => f.reason)).toEqual(['Runtime offline']);
    });
  });

  describe('Reading the Flows of the Integrations', () => {
    it('reads all Integrations in one request via getAllRuntimes', async () => {
      const reader = service();
      getAllRuntimes.mockReturnValue(
        of([
          { integrationId: 1, flows: [{ flow: visual(1, 'out', 1), status: 'started', alerts: 2 }] },
          { integrationId: 2, flows: [{ flow: visual(5, 'out', 2), status: 'stopped', alerts: 0 }] },
        ]),
      );

      const states = await lastValueFrom(reader.states([1, 2]));

      expect(getAllRuntimes).toHaveBeenCalledTimes(1);
      expect(getRuntime).not.toHaveBeenCalled();
      expect(states.get(1)!.map(s => [s.id, s.status, s.alerts])).toEqual([[1, 'active', 2]]);
      expect(states.get(2)!.map(s => [s.id, s.status, s.alerts])).toEqual([[5, 'inactive', 0]]);
    });

    it('reads a single Integration via getRuntime and marks it null on failure', async () => {
      const reader = service();
      getRuntime.mockReturnValue(throwError(() => new Error('down')));

      const states = await lastValueFrom(reader.states([1]));

      expect(getRuntime).toHaveBeenCalledWith(1);
      expect(getAllRuntimes).not.toHaveBeenCalled();
      expect(states.get(1)).toBeNull();
    });

    it('answers for no Integrations without making requests', async () => {
      const reader = service();
      expect(await lastValueFrom(reader.states([]))).toEqual(new Map());
      expect(getAllRuntimes).not.toHaveBeenCalled();
      expect(getRuntime).not.toHaveBeenCalled();
    });

    it('shows the Flows at once, and marks one with an empty required path as a Draft once schemas arrive', () => {
      const reader = service();
      const arrived = new Subject<void>();
      schemas = arrived;
      getAllRuntimes.mockReturnValue(
        of([
          {
            integrationId: 1,
            flows: [
              { flow: visual(1, 'out', 1), status: 'stopped', alerts: 0 },
              { flow: visual(6, '', 1), status: 'stopped', alerts: 0 },
            ],
          },
          {
            integrationId: 2,
            flows: [
              { flow: visual(2, 'out', 2), status: 'stopped', alerts: 0 },
              { flow: visual(7, '', 2), status: 'stopped', alerts: 0 },
            ],
          },
        ]),
      );
      const drafts: boolean[][] = [];

      reader.states([1, 2]).subscribe(states => drafts.push([...states.values()].flatMap(flows => flows!.map(state => state.draft))));
      expect(drafts).toEqual([[false, false, false, false]]);

      arrived.next();
      arrived.complete();
      expect(drafts.at(-1)).toEqual([false, true, false, true]);
      expect(calls).toEqual(['schema timer', 'schema file']);
    });
  });

  it('makes the calls of a Flows row for one Flow, and hands back its answer', async () => {
    const runner = service();

    const answer = await lastValueFrom(runner.actOnFlow('start', 1));
    await lastValueFrom(runner.actOnFlow('resume', 2));
    await lastValueFrom(runner.actOnFlow('stop', 3));

    expect(answer.body).toBe('{"flow":{"event":"started"}}');
    expect(calls).toEqual(['configure 1', 'applyTrace 1', 'start 1', 'configure 2', 'resume 2', 'removeCollector 3', 'stop 3']);
  });
});
