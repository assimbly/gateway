import { IFlowStats } from 'app/entities/flow/flow.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';

import {
  FlowStatsRead,
  NodeView,
  channelView,
  flowStatsPanel,
  nodeViews,
  saveRefusal,
  statsRows,
  systemLineViews,
  testModeQuery,
  warningsOf,
} from './integration-canvas-view';
import {
  IntegrationGraph,
  layoutIntegrationGraph,
  layoutSystems,
  loadIntegrationGraph,
  routeChannels,
  routeSystemLines,
} from './integration-graph';

const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType, ...extra }) as IStep;
const flow = (id: number, name: string, steps: IStep[], extra: Partial<IFlow> = {}): IFlow => ({
  id,
  name,
  integrationId: 1,
  steps,
  ...extra,
});
const routeFlow = (id: number, name: string, routeId: number): IFlow =>
  flow(id, name, [step(id * 10, 'ROUTE', '', { routeId })], { editorType: 'route' });
const camelRoute = (from: string, ...to: string[]): string =>
  `<route><from uri="${from}"/>${to.map(uri => `<to uri="${uri}"/>`).join('')}</route>`;

/**
 * Order store receives Async messages; Order route receives Sync messages and sends Sync ones to Order store; Topic route
 * listens to Topic orders; Timer route receives nothing; Order intake sends Async messages to Order route and Sync ones
 * to Order mail, which receives Async ones.
 */
const flows: IFlow[] = [
  flow(1, 'Order store', [step(10, 'SOURCE', 'flowlink', { options: 'transport=async' })]),
  routeFlow(2, 'Order route', 100),
  routeFlow(3, 'Topic route', 101),
  routeFlow(4, 'Timer route', 102),
  flow(5, 'Order intake', [
    step(50, 'SOURCE', 'timer', { uri: 'tick' }),
    step(51, 'ACTION', 'flowlink', { options: 'transport=async&targetFlowId=2' }),
    step(52, 'SINK', 'flowlink', { options: 'transport=sync&targetFlowId=6' }),
  ]),
  flow(6, 'Order mail', [step(60, 'SOURCE', 'flowlink', { options: 'transport=async' })]),
];
const routes = new Map([
  [100, camelRoute('sync:2', 'sync:1')],
  [101, camelRoute('activemq:topic:orders')],
  [102, camelRoute('timer:tick')],
]);
const graph: IntegrationGraph = loadIntegrationGraph(1, flows, {}, [], routes);

describe('Integration canvas view', () => {
  it('gives a problem that a Camel route has to fix the Endpoint to use, and others none', () => {
    expect(warningsOf(graph)).toEqual([
      {
        kind: 'problem',
        text: 'Order route sends Sync messages, but Order store receives Async messages.',
        endpoint: '<to uri="async:1?size=10000"/>',
      },
      {
        kind: 'problem',
        text: 'Order intake sends Async messages, but Order route receives Sync messages.',
        endpoint: '<from uri="async:2?size=10000"/>',
      },
      { kind: 'problem', text: 'Order intake sends Sync messages, but Order mail receives Async messages.' },
      {
        kind: 'not-connected',
        text: 'Not connected: Order store. Draw a Channel to the other Flows, or move it to the Default Integration.',
      },
      {
        kind: 'route-flow',
        text: 'Camel route Flows are standalone: Order route, Topic route, Timer route. Move them to the Default Integration.',
      },
    ]);
  });

  describe('an Integration that is not one whole', () => {
    const notWhole = loadIntegrationGraph(
      1,
      [
        flow(1, 'Order intake', [step(10, 'SOURCE', 'timer'), step(11, 'SINK', 'flowlink', { options: 'targetFlowId=2' })]),
        flow(2, 'Order store', [step(20, 'SOURCE', 'flowlink')]),
        flow(3, 'Order report', [step(30, 'SOURCE', 'timer')]),
        flow(4, 'Order audit', [step(40, 'SOURCE', 'timer')]),
        routeFlow(5, 'Order route', 100),
      ],
      {},
    );

    it('names the Flows that are not joined and the Camel route Flow after the other warnings, in the plural or singular', () => {
      expect(warningsOf(notWhole)).toEqual([
        {
          kind: 'not-connected',
          text: 'Not connected: Order report, Order audit. Draw a Channel to the other Flows, or move them to the Default Integration.',
        },
        { kind: 'route-flow', text: 'Camel route Flows are standalone: Order route. Move it to the Default Integration.' },
      ]);
    });

    it('marks those cards, saying why', () => {
      const nodes = nodeViews(notWhole, layoutIntegrationGraph(notWhole), new Set(), new Map());

      expect(nodes.map(node => [node.name, node.notConnected])).toEqual([
        ['Order intake', undefined],
        ['Order store', undefined],
        ['Order report', 'This Flow is not joined to the other Flows of this Integration.'],
        ['Order audit', 'This Flow is not joined to the other Flows of this Integration.'],
        ['Order route', 'A Camel route Flow is a Standalone Flow. Move it to the Default Integration.'],
      ]);
    });

    it('warns and marks nothing of it in the Default Integration', () => {
      expect(warningsOf(notWhole, true)).toEqual([]);
      expect(nodeViews(notWhole, layoutIntegrationGraph(notWhole), new Set(), new Map(), true).map(node => node.notConnected)).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    });

    describe('refusing the Save', () => {
      const joined = [
        flow(1, 'Order intake', [step(10, 'SOURCE', 'timer'), step(11, 'SINK', 'flowlink', { options: 'targetFlowId=2' })]),
        flow(2, 'Order store', [step(20, 'SOURCE', 'flowlink')]),
      ];
      const timerFlow = (id: number, name: string): IFlow => flow(id, name, [step(id * 10, 'SOURCE', 'timer')]);
      const refusalOf = (flows: IFlow[]): string | undefined => saveRefusal(loadIntegrationGraph(1, flows, {}));

      it('names the Flows not joined and the Camel route Flow, saying "Not saved" once', () => {
        expect(saveRefusal(notWhole)).toBe(
          'Not saved: Order report and Order audit are not connected to the other Flows of this Integration. Draw a Channel to them, or move them to the Default Integration. Order route is a Camel route Flow, which is a Standalone Flow. Move it to the Default Integration.',
        );
      });

      it('names one or three Flows not joined, in the singular or plural', () => {
        expect(refusalOf([...joined, timerFlow(3, 'Order report')])).toBe(
          'Not saved: Order report is not connected to the other Flows of this Integration. Draw a Channel to it, or move it to the Default Integration.',
        );
        expect(refusalOf([...joined, timerFlow(3, 'Order report'), timerFlow(4, 'Order audit'), timerFlow(5, 'Order mail')])).toBe(
          'Not saved: Order report, Order audit and Order mail are not connected to the other Flows of this Integration. Draw a Channel to them, or move them to the Default Integration.',
        );
      });

      it('names Camel route Flows in the plural', () => {
        expect(refusalOf([...joined, routeFlow(5, 'Order route', 100), routeFlow(6, 'Topic route', 101)])).toBe(
          'Not saved: Order route and Topic route are Camel route Flows, which are Standalone Flows. Move them to the Default Integration.',
        );
      });

      it('refuses nothing once the Integration is one whole, nor in the Default Integration', () => {
        expect(refusalOf(joined)).toBeUndefined();
        expect(saveRefusal(notWhole, true)).toBeUndefined();
      });
    });
  });

  describe('an Action or Sink Flow that nothing sends to', () => {
    const store = flow(3, 'Order store', [step(30, 'SOURCE', 'flowlink')], { type: 'sink' });
    const action = (id: number, name: string): IFlow =>
      flow(id, name, [step(id * 10, 'SOURCE', 'flowlink'), step(id * 10 + 1, 'SINK', 'flowlink', { options: 'targetFlowId=3' })], {
        type: 'action',
      });
    const one = loadIntegrationGraph(1, [action(1, 'Order check'), store], {});
    const two = loadIntegrationGraph(1, [action(1, 'Order check'), action(2, 'Order audit'), store], {});

    it('warns that nothing sends to it, in the singular or plural', () => {
      expect(warningsOf(one)).toEqual([
        { kind: 'no-sender', text: 'Nothing sends to: Order check. Add a Source Flow before it, or draw a Channel to it.' },
      ]);
      expect(warningsOf(two)).toEqual([
        {
          kind: 'no-sender',
          text: 'Nothing sends to: Order check, Order audit. Add a Source Flow before them, or draw a Channel to them.',
        },
      ]);
    });

    it('refuses the Save, in the singular or plural', () => {
      expect(saveRefusal(one)).toBe(
        'Not saved: Nothing sends to Order check: an Action or Sink Flow needs a Flow before it. Add a Source Flow before it, or draw a Channel to it.',
      );
      expect(saveRefusal(two)).toBe(
        'Not saved: Nothing sends to Order check and Order audit: an Action or Sink Flow needs a Flow before it. Add a Source Flow before them, or draw a Channel to them.',
      );
    });

    it('warns and refuses nothing in the Default Integration', () => {
      expect(warningsOf(two, true)).toEqual([]);
      expect(saveRefusal(two, true)).toBeUndefined();
    });
  });

  it('tells a Channel from or to a Camel route Flow, with the Endpoint it needs', () => {
    const positions = layoutIntegrationGraph(graph);
    const lines = routeChannels(graph, positions);

    expect(
      graph.channels.map((channel, i) => {
        const { fromName, toName, fromRoute, toRoute, endpoint } = channelView(channel, graph, lines[i]);
        return [fromName, toName, fromRoute, toRoute, endpoint];
      }),
    ).toEqual([
      ['Order route', 'Order store', true, false, '<to uri="async:1?size=10000"/>'],
      ['Order intake', 'Order route', false, true, '<from uri="async:2?size=10000"/>'],
      ['Order intake', 'Order mail', false, false, undefined],
    ]);
  });

  it('names a line that enriches after the System and the Flow it enriches, from the Flow, with an arrowhead at both ends', () => {
    const withSystems = loadIntegrationGraph(
      1,
      flows,
      {},
      [
        {
          systemId: 9,
          name: 'Rates',
          x: 20,
          y: 136,
          lines: [
            { flowId: 1, direction: 'ENRICH' },
            { flowId: 5, direction: 'TO_FLOW' },
          ],
        },
      ],
      routes,
    );
    const positions = layoutIntegrationGraph(withSystems);
    const views = systemLineViews(withSystems, routeSystemLines(withSystems, positions, layoutSystems(withSystems, positions)));

    expect(views.map(({ key, from, to, label, enrich }) => [key, from, to, label, enrich])).toEqual([
      ['9-1-ENRICH', 'flow-lines-1', 'system-lines-9', 'Rates enriches Order store', true],
      ['9-5-TO_FLOW', 'system-lines-9', 'flow-lines-5', 'Rates sends to Order intake', false],
    ]);
  });

  it("gives a Flow's notes trimmed, none when they are empty or blank, and cuts long ones for the tooltip", () => {
    const long = `${'a'.repeat(499)} ${'b'.repeat(20)}`;
    const noted = loadIntegrationGraph(
      1,
      [
        flow(1, 'Order store', [], { notes: '  Keeps every order.\nFor a year.\n' }),
        flow(2, 'Order mail', [], { notes: '' }),
        flow(3, 'Order audit', [], { notes: ' \n ' }),
        flow(4, 'Order intake', []),
        flow(5, 'Order check', [], { notes: long }),
      ],
      {},
      [],
      new Map(),
    );
    const nodes = nodeViews(noted, layoutIntegrationGraph(noted), new Set(), new Map());

    expect(nodes.map(({ name, notes, notesTooltip }) => [name, notes, notesTooltip])).toEqual([
      ['Order store', 'Keeps every order.\nFor a year.', 'Keeps every order.\nFor a year.'],
      ['Order mail', undefined, undefined],
      ['Order audit', undefined, undefined],
      ['Order intake', undefined, undefined],
      ['Order check', long, `${'a'.repeat(499)}…`],
    ]);
  });

  it('shows what a Camel route Flow receives by, or that it receives nothing, and lets a Channel be drawn from its way out', () => {
    const nodes = nodeViews(graph, layoutIntegrationGraph(graph), new Set(), new Map());

    expect(nodes.map(node => [node.name, node.route, node.receives?.label])).toEqual([
      ['Order store', undefined, 'Async'],
      ['Order route', { receives: { label: 'Sync', uri: 'sync:2' } }, undefined],
      ['Topic route', { receives: { label: 'Topic: orders', uri: 'activemq:topic:orders' } }, undefined],
      ['Timer route', {}, undefined],
      ['Order intake', undefined, undefined],
      ['Order mail', undefined, 'Async'],
    ]);
    expect(nodes.find(node => node.name === 'Order route')!.connectors).toEqual([
      {
        id: 'way-20',
        flowId: 2,
        wayOutId: 20,
        drawable: true,
        answersRequest: undefined,
        name: undefined,
        title: 'The Channels of this Camel route leave here. Change where it sends to in its editor.',
        top: 50,
      },
    ]);
  });

  describe('the Stats view', () => {
    const editorQuery = (id: number, editor: string): Record<string, unknown> => ({
      mode: 'edit',
      editor,
      id,
      returnTo: '/integrations/1',
    });

    it.each(['flow', 'route', 'script'])('opens the %s editor in Test mode, leading back to the Tester or the Stats', editor => {
      expect(testModeQuery(editorQuery(3, editor))).toEqual({
        mode: 'edit',
        editor,
        id: 3,
        view: 'test',
        returnTo: '/integrations/1?view=test',
      });
      expect(testModeQuery(editorQuery(3, editor), 'stats')['returnTo']).toBe('/integrations/1?view=test&tab=stats');
    });

    const node = (id: number, name: string, foreign = false): NodeView =>
      ({ id, name, foreign, editorQuery: editorQuery(id, 'flow') }) as unknown as NodeView;
    const started = (extra: Partial<IFlowStats> = {}): IFlowStats =>
      ({ id: 'x', status: 'started', transactionsCompleted: 12, transactionsFailed: 1, transactionsPending: 0, ...extra }) as IFlowStats;

    it('lists the Flows of this Integration by name, without those of other Integrations', () => {
      const rows = statsRows([node(1, 'Order store'), node(2, 'Lookup', true), node(3, 'Order intake'), node(4, 'Audit')], new Map());

      expect(rows.map(row => [row.id, row.name, row.counts, row.note])).toEqual([
        [4, 'Audit', undefined, undefined],
        [3, 'Order intake', undefined, undefined],
        [1, 'Order store', undefined, undefined],
      ]);
    });

    it('shows the messages of a started Flow and its times only when there are any', () => {
      const completedAt = new Date(2026, 11, 15, 9, 30, 5).getTime();
      const failedAt = new Date(2026, 11, 14, 23, 0, 0).getTime();
      const stats = new Map<number, FlowStatsRead>([
        [1, started({ lastCompleted: completedAt, lastFailed: failedAt })],
        [2, started({ lastCompleted: 0, lastFailed: undefined })],
      ]);

      expect(statsRows([node(1, 'A'), node(2, 'B')], stats).map(row => row.counts)).toEqual([
        { completed: '12', failed: '1', pending: '0', lastCompleted: '2026-12-15 09:30:05', lastFailed: '2026-12-14 23:00:00' },
        { completed: '12', failed: '1', pending: '0', lastCompleted: undefined, lastFailed: undefined },
      ]);
    });

    it('says a Flow that is not started is not running, and when its stats could not be read', () => {
      const stats = new Map<number, FlowStatsRead>([
        [1, started({ status: 'Stopped' })],
        [2, null],
        [3, 'unread'],
        [4, started({ status: 'Started' })],
      ]);

      expect(statsRows([node(1, 'A'), node(2, 'B'), node(3, 'C'), node(4, 'D')], stats).map(row => [row.note, !!row.counts])).toEqual([
        ['Not running', false],
        ['Not running', false],
        ['Stats could not be read', false],
        [undefined, true],
      ]);
    });

    it("gives a selected Flow's stats as the stats popover does, and says why there are none", () => {
      const panel = (read: FlowStatsRead | undefined): unknown[] => {
        const { loading, empty, emptyMessage, sections } = flowStatsPanel(read);
        return [loading, empty, emptyMessage, sections.map(section => section.title)];
      };

      expect(panel(undefined)).toEqual([true, false, '', []]);
      expect(panel(started({ status: 'Started' }))).toEqual([false, false, '', ['Runtime', 'Messages', 'Processing time']]);
      expect(panel(started({ status: 'stopped' }))).toEqual([false, true, "There are no stats while the Flow isn't running.", []]);
      expect(panel(null)).toEqual([false, true, "There are no stats while the Flow isn't running.", []]);
      expect(panel('unread')).toEqual([false, true, 'The stats could not be read.', []]);
    });
  });
});
