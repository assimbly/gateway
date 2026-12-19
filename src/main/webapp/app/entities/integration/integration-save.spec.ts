import { IApiHandler } from 'app/entities/api/api.model';
import { PathRules } from 'app/entities/flow/designer/flow-graph';
import { pathRule } from 'app/shared/camel/endpoint';
import { IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement } from 'app/shared/model/integration.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import { ChannelEditResult, deleteChannel, drawChannel } from './integration-edit';
import { loadIntegrationGraph } from './integration-graph';
import { ChangedFlow, changedFlowsToSave, rolesToSave, systemsChanged, systemsToSave } from './integration-save';

const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType, ...extra }) as IStep;
const inbound = (name: string): ILink => ({ name, bound: 'in', transport: 'sync' });
const outbound = (name: string, extra: Partial<ILink> = {}): ILink => ({ name, bound: 'out', transport: 'sync', ...extra });

/** Steps one after the other, joined by Links as the server returns them. */
const chain = (flowId: number, steps: IStep[]): IStep[] =>
  steps.map((s, i) => ({
    ...s,
    links: [...(i > 0 ? [inbound(`${flowId}-${s.id}`)] : []), ...(i < steps.length - 1 ? [outbound(`${flowId}-${steps[i + 1].id}`)] : [])],
  }));
const flow = (id: number, name: string, steps: IStep[]): IFlow => ({ id, name, integrationId: 1, steps });

const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
const fileSink = (id: number, uri = 'out'): IStep => step(id, 'SINK', 'file', { uri });
const callFlowSink = (id: number, targetFlowId: number): IStep =>
  step(id, 'SINK', 'flowlink', { options: `transport=sync&targetFlowId=${targetFlowId}&exchangePattern=InOnly` });

const store = flow(2, 'Order store', chain(2, [step(20, 'SOURCE', 'flowlink', { options: 'transport=sync' }), fileSink(21)]));
const intake = flow(1, 'Order intake', chain(1, [timer(10), fileSink(11)]));
const check = flow(3, 'Order check', chain(3, [timer(30)]));
const forward = flow(5, 'Order forward', chain(5, [timer(50), callFlowSink(51, 2)]));

function done(result: ChannelEditResult): IFlow[] {
  if (result.outcome !== 'done') {
    throw new Error(`Not done: ${JSON.stringify(result)}`);
  }
  return result.flows;
}

const handlers: Record<number, IApiHandler> = {};
const toSave = (saved: IFlow[], edited: IFlow[], pathRules: PathRules = () => undefined): ChangedFlow[] =>
  changedFlowsToSave(saved, edited, handlers, pathRules);
const keyOf = (changed: ChangedFlow, id: number): string => changed.steps.find(s => s.step.id === id)!.key;
const newSteps = (changed: ChangedFlow) => changed.steps.filter(s => s.step.id === undefined);

/** No id in the payload is a temporary one, which the server would take for a Step of another Flow or none. */
function expectNoTemporaryIds(payload: ChangedFlow[]): void {
  expect(JSON.stringify(payload)).not.toMatch(/":-\d/);
}

describe('What Save sends', () => {
  it('leaves out the Flows that did not change', () => {
    const saved = [intake, store, check];

    expect(toSave(saved, saved)).toEqual([]);
    expect(toSave(saved, done(drawChannel(saved, handlers, { from: 3, wayOutId: 30, to: 2 }))).map(c => c.id)).toEqual([3]);
  });

  it('saves a Flow with an empty required path as a Draft, so its auto-start goes off', () => {
    const fileRule = pathRule('file:directoryName', [
      { name: 'directoryName', kind: 'path', displayName: 'Directory Name', required: true },
    ]);
    const rules: PathRules = component => (component === 'file' ? fileRule : undefined);
    const edited = [flow(1, 'Order intake', chain(1, [timer(10), fileSink(11, '')]))];

    expect(toSave([intake], edited, rules).map(({ draft }) => draft)).toEqual([true]);
    expect(toSave([intake], [{ ...intake }], rules).map(({ draft }) => draft)).toEqual([false]);
  });

  it('after a draw from an Open end: the new Sink without an id and the Link to it by key', () => {
    const saved = [check, store];

    const [changed] = toSave(saved, done(drawChannel(saved, handlers, { from: 3, wayOutId: 30, to: 2 })));
    const [sink] = newSteps(changed);

    expect(changed).toMatchObject({ id: 3, draft: false, deletedStepIds: [] });
    expect(changed.steps.map(s => [s.step.id, s.step.stepType, s.step.componentType])).toEqual([
      [30, 'SOURCE', 'timer'],
      [undefined, 'SINK', 'flowlink'],
    ]);
    expect(sink.step).toMatchObject({ options: 'transport=sync&targetFlowId=2&exchangePattern=InOnly', flowId: 3 });
    expect(changed.links).toEqual([{ from: keyOf(changed, 30), to: sink.key, transport: 'sync' }]);
    expectNoTemporaryIds([changed]);
  });

  it('after a draw from a Sink: the new fan-out and Sink without ids, and its Branches by key', () => {
    const saved = [intake, store];

    const [changed] = toSave(saved, done(drawChannel(saved, handlers, { from: 1, wayOutId: 11, to: 2 })));
    const router = newSteps(changed).find(s => s.step.stepType === 'ROUTER')!;
    const sink = newSteps(changed).find(s => s.step.stepType === 'SINK')!;

    expect(router.step.componentType).toBe('link');
    expect(sink.step.componentType).toBe('flowlink');
    expect(changed.links.map(l => [l.from, l.to])).toEqual(
      expect.arrayContaining([
        [keyOf(changed, 10), router.key],
        [router.key, keyOf(changed, 11)],
        [router.key, sink.key],
      ]),
    );
    expect(changed.links).toHaveLength(3);
    expect(changed).toMatchObject({ draft: false, deletedStepIds: [] });
    expectNoTemporaryIds([changed]);
  });

  it('after a draw into a Flow whose Source changed: both Flows', () => {
    const plain = flow(6, 'Order lookup', chain(6, [step(60, 'SOURCE', 'flowlink'), fileSink(61)]));
    const saved = [check, plain];

    const changed = toSave(saved, done(drawChannel(saved, handlers, { from: 3, wayOutId: 30, to: 6 })));

    expect(changed.map(c => c.id)).toEqual([3, 6]);
    expect(changed[1].steps.find(s => s.step.id === 60)!.step).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
    expect(changed[1]).toMatchObject({ draft: false, deletedStepIds: [], links: [{ from: 'step-60', to: 'step-61', transport: 'sync' }] });
  });

  it('after a delete: the deleted hand-over, and the Draft it leaves', () => {
    const saved = [forward, store];

    const changed = toSave(saved, done(deleteChannel(saved, handlers, { from: 5, fromStepId: 51, to: 2 })));

    expect(changed).toEqual([
      {
        id: 5,
        draft: true,
        steps: [{ key: 'step-50', step: expect.objectContaining({ id: 50, stepType: 'SOURCE', componentType: 'timer' }) }],
        deletedStepIds: [51],
        links: [],
      },
    ]);
  });

  it('after a draw and a delete of that same Channel: no temporary id anywhere, and nothing deleted', () => {
    const saved = [intake, store];
    const drawn = done(drawChannel(saved, handlers, { from: 1, wayOutId: 11, to: 2 }));
    const channel = loadIntegrationGraph(1, drawn, handlers).channels.find(c => c.from === 1)!;

    const changed = toSave(saved, done(deleteChannel(drawn, handlers, channel)));

    expect(changed.map(c => c.id)).toEqual([1]);
    expect(changed[0].steps.map(s => s.step.id)).toEqual([10, 11]);
    expect(changed[0]).toMatchObject({ draft: false, deletedStepIds: [], links: [{ from: 'step-10', to: 'step-11', transport: 'sync' }] });
    expectNoTemporaryIds(changed);
  });

  it('never names the error handler Step, neither to save nor to delete', () => {
    const errors = (id: number): IStep => step(id, 'ERROR', 'log', { uri: 'errors' });
    const saved = [{ ...forward, steps: [...forward.steps!, errors(59)] }, { ...intake, steps: [...intake.steps!, errors(19)] }, store];

    const afterDelete = toSave(saved, done(deleteChannel(saved, handlers, { from: 5, fromStepId: 51, to: 2 })));
    const afterDraw = toSave(saved, done(drawChannel(saved, handlers, { from: 1, wayOutId: 11, to: 2 })));

    expect([...afterDelete, ...afterDraw].map(c => c.id)).toEqual([5, 1]);
    for (const changed of [...afterDelete, ...afterDraw]) {
      expect(changed.steps.map(s => s.step.stepType)).not.toContain('ERROR');
      expect(changed.deletedStepIds).not.toContain(59);
      expect(changed.deletedStepIds).not.toContain(19);
    }
    expect(afterDelete[0].deletedStepIds).toEqual([51]);
  });

  it("carries a Link's rule, language, expression and pattern over", () => {
    const routed = flow(7, 'Order router', [
      step(70, 'SOURCE', 'timer', { links: [outbound('7-71', { pattern: 'InOut' })] }),
      step(71, 'ROUTER', 'content', {
        links: [inbound('7-71'), outbound('7-72'), outbound('7-73', { rule: 'big', language: 'simple', expression: '${body.size} > 5' })],
      }),
      { ...fileSink(72), links: [inbound('7-72')] },
      { ...fileSink(73, 'big'), links: [inbound('7-73')] },
    ]);
    const saved = [routed, store];

    const [changed] = toSave(saved, done(drawChannel(saved, handlers, { from: 7, wayOutId: 72, to: 2 })));

    expect(changed.links).toEqual(
      expect.arrayContaining([
        { from: 'step-70', to: 'step-71', transport: 'sync', pattern: 'InOut' },
        { from: 'step-71', to: 'step-73', transport: 'sync', rule: 'big', language: 'simple', expression: '${body.size} > 5' },
      ]),
    );
    expect(changed.draft).toBe(false);
    expectNoTemporaryIds([changed]);
  });
});

describe('What Save sends for the Systems', () => {
  const sap: ISystemPlacement = {
    id: 10,
    systemId: 1,
    name: 'SAP',
    x: 1200,
    y: 0,
    lines: [{ id: 5, flowId: 3, direction: 'FROM_FLOW' }],
  };
  // Never placed by the user: the layout puts it, and Save stores where it is shown.
  const shop: ISystemPlacement = { id: 20, systemId: 2, name: 'Shop', lines: [] };
  const saved = [sap, shop];
  const shown = new Map([
    [1, { x: 1200, y: 0 }],
    [2, { x: -400, y: 0 }],
    [3, { x: 1200, y: 100 }],
  ]);

  it('sends no Systems when none was placed, moved or removed, also after a new name', () => {
    const renamed = [{ ...sap, name: 'SAP S/4', description: 'The ERP' }, shop];

    expect(systemsChanged(saved, saved)).toBe(false);
    expect(systemsToSave(saved, renamed, shown)).toBeUndefined();
  });

  it('sends every System on the canvas where it is shown, with its lines as they are, once one is placed', () => {
    const placed = [...saved, { systemId: 3, name: 'CRM', x: 1200, y: 100, lines: [] }];

    expect(systemsToSave(saved, placed, shown)).toEqual([
      { id: 10, systemId: 1, x: 1200, y: 0, lines: [{ flowId: 3, direction: 'FROM_FLOW' }] },
      { id: 20, systemId: 2, x: -400, y: 0, lines: [] },
      { id: undefined, systemId: 3, x: 1200, y: 100, lines: [] },
    ]);
  });

  it('sends the new place of a moved System', () => {
    const moved = [{ ...sap, x: 900, y: 400 }, shop];

    expect(systemsToSave(saved, moved, new Map([...shown, [1, { x: 900, y: 400 }]]))?.[0]).toEqual({
      id: 10,
      systemId: 1,
      x: 900,
      y: 400,
      lines: [{ flowId: 3, direction: 'FROM_FLOW' }],
    });
  });

  it('leaves out a removed System, so the server takes it off; an empty canvas sends an empty list', () => {
    expect(systemsToSave(saved, [shop], shown)).toEqual([{ id: 20, systemId: 2, x: -400, y: 0, lines: [] }]);
    expect(systemsToSave(saved, [], shown)).toEqual([]);
  });

  it('sees lines drawn, reversed and deleted, but not a line drawn again or in another order', () => {
    const drawn = [{ ...sap, lines: [...sap.lines, { flowId: 3, direction: 'TO_FLOW' as const }] }, shop];
    const reversed = [{ ...sap, lines: [{ flowId: 3, direction: 'TO_FLOW' as const }] }, shop];
    const deleted = [{ ...sap, lines: [] }, shop];

    expect([drawn, reversed, deleted].map(edited => systemsChanged(saved, edited))).toEqual([true, true, true]);
    expect(systemsChanged(saved, [{ ...sap, lines: [{ flowId: 3, direction: 'FROM_FLOW' }] }, shop])).toBe(false);
    expect(systemsChanged(drawn, [{ ...sap, lines: [...drawn[0].lines].reverse() }, shop])).toBe(false);
    expect(systemsToSave(saved, drawn, shown)?.[0].lines).toEqual([
      { flowId: 3, direction: 'FROM_FLOW' },
      { flowId: 3, direction: 'TO_FLOW' },
    ]);
    expect(systemsToSave(saved, deleted, shown)?.[0].lines).toEqual([]);
  });

  it('counts a System removed and placed again as changed: it has no placement id any more', () => {
    expect(systemsChanged(saved, [shop, { ...sap, id: undefined, lines: [] }])).toBe(true);
  });
});

describe('What Save sends for the roles', () => {
  const saved: IFlow[] = [{ ...intake, type: 'source' }, store, check];

  it('sends the roles chosen that differ from the one the Flow was read with, a first role included', () => {
    const chosen = new Map([
      [1, 'action' as const],
      [2, 'sink' as const],
    ]);

    expect(rolesToSave(saved, chosen)).toEqual([
      { id: 1, type: 'action' },
      { id: 2, type: 'sink' },
    ]);
  });

  it('leaves out a role chosen that the Flow already has, and sends nothing when no role was chosen', () => {
    expect(rolesToSave(saved, new Map([[1, 'source' as const]]))).toEqual([]);
    expect(rolesToSave(saved, new Map())).toEqual([]);
  });
});
