import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { firstValueFrom, of, throwError } from 'rxjs';

import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import { FlowGraph } from './flow-graph';
import { GraphStoreServices, storeFlowGraph, storeRefusal } from './flow-graph-store';

describe('storing a Flow graph', () => {
  let requests: string[];
  let services: GraphStoreServices;

  /** Source → Sink, saved as 10 and 13; the Gateway gives a Step without an id the id 50. */
  const graph: FlowGraph = {
    steps: [
      { key: 'step-10', id: 10, kind: 'SOURCE', componentType: 'file' },
      { key: 'new-1', kind: 'SINK', componentType: 'file' },
    ],
    links: [{ from: 'step-10', to: 'new-1', transport: 'sync' }],
    repaired: false,
  };
  const steps: IStep[] = [{ id: 10, stepType: 'SOURCE', flowId: 7 } as IStep, { stepType: 'SINK', flowId: 7 } as IStep];

  beforeEach(() => {
    requests = [];
    services = {
      steps: {
        updateMultiple: jest.fn((sent: IStep[]) => {
          requests.push(`update Steps ${sent.map(step => step.id ?? 'new').join(',')}`);
          return of(new HttpResponse({ body: sent.map(step => ({ ...step, id: step.id ?? 50 })) }));
        }),
        delete: jest.fn((id: number) => {
          requests.push(`delete Step ${id}`);
          return of(new HttpResponse({}));
        }),
      },
      links: {
        deleteByStepId: jest.fn((id: number) => {
          requests.push(`delete Links of ${id}`);
          return of(new HttpResponse({}));
        }),
        create: jest.fn((link: ILink) => {
          requests.push(`create Link ${link.name} ${link.bound} ${link.stepId}`);
          return of(new HttpResponse({ body: link }));
        }),
      },
    };
  });

  it('updates the Steps, deletes their Links and creates every Link with the ids the Gateway gave', async () => {
    const ids = await firstValueFrom(storeFlowGraph(services, graph, 7, ['step-10', 'new-1'], steps, []));

    expect(requests).toEqual([
      'update Steps 10,new',
      'delete Links of 10',
      'delete Links of 50',
      'create Link 7-50 out 10',
      'create Link 7-50 in 50',
    ]);
    expect([...ids]).toEqual([
      ['step-10', 10],
      ['new-1', 50],
    ]);
  });

  it('deletes the Links of a removed Step, then the Step itself, before the Links are created', async () => {
    const removed = [{ id: 12, stepType: 'ACTION' } as IStep];

    await firstValueFrom(storeFlowGraph(services, graph, 7, ['step-10', 'new-1'], steps, removed));

    expect(requests).toEqual([
      'update Steps 10,new',
      'delete Links of 10',
      'delete Links of 50',
      'delete Links of 12',
      'delete Step 12',
      'create Link 7-50 out 10',
      'create Link 7-50 in 50',
    ]);
  });

  it('passes a failed request on and goes no further', async () => {
    const failure = new HttpErrorResponse({ status: 500 });
    (services.links.deleteByStepId as jest.Mock).mockReturnValue(throwError(() => failure));

    await expect(firstValueFrom(storeFlowGraph(services, graph, 7, ['step-10', 'new-1'], steps, []))).rejects.toBe(failure);
    expect(services.steps.delete).not.toHaveBeenCalled();
    expect(services.links.create).not.toHaveBeenCalled();
  });

  it('leaves to the Flow editor a graph it shows read-only, or repaired, or with Steps not saved yet', () => {
    const saved: FlowGraph = { ...graph, steps: [graph.steps[0]], links: [] };

    expect(storeRefusal(saved)).toBeUndefined();
    expect(storeRefusal({ ...saved, readOnlyReason: 'Read only.' })).toBe('Read only.');
    const incomplete =
      'The Links of this Flow are incomplete. Open it in the Flow editor, which shows them repaired, and save it there first.';
    expect(storeRefusal({ ...saved, repaired: true })).toBe(incomplete);
    expect(storeRefusal(graph)).toBe(incomplete);
  });
});
