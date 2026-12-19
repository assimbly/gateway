import { HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ApiService } from 'app/entities/api/api.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { PathChildren } from 'app/shared/editor';
import { IFlow } from 'app/shared/model/flow.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import { FlowService } from './flow.service';
import { PathMenus, flowPath, integrationPath, pathMenus, savedStepsReader } from './flow-path';

const link = (name: string, bound: 'in' | 'out'): ILink => ({ name, bound, transport: 'sync' });
const step = (id: number, stepType: string, links: ILink[], extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType: 'file', uri: `file:dir${id}`, links, ...extra }) as IStep;

/** Saved Sink first: the menu follows the Links from the Source, not the order the Steps were read in. */
const orders: IFlow = {
  id: 7,
  name: 'Orders',
  editorType: 'visual',
  integrationId: 3,
  steps: [
    step(13, 'SINK', [link('7-13', 'in')]),
    step(10, 'SOURCE', [link('7-12', 'out')]),
    step(12, 'ACTION', [link('7-12', 'in'), link('7-13', 'out')], { name: 'Check', componentType: 'log', uri: 'log:check' }),
  ],
};

describe('the menus of the path', () => {
  let integrationQuery: jest.Mock;
  let flowsOf: jest.Mock;
  let flowFind: jest.Mock;
  let handlerOf: jest.Mock;
  let menus: PathMenus;

  const read = (children: PathChildren | undefined): Promise<unknown[]> =>
    firstValueFrom(children!.read()).then(items =>
      items.map(({ label, link: to, queryParams, current }) => [label, to, queryParams, current]),
    );

  beforeEach(() => {
    integrationQuery = jest.fn(() =>
      of(
        new HttpResponse({
          body: [
            { id: 3, name: 'Order process' },
            { id: 1, name: 'default', standalone: true },
            { id: 4, name: 'Billing' },
          ],
        }),
      ),
    );
    flowsOf = jest.fn(() =>
      of(
        new HttpResponse({
          body: [
            { id: 7, name: 'Orders', editorType: 'visual' },
            { id: 8, name: 'Routes', editorType: 'route' },
          ],
        }),
      ),
    );
    flowFind = jest.fn((id: number) => of(new HttpResponse({ body: { ...orders, id } })));
    handlerOf = jest.fn(() => of({ method: 'GET', fullPath: '/orders', declaredStatuses: ['200'] }));
    TestBed.configureTestingModule({
      providers: [
        { provide: IntegrationService, useValue: { query: integrationQuery } },
        { provide: FlowService, useValue: { getFlowByIntegrationId: flowsOf, find: flowFind } },
        { provide: ApiService, useValue: { handlerOf } },
      ],
    });
    menus = TestBed.runInInjectionContext(() => pathMenus());
  });

  it('lists every Integration under Integrations, the Default Integration first, the current one marked', async () => {
    const integrations = menus.integrations(3);

    expect(integrationQuery).not.toHaveBeenCalled();
    expect(integrations.label).toBe('Integrations');
    expect(await read(integrations)).toEqual([
      ['default', ['/integrations', 1], undefined, false],
      ['Order process', ['/integrations', 3], undefined, true],
      ['Billing', ['/integrations', 4], undefined, false],
    ]);
    // The menu says itself that it could not be read.
    expect(integrationQuery.mock.calls[0][1].get(HANDLES_OWN_ERRORS)).toBe(true);
  });

  it("lists an Integration's Flows, each opening in its own editor, the open one where it is open", async () => {
    const open = { mode: 'edit', editor: 'route', id: 8, returnTo: '/integrations/3' };
    const flows = menus.flows(3, 'Order process', { id: 8, query: open });

    expect(flows.label).toBe('Flows of Order process');
    expect(await read(flows)).toEqual([
      ['Orders', ['/flow/editor', 7], { mode: 'edit', editor: 'flow', id: 7 }, false],
      ['Routes', ['/flow/editor', 8], open, true],
    ]);
    expect(flowsOf).toHaveBeenCalledWith(3, { size: 1000 }, expect.anything());
    expect(flowsOf.mock.calls[0][2].get(HANDLES_OWN_ERRORS)).toBe(true);
  });

  it("lists a Flow's saved Steps from its Source on, named as the Step editor names them, each opening there", async () => {
    const query = { mode: 'edit', editor: 'flow', id: 7, view: 'test' };
    const steps = menus.steps(7, 'Orders', query, () => '12');

    expect(flowFind).not.toHaveBeenCalled();
    expect(steps.label).toBe('Steps of Orders');
    expect(await read(steps)).toEqual([
      ['File', ['/flow/editor', 7], { ...query, step: '10' }, false],
      ['Check', ['/flow/editor', 7], { ...query, step: '12' }, true],
      ['File', ['/flow/editor', 7], { ...query, step: '13' }, false],
    ]);
    expect(flowFind.mock.calls[0][1].get(HANDLES_OWN_ERRORS)).toBe(true);
    expect(handlerOf).not.toHaveBeenCalled();
  });

  it("names a Handler Flow's Source after its Operation", async () => {
    flowFind.mockReturnValue(of(new HttpResponse({ body: { ...orders, editorType: 'api' } })));

    const [source] = await read(menus.steps(7, 'Orders', {}));

    expect(source).toEqual(['GET /orders', ['/flow/editor', 7], { step: '10' }, false]);
    expect(handlerOf).toHaveBeenCalledWith(7);
  });

  it('leaves out a Step that is not saved yet, as it has no address', async () => {
    flowFind.mockReturnValue(of(new HttpResponse({ body: { ...orders, steps: [] } })));

    // The Flow without Steps gets a Source on the canvas, which has no id.
    expect(await read(menus.steps(7, 'Orders', {}))).toEqual([]);
  });

  it('reads with each Step its own name, what it shows without one, and why the Flow editor would not let it go', async () => {
    const read = TestBed.runInInjectionContext(() => savedStepsReader());

    expect(await firstValueFrom(read(orders))).toEqual([
      {
        id: '10',
        name: 'File',
        ownName: undefined,
        label: 'File',
        renameBlocked: undefined,
        deleteBlocked: "The Source can't be deleted: every Flow starts with one.",
      },
      { id: '12', name: 'Check', ownName: 'Check', label: 'Log Data', renameBlocked: undefined, deleteBlocked: undefined },
      { id: '13', name: 'File', ownName: undefined, label: 'File', renameBlocked: undefined, deleteBlocked: undefined },
    ]);
    const readOnly = await firstValueFrom(read({ ...orders, steps: [...orders.steps!, step(30, 'ROUTE', [])] }));
    expect(readOnly.map(each => [each.renameBlocked, each.deleteBlocked])).toEqual(
      Array(3).fill([
        "This Flow uses Step types the designer can't edit: ROUTE.",
        "This Flow uses Step types the designer can't edit: ROUTE.",
      ]),
    );
  });

  describe('on the parts of a path', () => {
    const integration = { id: 3, name: 'Order process' };

    it('puts the Integrations on the first part and the Flows on the Integration, the Flow marked', async () => {
      const [all, flows] = integrationPath(integration, undefined, menus, { id: 7, query: {} });

      expect([all.children?.label, flows.children?.label]).toEqual(['Integrations', 'Flows of Order process']);
      expect((await read(all.children)).map(item => (item as unknown[])[3])).toEqual([false, true, false]);
      expect((await read(flows.children)).map(item => (item as unknown[])[3])).toEqual([true, false]);
    });

    it("puts the Steps on a Flow drawn on the canvas, which open in the Flow's own editor", async () => {
      const [, , flow] = flowPath(integration, orders, menus);

      expect(flow.children?.label).toBe('Steps of Orders');
      expect((await read(flow.children))[0]).toEqual([
        'File',
        ['/flow/editor', 7],
        { mode: 'edit', editor: 'flow', id: 7, step: '10' },
        false,
      ]);
    });

    it('has no Steps for a Camel route Flow', () => {
      const [, , flow] = flowPath(integration, { id: 8, name: 'Routes', editorType: 'route' }, menus);

      expect(flow.label).toBe('Routes');
      expect(flow.children).toBeUndefined();
    });

    it('has no menus without them', () => {
      expect(flowPath(integration, orders).map(part => part.children)).toEqual([undefined, undefined, undefined]);
    });
  });
});
