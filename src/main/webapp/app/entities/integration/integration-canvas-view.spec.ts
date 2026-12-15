import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';

import { channelView, nodeViews, systemLineViews, warningsOf } from './integration-canvas-view';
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
    ]);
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
});
