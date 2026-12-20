import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { Observable, Subject, defer, lastValueFrom, map, of, throwError, toArray } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { RouteService } from 'app/entities/route/route.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';

import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { IntegrationService } from './integration.service';

describe('Running an action on an Integration', () => {
  let calls: string[];
  let answers: Record<string, () => Observable<HttpResponse<string>>>;

  let routeQuery: jest.Mock;
  let flowsOf: jest.Mock;
  /** The stats answer of a running Flow: how long it runs, and the Gateway's clock. */
  let stats: Record<number, () => Observable<HttpResponse<unknown>>>;

  const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
    ({ id, stepType, componentType, ...extra }) as IStep;
  const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
  const callFlow = (id: number, targetFlowId: number): IStep => step(id, 'SINK', 'flowlink', { options: `targetFlowId=${targetFlowId}` });
  const callFlowSource = (id: number): IStep => step(id, 'SOURCE', 'flowlink');
  const logSink = (id: number): IStep => step(id, 'SINK', 'log', { uri: 'done' });
  /** A Visual Flow without Steps is a Draft; one from a Source to a Sink is not. */
  const flow = (id: number, status: IntegrationFlowState['status'], draft = false, design: Partial<IFlow> = {}): IntegrationFlowState => ({
    id,
    name: `Flow${id}`,
    status,
    draft,
    alerts: 0,
    design: { id, editorType: 'visual', steps: draft ? [] : [timer(id * 10), logSink(id * 10 + 9)], ...design },
  });

  /** Only a file Step needs a path; `schemas` is when the answer comes. */
  let schemas: Observable<unknown>;
  const schemaOf = (component: string): Observable<unknown> => {
    calls.push(`schema ${component}`);
    const directoryName = { kind: 'path', displayName: 'Directory Name', required: true };
    const body = component === 'file' ? { component: { syntax: 'file:directoryName' }, properties: { directoryName } } : {};
    return schemas.pipe(map(() => new HttpResponse({ body })));
  };
  /** The calls for the Flows themselves, without the schema reads that check whether one is a Draft. */
  const flowCalls = (): string[] => calls.filter(call => !call.startsWith('schema '));

  function service(): IntegrationFlowsService {
    schemas = of(undefined);
    calls = [];
    answers = {};
    routeQuery = jest.fn(() =>
      of(new HttpResponse({ body: [{ id: 100, content: '<route><from uri="timer:x"/><to uri="sync:2"/></route>' }] })),
    );
    flowsOf = jest.fn();
    stats = {};
    const call =
      (name: string) =>
      (id: number): Observable<HttpResponse<string>> =>
        defer(() => {
          calls.push(`${name} ${id}`);
          return answers[`${name} ${id}`]?.() ?? of(new HttpResponse({ body: '{"flow":{"event":"started"}}' }));
        });
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { handlers: () => of({}) } },
        { provide: RouteService, useValue: { query: routeQuery } },
        { provide: IntegrationService, useValue: { removeCollector: (id: number) => (calls.push(`removeCollector ${id}`), of('')) } },
        {
          provide: FlowService,
          useValue: {
            ...Object.fromEntries(
              ['configure', 'applyTrace', 'start', 'stop', 'pause', 'resume', 'restart'].map(name => [name, call(name)]),
            ),
            getFlowByIntegrationId: flowsOf,
            getFlowStats: (id: number) => defer(() => (calls.push(`stats ${id}`), stats[id]())),
            getFlowStatus: () => of(new HttpResponse({ body: 'stopped' })),
            getFlowAlertsPage: () => of(new HttpResponse({ body: { total: 0 } })),
            getComponentOptions: (component: string) => defer(() => schemaOf(component)),
          },
        },
      ],
    });
    return TestBed.inject(IntegrationFlowsService);
  }

  it('starts one Flow after another, configuring and applying the trace first, and reports its progress', async () => {
    const reports = await lastValueFrom(
      service()
        .run('start', [flow(1, 'inactive'), flow(2, 'paused')])
        .pipe(toArray()),
    );

    expect(flowCalls()).toEqual(['configure 1', 'applyTrace 1', 'start 1', 'configure 2', 'resume 2']);
    expect(reports.map(report => `${report.done} of ${report.total}`)).toEqual(['0 of 2', '1 of 2', '2 of 2', '2 of 2']);
    expect(reports.at(-1)!.outcome!.done.map(f => f.id)).toEqual([1, 2]);
  });

  it('names a Flow whose answer reports a failure and one whose request fails, and goes on with the rest', async () => {
    const runner = service();
    answers['start 1'] = () => of(new HttpResponse({ body: '{"flow":{"status":"error","message":"Port in use"}}' }));
    answers['configure 2'] = () => throwError(() => new Error('down'));

    const reports = await lastValueFrom(
      runner.run('start', [flow(1, 'inactive'), flow(2, 'inactive'), flow(3, 'inactiveError')]).pipe(toArray()),
    );

    const outcome = reports.at(-1)!.outcome!;
    expect(outcome.failed.map(f => [f.id, f.reason])).toEqual([
      [1, 'Port in use'],
      [2, 'down'],
    ]);
    expect(outcome.done.map(f => f.id)).toEqual([3]);
    expect(outcome.skipped).toEqual([]);
    expect(calls).toContain('start 3');
  });

  it("says why a Flow did not start: the runtime's message, or its failed Steps' messages", async () => {
    const runner = service();
    const decrypt = "Could not decrypt the 'password' of connection 'Gateway broker'. Enter the value again and reinstall the flow.";
    answers['start 1'] = () =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 500,
            error: JSON.stringify({ flow: { id: '1', event: 'start', message: decrypt, status: 'failed' } }),
          }),
      );
    answers['start 2'] = () =>
      of(
        new HttpResponse({
          body: JSON.stringify({
            flow: {
              status: 'failed',
              installed: { total: 2, failed: 1 },
              steps: [{ id: '29', status: 'error', uri: 'sjms:in', message: 'Connection refused' }],
            },
          }),
        }),
      );

    const reports = await lastValueFrom(runner.run('start', [flow(1, 'inactive'), flow(2, 'inactive')]).pipe(toArray()));

    expect(reports.at(-1)!.outcome!.failed.map(f => [f.id, f.reason])).toEqual([
      [1, decrypt],
      [2, 'Connection refused'],
    ]);
  });

  it('starts no Flow of an Integration with a Draft, and names the Draft', async () => {
    const reports = await lastValueFrom(
      service()
        .run('start', [flow(1, 'inactive'), flow(4, 'inactive', true)])
        .pipe(toArray()),
    );

    expect(reports.at(-1)!.outcome!.skipped.map(f => f.id)).toEqual([4]);
    expect(calls.filter(call => call.startsWith('start '))).toEqual([]);
  });

  it('stops from the last Flow and removes each trace collector', async () => {
    await lastValueFrom(
      service()
        .run('stop', [flow(1, 'active'), flow(2, 'paused')])
        .pipe(toArray()),
    );

    expect(flowCalls()).toEqual(['removeCollector 2', 'stop 2', 'removeCollector 1', 'stop 1']);
  });

  describe('a Flow that runs an older design', () => {
    const now = 'Sun, 20 Dec 2026 11:00:00 GMT';
    const savedAt = (time: string): Partial<IFlow> => ({ lastModified: time as unknown as IFlow['lastModified'] });
    /** Started at 10:00, by the Gateway's clock. */
    const runsSinceTen = (): Observable<HttpResponse<unknown>> =>
      of(new HttpResponse({ body: { flow: { uptimeMillis: 3_600_000 } }, headers: new HttpHeaders({ Date: now }) }));

    it('is restarted by Start when it was saved after it started, and one saved before keeps running', async () => {
      const runner = service();
      stats[1] = runsSinceTen;
      stats[2] = runsSinceTen;

      const reports = await lastValueFrom(
        runner
          .run('start', [
            flow(1, 'active', false, savedAt('2026-12-20T10:30:00Z')),
            flow(2, 'active', false, savedAt('2026-12-20T09:30:00Z')),
            flow(3, 'inactive'),
          ])
          .pipe(toArray()),
      );

      expect(flowCalls()).toEqual([
        'stats 1',
        'stats 2',
        'configure 1',
        'applyTrace 1',
        'restart 1',
        'configure 3',
        'applyTrace 3',
        'start 3',
      ]);
      expect(reports.at(-1)!.outcome!.done.map(f => f.id)).toEqual([1, 3]);
    });

    it('keeps running as it is when its stats can not be read, and Stop reads none', async () => {
      const runner = service();
      stats[1] = () => throwError(() => new Error('down'));

      await lastValueFrom(runner.run('start', [flow(1, 'active', false, savedAt('2026-12-20T10:30:00Z'))]));
      await lastValueFrom(runner.run('stop', [flow(1, 'active', false, savedAt('2026-12-20T10:30:00Z'))]));

      expect(flowCalls()).toEqual(['stats 1', 'removeCollector 1', 'stop 1']);
    });
  });

  describe('in the order of the Channels', () => {
    const sender = (status: IntegrationFlowState['status']): IntegrationFlowState =>
      flow(1, status, false, { steps: [timer(10), callFlow(11, 2)] });
    const receiver = (status: IntegrationFlowState['status']): IntegrationFlowState =>
      flow(2, status, false, { steps: [callFlowSource(20), logSink(29)] });
    const route = flow(3, 'inactive', false, { editorType: 'route', steps: [step(30, 'ROUTE', '', { routeId: 100 })] });
    const started = (): string[] => calls.filter(call => call.startsWith('start '));

    it('starts a receiver before its sender, and stops the other way, without reading the Routes', async () => {
      const runner = service();

      await lastValueFrom(runner.run('start', [sender('inactive'), receiver('inactive')]));
      expect(started()).toEqual(['start 2', 'start 1']);

      await lastValueFrom(runner.run('stop', [sender('active'), receiver('active')]));
      expect(calls.filter(call => call.startsWith('stop '))).toEqual(['stop 1', 'stop 2']);
      expect(routeQuery).not.toHaveBeenCalled();
    });

    it('reads where a Camel route Flow sends to from its Route', async () => {
      await lastValueFrom(service().run('start', [route, receiver('inactive')]));

      expect(started()).toEqual(['start 2', 'start 3']);
    });

    it('still starts the Flows when the Routes can not be read', async () => {
      const runner = service();
      routeQuery.mockReturnValue(throwError(() => new Error('down')));

      await lastValueFrom(runner.run('start', [route, receiver('inactive')]));

      expect(started()).toEqual(['start 3', 'start 2']);
    });

    it('reports that it runs before the Routes are read', () => {
      const runner = service();
      routeQuery.mockReturnValue(new Subject());
      const reports: string[] = [];

      runner.run('start', [route, receiver('inactive')]).subscribe(report => reports.push(`${report.done} of ${report.total}`));

      expect(reports).toEqual(['0 of 2']);
    });
  });

  describe('Reading the Flows of the Integrations', () => {
    const visual = (id: number, uri: string): IFlow => ({
      id,
      name: `Flow${id}`,
      editorType: 'visual',
      steps: [timer(id * 10), step(id * 10 + 1, 'SINK', 'file', { uri })],
    });

    it('reads the other Integrations when the Flows of one can not be read', async () => {
      const reader = service();
      flowsOf.mockImplementation((id: number) =>
        id === 1 ? throwError(() => new Error('down')) : of(new HttpResponse({ body: [visual(5, 'out')] })),
      );

      const states = await lastValueFrom(reader.states([1, 2]));

      expect(states.get(1)).toBeNull();
      expect(states.get(2)!.map(state => state.id)).toEqual([5]);
    });

    it('answers for no Integrations too', async () => {
      expect(await lastValueFrom(service().states([]))).toEqual(new Map());
    });

    it('shows the Flows at once, and one with an empty required path as a Draft once the rules are read, a request per Component', () => {
      const reader = service();
      const arrived = new Subject<void>();
      schemas = arrived;
      flowsOf.mockImplementation((id: number) => of(new HttpResponse({ body: [visual(id, 'out'), visual(id + 5, '')] })));
      const drafts: boolean[][] = [];

      reader.states([1, 2]).subscribe(states => drafts.push([...states.values()].flatMap(flows => flows!.map(state => state.draft))));
      expect(drafts).toEqual([[false, false, false, false]]);

      arrived.next();
      arrived.complete();
      expect(drafts.at(-1)).toEqual([false, true, false, true]);
      expect(calls).toEqual(['schema timer', 'schema file']);
    });

    it('never starts a Flow with an empty required path, also when its rules were not read yet', async () => {
      const unfinished = flow(5, 'inactive', false, visual(5, ''));

      const last = await lastValueFrom(service().run('start', [unfinished]));

      expect(last.outcome!.skipped.map(state => state.id)).toEqual([5]);
      expect(calls).not.toContain('start 5');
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
