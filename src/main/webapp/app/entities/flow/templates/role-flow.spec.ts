import { FlowRole } from 'app/shared/model/flow.model';

import { isDraft, newFlowGraph, openEnds, problems } from '../designer/flow-graph';
import { CanvasEditorType, NewFlow, ReceivingChannel, newFlowName, roleFlow } from './role-flow';

/** The Steps in Link order, as `stepType component uri options connectionId`. */
function chain(flow: NewFlow): string[] {
  const byKey = new Map(flow.steps.map(({ key, step }) => [key, step]));
  const first = flow.steps.find(({ key }) => !flow.links.some(link => link.to === key))!.key;
  const keys = [first];
  for (let next = flow.links.find(link => link.from === first); next; next = flow.links.find(link => link.from === next!.to)) {
    keys.push(next.to);
  }
  expect(keys).toHaveLength(flow.steps.length);
  return keys.map(key => {
    const step = byKey.get(key)!;
    return [step.stepType, step.componentType, step.uri, step.options, step.connectionId].join(' ').trim();
  });
}

function graphOf(flow: NewFlow): ReturnType<typeof newFlowGraph> {
  return newFlowGraph(
    flow.steps.map(({ key, step }) => ({
      key,
      kind: step.stepType as 'SOURCE',
      componentType: step.componentType,
      uri: step.uri,
      options: step.options,
      connectionId: step.connectionId,
    })),
    flow.links.map(link => ({ ...link })),
  );
}

const STARTER = 'SOURCE once hello body=Hello world';
const MAPPER = 'ACTION mapper';
const SINK = 'SINK log hello showBody=true';

const RECEIVING: [ReceivingChannel, string][] = [
  [{ kind: 'Sync' }, 'SOURCE flowlink  transport=sync'],
  [{ kind: 'Async' }, 'SOURCE flowlink-async  transport=async'],
  [{ kind: 'Queue', connectionId: 7 }, 'SOURCE queue   7'],
  [{ kind: 'Topic', connectionId: 7, topic: 'orders' }, 'SOURCE activemq topic:orders  7'],
];

describe('Role Flow', () => {
  describe.each<CanvasEditorType>(['visual', 'mapper'])('%s', editorType => {
    const middle = editorType === 'mapper' ? [MAPPER] : [];

    it('starts a Source Flow with the starter Source and an open end, whatever it would receive', () => {
      const flow = roleFlow({ name: 'Take orders', role: 'source', editorType, receiving: { kind: 'Queue', connectionId: 7 } });

      expect(flow.type).toBe('source');
      expect(flow.editorType).toBe(editorType);
      expect(chain(flow)).toEqual([STARTER, ...middle]);
      expect(openEnds(graphOf(flow))).toHaveLength(1);
      expect(isDraft(graphOf(flow))).toBe(true);
    });

    it.each(RECEIVING)('starts an Action Flow receiving %o and ending in the starter Sink, so it runs as created', (receiving, source) => {
      const flow = roleFlow({ name: 'Check orders', role: 'action', editorType, receiving });

      expect(flow.type).toBe('action');
      expect(chain(flow)).toEqual([source, ...middle, SINK]);
      expect(openEnds(graphOf(flow))).toEqual([]);
      // A Mapper Step still asks for its mapping, as any new Mapper Flow does.
      expect(problems(graphOf(flow)).map(problem => problem.message)).toEqual(
        editorType === 'mapper' ? ['Choose a mapping for this Mapper step.'] : [],
      );
    });

    it.each(RECEIVING)('starts a Sink Flow receiving %o and ending in the starter Sink', (receiving, source) => {
      const flow = roleFlow({ name: 'Deliver orders', role: 'sink', editorType, receiving });

      expect(flow.type).toBe('sink');
      expect(chain(flow)).toEqual([source, ...middle, SINK]);
      expect(openEnds(graphOf(flow))).toEqual([]);
    });
  });

  it('receives Sync and is a Visual Flow when nothing else is chosen', () => {
    const flow = roleFlow({ name: 'Deliver orders', role: 'sink' });

    expect(flow.editorType).toBe('visual');
    expect(chain(flow)).toEqual(['SOURCE flowlink  transport=sync', SINK]);
    expect(isDraft(graphOf(flow))).toBe(false);
  });

  it('sends new Steps for the server to create, laid out left to right and joined by sync Links', () => {
    const flow = roleFlow({ name: 'Deliver orders', role: 'sink', editorType: 'mapper' });

    expect(flow.steps.map(({ step }) => [step.id, step.flowId])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
      [undefined, undefined],
    ]);
    expect(flow.steps.map(({ step }) => step.coordinateX)).toEqual([0, 200, 400]);
    expect(flow.links.every(link => link.transport === 'sync')).toBe(true);
    expect(new Set(flow.steps.map(({ key }) => key)).size).toBe(3);
  });

  it('carries its name and, when placed, its position', () => {
    expect(roleFlow({ name: 'Take orders', role: 'source', position: { x: 400, y: 160 } })).toEqual(
      expect.objectContaining({ name: 'Take orders', x: 400, y: 160 }),
    );
    expect(roleFlow({ name: 'Take orders', role: 'source' })).not.toHaveProperty('x');
  });
});

describe('newFlowName', () => {
  it.each<[FlowRole, string]>([
    ['source', 'Order Source 1'],
    ['action', 'Order Action 1'],
    ['sink', 'Order Sink 1'],
  ])('names a new %s Flow after its Integration and role', (role, name) => {
    expect(newFlowName(role, ['Receive orders', undefined, null], ' Order ')).toBe(name);
  });

  it.each<[string | null | undefined]>([[undefined], [null], [''], ['  ']])(
    'leaves the Integration out without one, as for the default Integration (%p)',
    integrationName => {
      expect(newFlowName('source', [], integrationName)).toBe('Source 1');
      expect(newFlowName('action', ['Source 1'], integrationName)).toBe('Action 1');
    },
  );

  it('takes the first number no Flow has yet, in any case, per role', () => {
    expect(newFlowName('source', ['Order Source 1'], 'Order')).toBe('Order Source 2');
    expect(newFlowName('source', ['order source 1', 'Order Source 2 ', 'ORDER SOURCE 4'], 'Order')).toBe('Order Source 3');
    expect(newFlowName('sink', ['Order Source 1', 'Order Action 1'], 'Order')).toBe('Order Sink 1');
    expect(newFlowName('action', ['source 1', 'action 1', ' Action 2'])).toBe('Action 3');
  });
});
