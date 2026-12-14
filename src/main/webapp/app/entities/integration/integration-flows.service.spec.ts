import { HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { Observable, defer, lastValueFrom, of, throwError, toArray } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { FlowService } from 'app/entities/flow/flow.service';

import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { IntegrationService } from './integration.service';

describe('Running an action on an Integration', () => {
  let calls: string[];
  let answers: Record<string, () => Observable<HttpResponse<string>>>;

  const flow = (id: number, status: IntegrationFlowState['status'], draft = false): IntegrationFlowState => ({
    id,
    name: `Flow${id}`,
    status,
    draft,
    alerts: 0,
  });

  function service(): IntegrationFlowsService {
    calls = [];
    answers = {};
    const call =
      (name: string) =>
      (id: number): Observable<HttpResponse<string>> =>
        defer(() => {
          calls.push(`${name} ${id}`);
          return answers[`${name} ${id}`]?.() ?? of(new HttpResponse({ body: '{"flow":{"event":"started"}}' }));
        });
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: {} },
        { provide: IntegrationService, useValue: { removeCollector: (id: number) => (calls.push(`removeCollector ${id}`), of('')) } },
        {
          provide: FlowService,
          useValue: Object.fromEntries(
            ['configure', 'applyTrace', 'start', 'stop', 'pause', 'resume', 'restart'].map(name => [name, call(name)]),
          ),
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

    expect(calls).toEqual(['configure 1', 'applyTrace 1', 'start 1', 'configure 2', 'resume 2']);
    expect(reports.map(report => `${report.done} of ${report.total}`)).toEqual(['0 of 2', '1 of 2', '2 of 2', '2 of 2']);
    expect(reports.at(-1)!.outcome!.done.map(f => f.id)).toEqual([1, 2]);
  });

  it('names a Flow whose answer reports a failure and one whose request fails, goes on with the rest, and names the Drafts', async () => {
    const runner = service();
    answers['start 1'] = () => of(new HttpResponse({ body: '{"flow":{"status":"error","message":"Port in use"}}' }));
    answers['configure 2'] = () => throwError(() => new Error('down'));

    const reports = await lastValueFrom(
      runner.run('start', [flow(1, 'inactive'), flow(2, 'inactive'), flow(3, 'inactiveError'), flow(4, 'inactive', true)]).pipe(toArray()),
    );

    const outcome = reports.at(-1)!.outcome!;
    expect(outcome.failed.map(f => f.id)).toEqual([1, 2]);
    expect(outcome.done.map(f => f.id)).toEqual([3]);
    expect(outcome.skipped.map(f => f.id)).toEqual([4]);
    expect(calls).toContain('start 3');
  });

  it('stops from the last Flow and removes each trace collector', async () => {
    await lastValueFrom(
      service()
        .run('stop', [flow(1, 'active'), flow(2, 'paused')])
        .pipe(toArray()),
    );

    expect(calls).toEqual(['removeCollector 2', 'stop 2', 'removeCollector 1', 'stop 1']);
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
