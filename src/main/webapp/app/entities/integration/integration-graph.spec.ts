import { IApiHandler } from 'app/entities/api/api.model';
import { IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement } from 'app/shared/model/integration.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import {
  Channel,
  FLOW_CARD_SIZE,
  LAYOUT_COLUMN_WIDTH,
  LAYOUT_ROW_HEIGHT,
  SYSTEM_NODE_SIZE,
  SYSTEM_ROW_HEIGHT,
  SystemLineRoute,
  UNCONNECTED_COLUMN_WIDTH,
  WayOut,
  layoutIntegrationGraph,
  layoutSystems,
  loadIntegrationGraph,
  looseFlows,
  misplacedRouteFlows,
  newFlowPosition,
  roleOf,
  routeChannels,
  routeSystemLines,
  shiftedDownstream,
  startOrder,
  systemLineHalf,
  systemSpotBeside,
  unfedFlows,
} from './integration-graph';

const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType, ...extra }) as IStep;
const options = (...entries: (string | undefined)[]): string => entries.filter(Boolean).join('&');

const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
const callFlow = (id: number, kind: 'ACTION' | 'SINK', targetFlowId: number, transport?: string, component = 'flowlink'): IStep =>
  step(id, kind, component, { options: options(transport && `transport=${transport}`, `targetFlowId=${targetFlowId}`) });
const callFlowSource = (id: number, transport?: string, component = 'flowlink'): IStep =>
  step(id, 'SOURCE', component, { options: options(transport && `transport=${transport}`) });
const queue = (id: number, kind: 'ACTION' | 'SINK', targetQueueId: number, component = 'queue'): IStep =>
  step(id, kind, component, { options: `targetQueueId=${targetQueueId}` });
const queueSource = (id: number, component = 'queue'): IStep => step(id, 'SOURCE', component);
const topic = (id: number, stepType: 'SOURCE' | 'SINK', name: string): IStep => step(id, stepType, 'activemq', { uri: `topic:${name}` });

/** A Flow of Integration 1. Flows without Links are read as a chain of their Steps, so they have one end. */
const flow = (id: number, name: string, steps: IStep[], extra: Partial<IFlow> = {}): IFlow => ({
  id,
  name,
  integrationId: 1,
  steps,
  ...extra,
});
const inbound = (name: string): ILink => ({ name, bound: 'in', transport: 'sync' });
const outbound = (name: string, extra: Partial<ILink> = {}): ILink => ({ name, bound: 'out', transport: 'sync', ...extra });

const handler: IApiHandler = {
  apiId: 7,
  apiName: 'Orders',
  operationId: 8,
  method: 'POST',
  fullPath: '/orders',
  runtimePath: '/api/orders',
  declaredStatuses: ['200'],
};

const graphOf = (flows: IFlow[], handlers: Record<number, IApiHandler> = {}): ReturnType<typeof loadIntegrationGraph> =>
  loadIntegrationGraph(1, flows, handlers);
const channelsOf = (flows: IFlow[]): Channel[] => graphOf(flows).channels;
const waysOutOf = (flows: IFlow[]): Record<number, WayOut[]> =>
  Object.fromEntries(graphOf(flows).nodes.map(node => [node.flow.id!, node.waysOut]));

describe('Integration graph', () => {
  describe('Channels', () => {
    it('reads a Sync Channel from a Call Flow without a transport option, and with transport=sync', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order check', [timer(30), callFlow(31, 'SINK', 4, 'sync')]),
        flow(4, 'Order audit', [callFlowSource(40, 'sync')]),
      ];

      expect(channelsOf(flows)).toEqual([
        { from: 1, to: 2, kind: 'Sync', reply: false, fromStepId: 11, wayOutId: 11 },
        { from: 3, to: 4, kind: 'Sync', reply: false, fromStepId: 31, wayOutId: 31 },
      ]);
    });

    it('reads an Async Channel stored as a flowlink with transport=async and as a flowlink-async', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2, 'async')]),
        flow(2, 'Order store', [callFlowSource(20, 'async')]),
        flow(3, 'Order check', [timer(30), callFlow(31, 'SINK', 4, undefined, 'flowlink-async')]),
        flow(4, 'Order audit', [callFlowSource(40, undefined, 'flowlink-async')]),
      ];

      expect(channelsOf(flows)).toEqual([
        { from: 1, to: 2, kind: 'Async', reply: false, fromStepId: 11, wayOutId: 11 },
        { from: 3, to: 4, kind: 'Async', reply: false, fromStepId: 31, wayOutId: 31 },
      ]);
    });

    it('reads a flowlink-async with transport=sync as Sync', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2, 'sync', 'flowlink-async')]),
        flow(2, 'Order store', [callFlowSource(20, 'sync', 'flowlink-async')]),
      ];

      expect(channelsOf(flows)).toEqual([{ from: 1, to: 2, kind: 'Sync', reply: false, fromStepId: 11, wayOutId: 11 }]);
    });

    it('reads a Queue Channel from a queue or queue-async Step to the Flow it names', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), queue(11, 'SINK', 2)]),
        flow(2, 'Order store', [queueSource(20, 'queue-async'), queue(21, 'SINK', 3, 'queue-async')]),
        flow(3, 'Order audit', [queueSource(30)]),
      ];

      expect(channelsOf(flows)).toEqual([
        { from: 1, to: 2, kind: 'Queue', reply: false, fromStepId: 11, wayOutId: 11 },
        { from: 2, to: 3, kind: 'Queue', reply: false, fromStepId: 21, wayOutId: 21 },
      ]);
    });

    it('reads a Topic Channel from one Step to every other Flow listening on that topic', () => {
      const flows = [
        flow(1, 'Order intake', [topic(10, 'SOURCE', 'orders'), topic(11, 'SINK', 'orders')]),
        flow(2, 'Order store', [topic(20, 'SOURCE', 'orders')]),
        flow(3, 'Order audit', [topic(30, 'SOURCE', 'orders')]),
        flow(4, 'Invoice store', [topic(40, 'SOURCE', 'invoices')]),
      ];

      expect(channelsOf(flows)).toEqual([
        { from: 1, to: 2, kind: 'Topic', reply: false, fromStepId: 11, wayOutId: 11, topic: 'orders' },
        { from: 1, to: 3, kind: 'Topic', reply: false, fromStepId: 11, wayOutId: 11, topic: 'orders' },
      ]);
    });

    it('compares topics by their trimmed path and ignores options', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), step(11, 'SINK', 'activemq', { uri: ' topic:orders ', options: 'timeToLive=1000' })]),
        flow(2, 'Order store', [step(20, 'SOURCE', 'activemq', { uri: 'topic:orders', options: 'clientId=store' })]),
      ];

      expect(channelsOf(flows)).toEqual([{ from: 1, to: 2, kind: 'Topic', reply: false, fromStepId: 11, wayOutId: 11, topic: 'orders' }]);
    });

    it('marks a Call Flow or queue Action with a reply, and a Call Flow Sink without', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), queue(12, 'ACTION', 3), callFlow(13, 'SINK', 2)]),
        flow(2, 'Order lookup', [callFlowSource(20)]),
        flow(3, 'Order store', [queueSource(30)]),
      ];

      expect(channelsOf(flows).map(c => [c.fromStepId, c.reply])).toEqual([
        [11, true],
        [12, true],
        [13, false],
      ]);
    });

    it('reads a Flow that calls itself', () => {
      const flows = [flow(1, 'Retry', [callFlowSource(10), callFlow(11, 'SINK', 1)])];

      expect(channelsOf(flows)).toEqual([{ from: 1, to: 1, kind: 'Sync', reply: false, fromStepId: 11, wayOutId: 11 }]);
    });

    it('gives no Channel for a hand-over to a Flow that does not exist', () => {
      const flows = [flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 99), queue(12, 'SINK', 98)])];

      expect(channelsOf(flows)).toEqual([]);
    });

    it('orders the Channels by sending Flow, then by the order of its Steps', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10), callFlow(11, 'ACTION', 3), callFlow(12, 'SINK', 2)]),
        flow(2, 'Order audit', [callFlowSource(20)]),
        flow(3, 'Order lookup', [callFlowSource(30), callFlow(31, 'SINK', 2)]),
      ];

      expect(channelsOf(flows).map(c => c.fromStepId)).toEqual([11, 12, 31]);
    });
  });

  describe('Channels that will not deliver', () => {
    it('keeps the receiving Flow’s kind when the sender sends another way, and says so', () => {
      const flows = [flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2, 'async')]), flow(2, 'Order store', [callFlowSource(20)])];

      expect(channelsOf(flows)).toEqual([
        {
          from: 1,
          to: 2,
          kind: 'Sync',
          reply: false,
          fromStepId: 11,
          wayOutId: 11,
          problem: 'Order intake sends Async messages, but Order store receives Sync messages.',
        },
      ]);
    });

    it('keeps the sender’s kind when the receiving Flow’s Source does not receive from Flows, and says so', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), queue(11, 'SINK', 2), callFlow(12, 'SINK', 3)]),
        flow(2, 'Order store', [step(20, 'SOURCE', 'file', { uri: 'orders' })]),
        flow(3, 'Order route', [step(30, 'ROUTE', 'route')], { editorType: 'route' }),
      ];

      expect(channelsOf(flows)).toEqual([
        {
          from: 1,
          to: 2,
          kind: 'Queue',
          reply: false,
          fromStepId: 11,
          problem: 'Order intake sends Queue messages, but Order store receives from file, not from Flows.',
        },
        {
          from: 1,
          to: 3,
          kind: 'Sync',
          reply: false,
          fromStepId: 12,
          wayOutId: 12,
          problem: 'Order intake sends Sync messages, but Order route has no Source that receives from Flows.',
          endpoint: '<from uri="sync:3"/>',
        },
      ]);
    });
  });

  describe('Ways out', () => {
    it('names the Branch of each end a Channel leaves from, the Default branch included', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'ROUTER', 'if', { links: [inbound('1-11'), outbound('1-12', { rule: 'if', expression: 'x' }), outbound('1-13')] }),
          { ...callFlow(12, 'SINK', 2), links: [inbound('1-12')] },
          { ...queue(13, 'SINK', 3), links: [inbound('1-13')] },
        ]),
        flow(2, 'Rush orders', [callFlowSource(20)]),
        flow(3, 'Order store', [queueSource(30)]),
      ];

      expect(channelsOf(flows).map(c => [c.to, c.wayOut])).toEqual([
        [2, 'if'],
        [3, 'default'],
      ]);
    });

    it('reads a fan-out as one way out, by its link Router, without a name', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'ROUTER', 'link', { links: [inbound('1-11'), outbound('1-12'), outbound('1-13')] }),
          { ...callFlow(12, 'SINK', 2), links: [inbound('1-12')] },
          { ...callFlow(13, 'SINK', 3), links: [inbound('1-13')] },
        ]),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order audit', [callFlowSource(30)]),
      ];

      expect(channelsOf(flows).map(c => [c.to, c.wayOutId, c.wayOut])).toEqual([
        [2, 11, undefined],
        [3, 11, undefined],
      ]);
      expect(waysOutOf(flows)[1]).toEqual([{ id: 11 }]);
    });

    it('still numbers the Branches of a Recipient list Router, one way out each', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'ROUTER', 'recipient', { links: [inbound('1-11'), outbound('1-12'), outbound('1-13')] }),
          { ...callFlow(12, 'SINK', 2), links: [inbound('1-12')] },
          { ...callFlow(13, 'SINK', 3), links: [inbound('1-13')] },
        ]),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order audit', [callFlowSource(30)]),
      ];

      expect(channelsOf(flows).map(c => [c.to, c.wayOutId, c.wayOut])).toEqual([
        [2, 12, 'Branch 1'],
        [3, 13, 'Branch 2'],
      ]);
    });

    it('gives a Flow with one end that one way out, without a name, also when it sends nothing', () => {
      const flows = [
        flow(1, 'Order report', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'SINK', 'file', { uri: 'out', links: [inbound('1-11')] }),
        ]),
      ];

      expect(waysOutOf(flows)).toEqual({ 1: [{ id: 11 }] });
    });

    it('gives an Open end a way out: a Source alone, or an Action without a next Step', () => {
      const flows = [
        flow(1, 'New flow', [timer(10)]),
        flow(2, 'Half done', [
          step(20, 'SOURCE', 'timer', { links: [outbound('2-21')] }),
          step(21, 'ACTION', 'log', { links: [inbound('2-21')] }),
        ]),
      ];

      expect(waysOutOf(flows)).toEqual({ 1: [{ id: 10 }], 2: [{ id: 21 }] });
    });

    it('gives a Flow with several Branches one named way out per end', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'ROUTER', 'if', { links: [inbound('1-11'), outbound('1-12', { rule: 'if', expression: 'x' }), outbound('1-13')] }),
          step(12, 'SINK', 'file', { uri: 'rush', links: [inbound('1-12')] }),
          step(13, 'ACTION', 'log', { links: [inbound('1-13')] }),
        ]),
      ];

      expect(waysOutOf(flows)).toEqual({
        1: [
          { id: 12, name: 'if' },
          { id: 13, name: 'default' },
        ],
      });
    });

    it('gives a fan-out on one Branch of another Router one way out, named after that Branch', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          step(11, 'ROUTER', 'if', { links: [inbound('1-11'), outbound('1-12', { rule: 'if', expression: 'x' }), outbound('1-15')] }),
          step(12, 'ROUTER', 'link', { links: [inbound('1-12'), outbound('1-13'), outbound('1-14')] }),
          { ...callFlow(13, 'SINK', 2), links: [inbound('1-13')] },
          step(14, 'SINK', 'file', { uri: 'rush', links: [inbound('1-14')] }),
          step(15, 'SINK', 'file', { uri: 'other', links: [inbound('1-15')] }),
        ]),
        flow(2, 'Rush orders', [callFlowSource(20)]),
      ];

      expect(waysOutOf(flows)[1]).toEqual([
        { id: 12, name: 'if' },
        { id: 15, name: 'default' },
      ]);
      expect(channelsOf(flows).map(c => [c.fromStepId, c.wayOutId, c.wayOut])).toEqual([[13, 12, 'if']]);
    });

    it('gives a Channel from a Call Flow Action in the middle of a Flow no way out', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), step(12, 'SINK', 'file', { uri: 'out' })]),
        flow(2, 'Order lookup', [callFlowSource(20)]),
      ];

      expect(channelsOf(flows)).toEqual([{ from: 1, to: 2, kind: 'Sync', reply: true, fromStepId: 11 }]);
      expect(waysOutOf(flows)[1]).toEqual([{ id: 12 }]);
    });

    it('takes the nearest Branch upstream of an end, and names no way out for an Action', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          { ...callFlow(11, 'ACTION', 4), links: [inbound('1-11'), outbound('1-12')] },
          step(12, 'ROUTER', 'content', { links: [inbound('1-12'), outbound('1-13', { rule: 'big', expression: 'x' }), outbound('1-15')] }),
          step(13, 'ACTION', 'log', { links: [inbound('1-13'), outbound('1-14')] }),
          { ...callFlow(14, 'SINK', 2), links: [inbound('1-14')] },
          step(15, 'SINK', 'file', { uri: 'out', links: [inbound('1-15')] }),
        ]),
        flow(2, 'Big orders', [callFlowSource(20)]),
        flow(4, 'Order lookup', [callFlowSource(40)]),
      ];

      expect(channelsOf(flows)).toEqual([
        { from: 1, to: 4, kind: 'Sync', reply: true, fromStepId: 11 },
        { from: 1, to: 2, kind: 'Sync', reply: false, fromStepId: 14, wayOutId: 14, wayOut: 'big' },
      ]);
    });

    it('names no way out for a Flow with one end', () => {
      const flows = [
        flow(1, 'Order intake', [
          step(10, 'SOURCE', 'timer', { links: [outbound('1-11')] }),
          { ...callFlow(11, 'SINK', 2), links: [inbound('1-11')] },
        ]),
        flow(2, 'Order store', [callFlowSource(20)]),
      ];

      expect(channelsOf(flows)[0].wayOut).toBeUndefined();
    });
  });

  describe('Nodes', () => {
    it('adds the Flows of other Integrations that exchange messages with this one, faded, after its own', () => {
      const flows = [
        flow(1, 'Order intake', [callFlowSource(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order store', [callFlowSource(20), queue(21, 'SINK', 5)]),
        flow(3, 'Webshop feed', [timer(30), callFlow(31, 'SINK', 1)], { integrationId: 2 }),
        flow(4, 'Untouched', [timer(40)], { integrationId: 2 }),
        flow(5, 'Invoice intake', [queueSource(50), queue(51, 'SINK', 6)], { integrationId: 2 }),
        flow(6, 'Invoice store', [queueSource(60)], { integrationId: 2 }),
      ];

      const graph = graphOf(flows);

      expect(graph.nodes.map(node => [node.flow.id, node.foreign])).toEqual([
        [1, false],
        [2, false],
        [3, true],
        [5, true],
      ]);
      expect(graph.channels.map(c => [c.from, c.to])).toEqual([
        [1, 2],
        [2, 5],
        [3, 1],
      ]);
    });

    it('draws a Script Flow and a Camel route Flow as nodes without Channels, and a Handler Flow with its handler', () => {
      const flows = [
        flow(1, 'Order script', [step(10, 'SOURCE', 'file', { uri: 'in' }), step(11, 'SCRIPT', 'groovy')], { editorType: 'script' }),
        flow(2, 'Order route', [step(20, 'ROUTE', 'route')], { editorType: 'route' }),
        flow(3, 'Create order', [step(30, 'SOURCE', 'rest'), step(31, 'SINK', 'setmessage')]),
      ];

      const graph = graphOf(flows, { 3: handler });

      expect(graph.nodes.map(node => [node.flow.id, node.foreign, node.handler])).toEqual([
        [1, false, undefined],
        [2, false, undefined],
        [3, false, handler],
      ]);
      expect(graph.channels).toEqual([]);
    });
  });

  describe('Camel route Flows', () => {
    /** A Camel route Flow whose Route Steps, numbered from id * 10, hold the Routes with these ids. */
    const routeFlow = (id: number, name: string, routeIds: number[], extra: Partial<IFlow> = {}): IFlow =>
      flow(
        id,
        name,
        routeIds.map((routeId, i) => step(id * 10 + i, 'ROUTE', '', { routeId })),
        { editorType: 'route', ...extra },
      );
    const camelRoute = (from: string, ...to: string[]): string =>
      `<routes xmlns="http://camel.apache.org/schema/spring"><route><from uri="${from}"/>${to.map(uri => `<to uri="${uri}"/>`).join('')}</route></routes>`;
    const withRoutes = (flows: IFlow[], routes: Record<number, string>): ReturnType<typeof loadIntegrationGraph> =>
      loadIntegrationGraph(1, flows, {}, [], new Map(Object.entries(routes).map(([id, xml]) => [Number(id), xml])));

    it('reads the Channels a route sends to Visual Flows, with a reply mark only for InOut', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10)]),
        flow(2, 'Order audit', [callFlowSource(20, 'async')]),
        routeFlow(3, 'Order route', [100]),
      ];

      expect(withRoutes(flows, { 100: camelRoute('timer:tick', 'sync:1?exchangePattern=InOut', 'async:2') }).channels).toEqual([
        { from: 3, to: 1, kind: 'Sync', reply: true, fromStepId: 30, wayOutId: 30 },
        { from: 3, to: 2, kind: 'Async', reply: false, fromStepId: 30, wayOutId: 30 },
      ]);
    });

    it('starts the receivers of a route first, and leaves the order alone while its Route is not read', () => {
      const flows = [routeFlow(3, 'Order route', [100]), flow(2, 'Other', [timer(20)]), flow(1, 'Order store', [callFlowSource(10)])];

      expect(startOrder(flows, new Map([[100, camelRoute('timer:tick', 'sync:1')]]))).toEqual([1, 3, 2]);
      expect(startOrder(flows)).toEqual([3, 2, 1]);
    });

    it('takes a Channel into a route in the kind it receives, and flags one sent another way', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), queue(11, 'SINK', 3), queue(12, 'SINK', 4)]),
        routeFlow(3, 'Order route', [100]),
        routeFlow(4, 'Invoice route', [101]),
      ];

      expect(withRoutes(flows, { 100: camelRoute('activemq:queue:3'), 101: camelRoute('sync:4') }).channels).toEqual([
        { from: 1, to: 3, kind: 'Queue', reply: false, fromStepId: 11 },
        {
          from: 1,
          to: 4,
          kind: 'Sync',
          reply: false,
          fromStepId: 12,
          wayOutId: 12,
          problem: 'Order intake sends Queue messages, but Invoice route receives Sync messages.',
          endpoint: '<from uri="activemq:4"/>',
        },
      ]);
    });

    it('sends a route’s Topic messages to every listener, and counts a route that listens to a Topic as a listener', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), topic(11, 'SINK', 'orders')]),
        flow(2, 'Order store', [topic(20, 'SOURCE', 'orders')]),
        routeFlow(3, 'Order route', [100]),
        routeFlow(4, 'Audit route', [101]),
      ];
      const routes = { 100: camelRoute('timer:tick', 'activemq:topic:orders'), 101: camelRoute('activemq://topic:orders') };

      expect(withRoutes(flows, routes).channels.map(c => [c.from, c.to, c.kind, c.topic, c.problem])).toEqual([
        [1, 2, 'Topic', 'orders', undefined],
        [1, 4, 'Topic', 'orders', undefined],
        [3, 2, 'Topic', 'orders', undefined],
        [3, 4, 'Topic', 'orders', undefined],
      ]);
    });

    it('reads the same send twice in one Route as one Channel, and a send of another kind or that waits for the answer as its own', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10)]),
        flow(2, 'Order audit', [topic(20, 'SOURCE', 'orders')]),
        routeFlow(3, 'Order route', [100]),
      ];
      const sends = ['sync:1', 'sync://1', 'async:1', 'sync:1?exchangePattern=InOut'];
      const topicSends = ['activemq:topic:orders', 'activemq:topic:orders?exchangePattern=InOut'];

      const { channels } = withRoutes(flows, { 100: camelRoute('timer:tick', ...sends, ...topicSends) });

      expect(channels.map(c => [c.to, c.kind, c.sends, c.reply])).toEqual([
        [1, 'Sync', undefined, false],
        [1, 'Sync', 'Async', false],
        [1, 'Sync', undefined, true],
        [2, 'Topic', undefined, false],
      ]);
    });

    it('draws a route of another Integration that exchanges messages with this one as a foreign node', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10)]),
        routeFlow(5, 'Webshop route', [100], { integrationId: 2 }),
        routeFlow(6, 'Untouched route', [101], { integrationId: 2 }),
      ];

      const graph = withRoutes(flows, { 100: camelRoute('file:in', 'sync:1'), 101: camelRoute('file:other', 'sync:9') });

      expect(graph.nodes.map(node => [node.flow.id, node.foreign])).toEqual([
        [1, false],
        [5, true],
      ]);
      expect(graph.channels.map(c => [c.from, c.to])).toEqual([[5, 1]]);
    });

    it('gives a route Flow one way out, its first Route Step, which every Channel of its Routes leaves by', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10)]),
        flow(2, 'Order audit', [queueSource(20)]),
        routeFlow(3, 'Order route', [100, 101]),
      ];

      const graph = withRoutes(flows, { 100: camelRoute('timer:tick', 'sync:1'), 101: camelRoute('timer:tock', 'activemq:2') });

      expect(graph.nodes.find(node => node.flow.id === 3)!.waysOut).toEqual([{ id: 30 }]);
      expect(graph.channels.map(c => [c.fromStepId, c.wayOutId])).toEqual([
        [30, 30],
        [31, 30],
      ]);
    });

    it('gives a route that sends another kind than its receiver takes in the <to> of that kind', () => {
      const flows = [
        flow(1, 'Order store', [callFlowSource(10, 'async')]),
        flow(2, 'Order audit', [topic(20, 'SOURCE', 'orders')]),
        flow(3, 'Order queue', [queueSource(30)]),
        routeFlow(4, 'Order route', [100]),
        routeFlow(5, 'Invoice route', [101]),
        flow(6, 'Order file', [step(60, 'SOURCE', 'file', { uri: 'in' })]),
      ];
      const routes = { 100: camelRoute('timer:tick', 'sync:1', 'sync:2', 'sync:3', 'async:5', 'sync:6'), 101: camelRoute('sync:5') };

      expect(withRoutes(flows, routes).channels.map(c => [c.to, c.problem, c.endpoint])).toEqual([
        [1, 'Order route sends Sync messages, but Order store receives Async messages.', '<to uri="async:1?size=10000"/>'],
        [2, 'Order route sends Sync messages, but Order audit receives Topic messages.', '<to uri="activemq:topic:orders"/>'],
        [3, 'Order route sends Sync messages, but Order queue receives Queue messages.', '<to uri="activemq:3"/>'],
        [5, 'Order route sends Async messages, but Invoice route receives Sync messages.', '<to uri="sync:5"/>'],
        // A Flow that takes in no messages from Flows is changed in the Flow editor, not in the route.
        [6, 'Order route sends Sync messages, but Order file receives from file, not from Flows.', undefined],
      ]);
    });

    it('gives a Flow that sends into a route that receives another kind, or nothing, the <from> the route needs', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 3, 'async')]),
        flow(2, 'Order check', [timer(20), queue(21, 'SINK', 4)]),
        routeFlow(3, 'Order route', [100]),
        routeFlow(4, 'Invoice route', [101]),
        routeFlow(5, 'Audit route', [102]),
      ];
      const routes = { 100: camelRoute('sync:3'), 101: camelRoute('file:in'), 102: camelRoute('timer:tick', 'sync:4') };

      expect(withRoutes(flows, routes).channels.map(c => [c.from, c.to, c.endpoint])).toEqual([
        [1, 3, '<from uri="async:3?size=10000"/>'],
        [2, 4, '<from uri="activemq:4"/>'],
        // Between two routes, the receiver sets the kind; one that receives nothing gets the <from> for the sender.
        [5, 4, '<from uri="sync:4"/>'],
      ]);
    });

    it('gives a route Flow its Routes as read, and a Visual Flow none', () => {
      const flows = [flow(1, 'Order store', [callFlowSource(10)]), routeFlow(3, 'Order route', [100])];

      const graph = withRoutes(flows, { 100: camelRoute('sync:3', 'sync:1') });

      expect(graph.nodes.map(node => [node.flow.id, node.route?.receives?.uri, node.route?.sends.map(send => send.uri)])).toEqual([
        [1, undefined, undefined],
        [3, 'sync:3', ['sync:1']],
      ]);
    });

    it('closes a loop of Sync Channels through a route', () => {
      const flows = [flow(1, 'Order check', [callFlowSource(10), callFlow(11, 'SINK', 3)]), routeFlow(3, 'Order route', [100])];

      expect(withRoutes(flows, { 100: camelRoute('sync:3', 'sync:1') }).loops.map(loop => loop.flowIds)).toEqual([[1, 3]]);
    });
  });

  describe('Start order', () => {
    it('puts every receiver before its senders over every kind of Channel, and leaves the other Flows in their order', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 4), queue(12, 'SINK', 3)]),
        flow(2, 'Unconnected', [timer(20)]),
        flow(3, 'Order queue', [queueSource(30), topic(31, 'SINK', 'orders')]),
        flow(4, 'Order lookup', [callFlowSource(40), callFlow(41, 'SINK', 5, 'async')]),
        flow(5, 'Order log', [callFlowSource(50, 'async')]),
        flow(6, 'Order audit', [topic(60, 'SOURCE', 'orders')]),
      ];

      expect(startOrder(flows)).toEqual([6, 3, 5, 4, 1, 2]);
    });

    it('names every Flow of a loop once, after the receivers outside it, and ignores a Channel to a Flow that is not given', () => {
      const flows = [
        flow(1, 'A', [callFlowSource(10), callFlow(11, 'ACTION', 2), callFlow(12, 'SINK', 99)]),
        flow(2, 'B', [callFlowSource(20), callFlow(21, 'ACTION', 1), callFlow(22, 'SINK', 3)]),
        flow(3, 'C', [callFlowSource(30), callFlow(31, 'SINK', 3)]),
      ];

      expect(startOrder(flows)).toEqual([3, 2, 1]);
    });
  });

  describe('Loops', () => {
    it('finds two Flows that call each other with Sync Channels', () => {
      const flows = [
        flow(1, 'Order intake', [callFlowSource(10), callFlow(11, 'ACTION', 2)]),
        flow(2, 'Order lookup', [callFlowSource(20), callFlow(21, 'SINK', 1)]),
      ];

      const graph = graphOf(flows);

      expect(graph.loops).toEqual([{ flowIds: [1, 2], channels: graph.channels }]);
    });

    it('finds a Flow that calls itself with a Sync Channel', () => {
      const flows = [flow(1, 'Retry', [callFlowSource(10), callFlow(11, 'SINK', 1)])];

      expect(graphOf(flows).loops).toEqual([
        { flowIds: [1], channels: [{ from: 1, to: 1, kind: 'Sync', reply: false, fromStepId: 11, wayOutId: 11 }] },
      ]);
    });

    it('finds two loops that share no Flow as two', () => {
      const flows = [
        flow(1, 'A', [callFlowSource(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'B', [callFlowSource(20), callFlow(21, 'SINK', 1)]),
        flow(3, 'C', [callFlowSource(30), callFlow(31, 'SINK', 4)]),
        flow(4, 'D', [callFlowSource(40), callFlow(41, 'SINK', 3)]),
      ];

      expect(graphOf(flows).loops.map(loop => loop.flowIds)).toEqual([
        [1, 2],
        [3, 4],
      ]);
    });

    it('reports loops that share a Flow as one', () => {
      const flows = [
        flow(1, 'A', [callFlowSource(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'B', [callFlowSource(20), callFlow(21, 'ACTION', 1), callFlow(22, 'SINK', 3)]),
        flow(3, 'C', [callFlowSource(30), callFlow(31, 'SINK', 2)]),
      ];

      const loops = graphOf(flows).loops;

      expect(loops.map(loop => loop.flowIds)).toEqual([[1, 2, 3]]);
      expect(loops[0].channels.map(c => c.fromStepId)).toEqual([11, 21, 22, 31]);
    });

    it('finds no loop in a cycle with an Async Channel in it', () => {
      const flows = [
        flow(1, 'A', [callFlowSource(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'B', [callFlowSource(20), callFlow(21, 'SINK', 3, 'async')]),
        flow(3, 'C', [callFlowSource(30, 'async'), callFlow(31, 'SINK', 1)]),
      ];

      const graph = graphOf(flows);

      expect(graph.channels.every(c => !c.problem)).toBe(true);
      expect(graph.loops).toEqual([]);
    });

    it('finds no loop through a Channel that will not deliver', () => {
      const flows = [
        flow(1, 'A', [callFlowSource(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'B', [callFlowSource(20), callFlow(21, 'SINK', 1, 'async')]),
      ];

      expect(graphOf(flows).loops).toEqual([]);
    });
  });

  describe('Roles', () => {
    const rolesOf = (flows: IFlow[], handlers: Record<number, IApiHandler> = {}): [number, string, boolean][] => {
      const graph = graphOf(flows, handlers);
      return graph.nodes.map(node => {
        const { role, suggested } = roleOf(node, graph);
        return [node.flow.id!, role, suggested];
      });
    };

    it('suggests Source for a Flow nothing sends to, Sink for one that sends to none, and Action for one in between', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order check', [callFlowSource(20), queue(21, 'SINK', 3)]),
        flow(3, 'Order store', [queueSource(30)]),
      ];

      expect(rolesOf(flows)).toEqual([
        [1, 'source', true],
        [2, 'action', true],
        [3, 'sink', true],
      ]);
    });

    it('suggests Source for a Handler Flow, whose Source is its Operation, also when another Flow sends to it', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Create order', [callFlowSource(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Order store', [callFlowSource(30)]),
      ];

      expect(rolesOf(flows, { 2: handler })[1]).toEqual([2, 'source', true]);
    });

    it('suggests Source for a Flow without any Channel: a process starts there', () => {
      expect(rolesOf([flow(1, 'Order report', [timer(10)])])).toEqual([[1, 'source', true]]);
    });

    it('keeps a stored role over the one the Channels suggest, also on a Flow of another Integration', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)], { type: 'action' }),
        flow(2, 'Order store', [callFlowSource(20)], { type: 'source' }),
        flow(3, 'Webshop feed', [timer(30), callFlow(31, 'SINK', 2)], { integrationId: 2, type: 'sink' }),
      ];

      expect(rolesOf(flows)).toEqual([
        [1, 'action', false],
        [2, 'source', false],
        [3, 'sink', false],
      ]);
    });
  });

  describe('One whole', () => {
    const looseIds = (graph: ReturnType<typeof loadIntegrationGraph>): number[] => looseFlows(graph).map(node => node.flow.id!);

    it('finds no Flow loose when every Flow is joined, in either direction', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order audit', [timer(30), queue(31, 'SINK', 2)]),
      ];

      expect(looseIds(graphOf(flows))).toEqual([]);
    });

    it('finds the Flows outside the largest group loose', () => {
      const flows = [
        flow(1, 'Order report', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Report store', [callFlowSource(20)]),
        flow(3, 'Order intake', [timer(30), callFlow(31, 'SINK', 4)]),
        flow(4, 'Order check', [callFlowSource(40), callFlow(41, 'SINK', 5)]),
        flow(5, 'Order store', [callFlowSource(50)]),
      ];

      expect(looseIds(graphOf(flows))).toEqual([1, 2]);
    });

    it('counts the Handler Flows of one API as joined, without Channels', () => {
      const flows = [
        flow(1, 'Create order', [step(10, 'SOURCE', 'rest')]),
        flow(2, 'Read order', [step(20, 'SOURCE', 'rest')]),
        flow(3, 'Delete order', [step(30, 'SOURCE', 'rest')]),
        flow(4, 'Order report', [timer(40)]),
      ];
      const handlers = { 1: handler, 2: { ...handler, operationId: 9 }, 3: { ...handler, operationId: 10 } };

      expect(looseIds(graphOf(flows, handlers))).toEqual([4]);
    });

    it('does not join two Flows through a Flow of another Integration, and takes the group with the earliest Flow on a tie', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 3)]),
        flow(2, 'Order check', [timer(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Webshop store', [callFlowSource(30)], { integrationId: 2 }),
      ];

      expect(looseIds(graphOf(flows))).toEqual([2]);
    });

    it('finds nothing loose without Flows or with one', () => {
      expect(looseIds(graphOf([]))).toEqual([]);
      expect(looseIds(graphOf([flow(1, 'Order report', [timer(10)])]))).toEqual([]);
    });

    it('leaves a Camel route Flow out of the groups, so a Channel through it joins nothing, and finds it misplaced', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order route', [step(20, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' }),
        flow(3, 'Order store', [callFlowSource(30)]),
      ];
      const graph = loadIntegrationGraph(1, flows, {}, [], new Map([[100, '<route><from uri="sync:2"/><to uri="sync:3"/></route>']]));

      expect(graph.channels.map(c => [c.from, c.to])).toEqual([
        [1, 2],
        [2, 3],
      ]);
      expect(looseIds(graph)).toEqual([3]);
      expect(misplacedRouteFlows(graph).map(node => node.flow.id)).toEqual([2]);
    });
  });

  describe('Fed by another Flow', () => {
    const unfedIds = (graph: ReturnType<typeof loadIntegrationGraph>): number[] => unfedFlows(graph).map(node => node.flow.id!);
    const source = flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)], { type: 'source' });
    const action = flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)], { type: 'action' });
    const sink = flow(3, 'Order store', [callFlowSource(30)], { type: 'sink' });

    it('finds nothing unfed when a Source sends to the Action and the Action to the Sink', () => {
      expect(unfedIds(graphOf([source, action, sink]))).toEqual([]);
    });

    it('names the Action once its Source is deleted, though it is still joined to the Sink', () => {
      const graph = graphOf([action, sink]);

      expect(unfedIds(graph)).toEqual([2]);
      expect(looseFlows(graph)).toEqual([]);
    });

    it('counts an Action fed only by a Flow of another Integration or by itself as unfed, in the order of the nodes', () => {
      const webshop = flow(4, 'Webshop intake', [timer(40), callFlow(41, 'SINK', 3)], { integrationId: 2 });
      const retry = flow(5, 'Order retry', [callFlowSource(50), callFlow(51, 'SINK', 5)], { type: 'action' });

      const graph = graphOf([{ ...sink, type: 'action' }, webshop, retry]);

      expect(graph.channels.map(c => [c.from, c.to])).toEqual([
        [5, 5],
        [4, 3],
      ]);
      expect(unfedIds(graph)).toEqual([3, 5]);
    });

    it('does not name a Flow without a stored role, even when only a Flow of another Integration sends to it', () => {
      const webshop = flow(4, 'Webshop intake', [timer(40), callFlow(41, 'SINK', 3)], { integrationId: 2 });
      const graph = graphOf([{ ...action, type: undefined }, { ...sink, type: undefined }, webshop]);

      expect(roleOf(graph.nodes[0], graph)).toEqual({ role: 'source', suggested: true });
      expect(unfedIds(graph)).toEqual([]);
      expect(unfedIds(graphOf([{ ...sink, type: undefined }, webshop]))).toEqual([]);
    });

    it('leaves Camel route Flows out, so what a route sends feeds nothing', () => {
      const flows = [flow(2, 'Order route', [step(20, 'ROUTE', '', { routeId: 100 })], { editorType: 'route', type: 'action' }), sink];
      const graph = loadIntegrationGraph(1, flows, {}, [], new Map([[100, '<route><from uri="sync:2"/><to uri="sync:3"/></route>']]));

      expect(graph.channels.map(c => [c.from, c.to])).toEqual([[2, 3]]);
      expect(unfedIds(graph)).toEqual([3]);
    });
  });

  describe('Layout', () => {
    /** Each Flow's column and row, in node order. Flows without a Channel stand closer together, so their columns are narrower. */
    const cellsOf = (flows: IFlow[]): number[][] => {
      const graph = graphOf(flows);
      const positions = layoutIntegrationGraph(graph);
      return graph.nodes.map(node => {
        const { x, y } = positions.get(node.flow.id!)!;
        const connected = graph.channels.some(c => c.from === node.flow.id || c.to === node.flow.id);
        return [node.flow.id!, x / (connected ? LAYOUT_COLUMN_WIDTH : UNCONNECTED_COLUMN_WIDTH), y / LAYOUT_ROW_HEIGHT];
      });
    };

    it('puts each Flow of a chain one column right of the Flow that sends to it', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order check', [callFlowSource(20), queue(21, 'SINK', 3)]),
        flow(3, 'Order store', [queueSource(30)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 2, 0],
      ]);
    });

    it('stacks two senders in one column, in node order, and puts their receiver right of both', () => {
      const flows = [
        flow(1, 'Webshop orders', [timer(10), callFlow(11, 'SINK', 3)]),
        flow(2, 'Mail orders', [timer(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Order store', [callFlowSource(30)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 0, 1],
        [3, 1, 0],
      ]);
    });

    it('takes the longest way from a Flow nothing sends to', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), callFlow(12, 'SINK', 3)]),
        flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Order store', [callFlowSource(30)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 2, 0],
      ]);
    });

    it('gives a loop of two and a Flow that calls itself finite positions that stay the same', () => {
      const flows = [
        flow(1, 'Order intake', [callFlowSource(10), callFlow(11, 'ACTION', 2)]),
        flow(2, 'Order lookup', [callFlowSource(20), callFlow(21, 'SINK', 1)]),
        flow(3, 'Retry', [callFlowSource(30), callFlow(31, 'SINK', 3)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 0, 1],
      ]);
      expect(cellsOf(flows)).toEqual(cellsOf(flows));
    });

    it('does not push a Flow further right for a Channel that closes a circle back to it', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Order fix', [callFlowSource(30), callFlow(31, 'SINK', 2)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 2, 0],
      ]);
    });

    it('puts a Sink Flow in the last column, under the Flows already there', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), callFlow(12, 'SINK', 4)]),
        flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)]),
        flow(3, 'Order store', [callFlowSource(30), step(31, 'SINK', 'file', { uri: 'out' })], { type: 'action' }),
        flow(4, 'Order audit', [callFlowSource(40)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 2, 0],
        [4, 2, 1],
      ]);
    });

    it('puts a Source Flow in the first column, also one that another Flow sends to, and the Flows after it from there', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)], { type: 'source' }),
        flow(3, 'Order store', [callFlowSource(30), callFlow(31, 'SINK', 4)]),
        flow(4, 'Order audit', [callFlowSource(40)]),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 0, 1],
        [3, 1, 0],
        [4, 2, 0],
      ]);
    });

    it('packs Flows without a Channel in rows of four, a card width and a small gap apart', () => {
      const flows = [1, 2, 3, 4, 5, 6].map(id => flow(id, `Flow ${id}`, [timer(id * 10)]));
      const graph = graphOf(flows);

      expect(graph.nodes.map(node => layoutIntegrationGraph(graph).get(node.flow.id!)!.x)).toEqual([0, 260, 520, 780, 0, 260]);
      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 2, 0],
        [4, 3, 0],
        [5, 0, 1],
        [6, 1, 1],
      ]);
    });

    it('puts Flows without a Channel below the connected ones, a Flow of another Integration taking part like any other', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order report', [timer(30)]),
        flow(4, 'Order cleanup', [timer(40)]),
        flow(5, 'Webshop feed', [timer(50), callFlow(51, 'SINK', 2)], { integrationId: 2 }),
      ];

      expect(cellsOf(flows)).toEqual([
        [1, 0, 0],
        [2, 1, 0],
        [3, 0, 3],
        [4, 1, 3],
        [5, 0, 1],
      ]);
    });
  });

  describe('Channel routes', () => {
    /** A Channel to the next column, one that skips a column, one back, and a Flow that calls itself. */
    const flows = [
      flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), callFlow(12, 'SINK', 3)]),
      flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)]),
      flow(3, 'Order store', [callFlowSource(30), callFlow(31, 'SINK', 2)]),
      flow(4, 'Retry', [callFlowSource(40), callFlow(41, 'SINK', 4)]),
    ];
    const graph = graphOf(flows);
    const positions = layoutIntegrationGraph(graph);
    const routes = routeChannels(graph, positions);

    it('draws a Channel to the next column straight there, and goes around the cards with every other one', () => {
      expect(graph.channels.map((c, i) => [c.from, c.to, routes[i].waypoints.length > 0])).toEqual([
        [1, 2, false],
        [1, 3, true],
        [2, 3, false],
        [3, 2, true],
        [4, 4, true],
      ]);
      expect(routes[0].labelAt).toBe(0.5);
    });

    it('goes around through the gap under the sender’s row, each in a lane and at a sideways shift of its own', () => {
      const detours = graph.channels.flatMap((c, i) => (routes[i].waypoints.length ? [{ channel: c, route: routes[i] }] : []));
      const intoGap = detours.map(({ channel, route }) => route.waypoints.map(point => point.y - positions.get(channel.from)!.y));

      expect(intoGap.flat().every(y => y > 96 && y < LAYOUT_ROW_HEIGHT)).toBe(true);
      expect(intoGap.map(([y]) => y)).toEqual([108, 128, 108]);
      expect(new Set(detours.flatMap(({ route }) => route.waypoints.map(point => point.x))).size).toBe(2 * detours.length);
      expect(detours.every(({ route }) => route.labelAt > 0 && route.labelAt < 1)).toBe(true);
    });
  });

  describe('Layout with Flows the user placed', () => {
    const placedAt = (x: number, y: number): Partial<IFlow> => ({ coordinateX: x, coordinateY: y });
    const layoutOf = (flows: IFlow[]): Record<number, { x: number; y: number }> => {
      const graph = graphOf(flows);
      const positions = layoutIntegrationGraph(graph);
      return Object.fromEntries(graph.nodes.map(node => [node.flow.id!, positions.get(node.flow.id!)!]));
    };

    it('puts a placed Flow exactly where it was placed', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)], placedAt(500, 300)),
        flow(2, 'Order store', [callFlowSource(20)], placedAt(40, 20)),
      ];

      expect(layoutOf(flows)).toEqual({ 1: { x: 500, y: 300 }, 2: { x: 40, y: 20 } });
    });

    it('lays everything out automatically while no Flow has both coordinates', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)], { coordinateX: null, coordinateY: null }),
        flow(2, 'Order store', [callFlowSource(20)], { coordinateX: 100 }),
        flow(3, 'Order report', [timer(30)]),
      ];
      const unplaced = flows.map(other => ({ ...other, coordinateX: undefined, coordinateY: undefined }));

      expect(layoutOf(flows)).toEqual(layoutOf(unplaced));
      expect(layoutOf(flows)[2]).toEqual({ x: LAYOUT_COLUMN_WIDTH, y: 0 });
    });

    it('puts a receiver right of its placed sender and a sender left of its placed receiver, so a chain grows outward', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
        flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 3)], placedAt(1000, 500)),
        flow(3, 'Order store', [callFlowSource(30), callFlow(31, 'SINK', 4)]),
        flow(4, 'Order audit', [callFlowSource(40)]),
      ];

      expect(layoutOf(flows)).toEqual({
        1: { x: 600, y: 500 },
        2: { x: 1000, y: 500 },
        3: { x: 1400, y: 500 },
        4: { x: 1800, y: 500 },
      });
    });

    it('moves a Flow a row down while a card stands, even partly, where it would go', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'ACTION', 2), callFlow(12, 'SINK', 3)], placedAt(0, 0)),
        flow(2, 'Order check', [callFlowSource(20)]),
        flow(3, 'Order store', [callFlowSource(30)]),
        flow(4, 'Order report', [timer(40)], placedAt(450, 200)),
      ];

      expect(layoutOf(flows)).toEqual({
        1: { x: 0, y: 0 },
        2: { x: 400, y: 0 },
        3: { x: 400, y: 2 * LAYOUT_ROW_HEIGHT },
        4: { x: 450, y: 200 },
      });
    });

    it('puts the Flows without a Channel to a positioned Flow in rows under the picture, from its left side', () => {
      const flows = [
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)], placedAt(100, 50)),
        flow(2, 'Order store', [callFlowSource(20)]),
        flow(3, 'Order report', [timer(30)], placedAt(300, 400)),
        flow(4, 'Order cleanup', [timer(40)]),
        flow(5, 'Invoice intake', [timer(50), callFlow(51, 'SINK', 6)]),
        flow(6, 'Invoice store', [callFlowSource(60)]),
        flow(7, 'Invoice report', [timer(70)]),
        flow(8, 'Invoice cleanup', [timer(80)]),
      ];
      const top = 400 + 2 * LAYOUT_ROW_HEIGHT;

      expect(layoutOf(flows)).toEqual({
        1: { x: 100, y: 50 },
        2: { x: 500, y: 50 },
        3: { x: 300, y: 400 },
        4: { x: 100, y: top },
        5: { x: 100 + UNCONNECTED_COLUMN_WIDTH, y: top },
        6: { x: 100 + 2 * UNCONNECTED_COLUMN_WIDTH, y: top },
        7: { x: 100 + 3 * UNCONNECTED_COLUMN_WIDTH, y: top },
        8: { x: 100, y: top + LAYOUT_ROW_HEIGHT },
      });
    });

    it("ignores the coordinates of a Flow of another Integration: they belong to that Integration's canvas", () => {
      const lookup = flow(2, 'Order lookup', [callFlowSource(20)], { integrationId: 2, ...placedAt(2000, 2000) });
      const intake = flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]);

      expect(layoutOf([{ ...intake, ...placedAt(0, 0) }, lookup])).toEqual({ 1: { x: 0, y: 0 }, 2: { x: 400, y: 0 } });
      expect(layoutOf([intake, lookup])).toEqual(layoutOf([intake, { ...lookup, coordinateX: null, coordinateY: null }]));
    });
  });

  describe('Where a Flow added on the canvas goes', () => {
    const intake = { x: 400, y: 160 };

    it('goes a column after or before the Flow it is added from, at its height', () => {
      expect(newFlowPosition([intake], { of: intake, side: 'after' })).toEqual({ x: 400 + LAYOUT_COLUMN_WIDTH, y: 160 });
      expect(newFlowPosition([intake], { of: intake, side: 'before' })).toEqual({ x: 400 - LAYOUT_COLUMN_WIDTH, y: 160 });
    });

    it('goes right of the right-most Flow, else in the centre of the view', () => {
      expect(newFlowPosition([intake, { x: 0, y: 480 }])).toEqual({ x: 800, y: 160 });
      expect(newFlowPosition([], undefined, { x: 120, y: 90 })).toEqual({ x: 120, y: 90 });
      expect(newFlowPosition([])).toEqual({ x: 0, y: 0 });
    });

    describe('a Source, which goes in front', () => {
      const action = { x: 400, y: 160 };
      const sink = { x: 800, y: 160 };

      it('goes in the column of the Source Flows, below them', () => {
        const sources = [
          { x: 0, y: 160 },
          { x: 0, y: 160 + LAYOUT_ROW_HEIGHT },
        ];

        expect(newFlowPosition([...sources, action, sink], undefined, undefined, { role: 'source', sources })).toEqual({
          x: 0,
          y: 160 + 2 * LAYOUT_ROW_HEIGHT,
        });
      });

      it('goes a column left of the left-most Flow, at its height, when there is no Source yet', () => {
        expect(newFlowPosition([sink, action], undefined, undefined, { role: 'source', sources: [] })).toEqual({
          x: 400 - LAYOUT_COLUMN_WIDTH,
          y: 160,
        });
      });

      it('goes in the centre of the view on an empty canvas', () => {
        expect(newFlowPosition([], undefined, { x: 120, y: 90 }, { role: 'source', sources: [] })).toEqual({ x: 120, y: 90 });
      });

      it('leaves an Action or a Sink right of the right-most Flow', () => {
        const sources = [{ x: 0, y: 160 }];
        const taken = [...sources, action, sink];

        expect(newFlowPosition(taken, undefined, undefined, { role: 'action', sources })).toEqual({ x: 800 + LAYOUT_COLUMN_WIDTH, y: 160 });
        expect(newFlowPosition(taken, undefined, undefined, { role: 'sink', sources })).toEqual({ x: 800 + LAYOUT_COLUMN_WIDTH, y: 160 });
      });
    });

    it('steps a row down while a card stands there, also one that only partly covers the spot', () => {
      const taken = [intake, { x: 800, y: 160 }, { x: 800 + FLOW_CARD_SIZE.width - 1, y: 160 + LAYOUT_ROW_HEIGHT + 10 }];

      expect(newFlowPosition(taken, { of: intake, side: 'after' })).toEqual({ x: 800, y: 160 + 2 * LAYOUT_ROW_HEIGHT });
      // Beside a card, not on it, is free.
      expect(newFlowPosition([intake, { x: 800 + FLOW_CARD_SIZE.width, y: 160 }], { of: intake, side: 'after' })).toEqual({
        x: 800,
        y: 160,
      });
    });
  });

  describe('Making room for a Flow put in between', () => {
    /** Order intake sends to Order check, which sends to Order store and Order lookup of another Integration; Order store sends back to Order check. */
    const flows = [
      flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
      flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'ACTION', 4), callFlow(22, 'SINK', 3)]),
      flow(3, 'Order store', [callFlowSource(30), callFlow(31, 'SINK', 2)]),
      flow(4, 'Order lookup', [callFlowSource(40), callFlow(41, 'SINK', 5)], { integrationId: 2 }),
      flow(5, 'Order report', [callFlowSource(50)]),
      flow(6, 'Order audit', [callFlowSource(60)]),
    ];
    const positions = new Map([
      [1, { x: 0, y: 0 }],
      [2, { x: 400, y: 0 }],
      [3, { x: 800, y: 0 }],
      [4, { x: 800, y: 160 }],
      [5, { x: 1200, y: 160 }],
      [6, { x: 0, y: 480 }],
    ]);

    it('moves the Flow and every Flow of this Integration it sends to, also further on and round a loop once, a column right', () => {
      expect(shiftedDownstream(loadIntegrationGraph(1, flows, {}), 2, positions)).toEqual(
        new Map([
          [2, { x: 400 + LAYOUT_COLUMN_WIDTH, y: 0 }],
          [3, { x: 800 + LAYOUT_COLUMN_WIDTH, y: 0 }],
        ]),
      );
    });

    it('moves only the Flow when it sends to nothing, and nothing when it is of another Integration', () => {
      const graph = loadIntegrationGraph(1, flows, {});

      expect(shiftedDownstream(graph, 6, positions)).toEqual(new Map([[6, { x: LAYOUT_COLUMN_WIDTH, y: 480 }]]));
      expect(shiftedDownstream(graph, 4, positions)).toEqual(new Map());
    });
  });

  describe('Channel routes at free positions', () => {
    const flows = [
      flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
      flow(2, 'Order store', [callFlowSource(20)]),
      flow(3, 'Order report', [timer(30)]),
    ];
    const graph = graphOf(flows);
    const routeAt = (to: { x: number; y: number }, other: { x: number; y: number }) =>
      routeChannels(
        graph,
        new Map([
          [1, { x: 0, y: 0 }],
          [2, to],
          [3, other],
        ]),
      )[0];
    const out = { x: 0, y: 1000 };

    it('goes straight to a receiver to the right with nothing in between', () => {
      expect(routeAt({ x: 300, y: 200 }, out)).toEqual({ waypoints: [], labelAt: 0.5 });
      expect(routeAt({ x: 268, y: -150 }, { x: 0, y: 296 })).toEqual({ waypoints: [], labelAt: 0.5 });
    });

    it('goes around when a card stands in between', () => {
      expect(routeAt({ x: 600, y: 200 }, { x: 240, y: 100 }).waypoints.length).toBe(2);
      expect(routeAt({ x: 300, y: 200 }, { x: 230, y: 250 }).waypoints.length).toBe(2);
    });

    it('goes around when the receiver is not far enough to the right', () => {
      expect(routeAt({ x: 267, y: 0 }, out).waypoints.length).toBe(2);
      expect(routeAt({ x: -400, y: 0 }, out).waypoints.length).toBe(2);
    });

    it('gives two senders a few pixels apart a lane each', () => {
      const twoSenders = graphOf([
        flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 3)]),
        flow(2, 'Mail intake', [timer(20), callFlow(21, 'SINK', 4)]),
        flow(3, 'Order store', [callFlowSource(30)]),
        flow(4, 'Mail store', [callFlowSource(40)]),
      ]);
      const routes = routeChannels(
        twoSenders,
        new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 300, y: 5 }],
          [3, { x: -400, y: 0 }],
          [4, { x: -400, y: 300 }],
        ]),
      );

      expect(routes.map(route => route.waypoints[0].y)).toEqual([108, 5 + 128]);
    });
  });

  describe('Systems', () => {
    const placement = (
      systemId: number,
      name: string,
      lines: ISystemPlacement['lines'],
      extra: Partial<ISystemPlacement> = {},
    ): ISystemPlacement => ({
      id: systemId * 10,
      systemId,
      name,
      lines,
      ...extra,
    });
    const flows = [
      flow(1, 'Order intake', [timer(10), callFlow(11, 'SINK', 2)]),
      flow(2, 'Order store', [callFlowSource(20)]),
      flow(4, 'Order lookup', [timer(40)], { integrationId: 2 }),
    ];
    const withSystems = (placements: ISystemPlacement[]): ReturnType<typeof loadIntegrationGraph> =>
      loadIntegrationGraph(1, flows, {}, placements);

    it('makes a System node of each placement, with its name, description and saved position', () => {
      const graph = withSystems([
        placement(1, 'Webshop', [], { description: 'Takes the orders', x: -300, y: 40 }),
        placement(2, 'SAP', [], { description: null }),
      ]);

      expect(graph.systems).toEqual([
        { id: 1, placementId: 10, name: 'Webshop', description: 'Takes the orders', position: { x: -300, y: 40 } },
        { id: 2, placementId: 20, name: 'SAP', description: undefined, position: undefined },
      ]);
      expect(graphOf(flows).systems).toEqual([]);
    });

    it('draws a line from the System to the Flow for TO_FLOW and from the Flow to the System for FROM_FLOW', () => {
      const graph = withSystems([
        placement(1, 'Webshop', [{ id: 5, flowId: 1, direction: 'TO_FLOW' }]),
        placement(2, 'SAP', [
          { id: 6, flowId: 2, direction: 'FROM_FLOW' },
          { id: 7, flowId: 1, direction: 'TO_FLOW' },
        ]),
      ]);

      expect(graph.systemLines).toEqual([
        { systemId: 1, flowId: 1, direction: 'TO_FLOW' },
        { systemId: 2, flowId: 2, direction: 'FROM_FLOW' },
        { systemId: 2, flowId: 1, direction: 'TO_FLOW' },
      ]);
    });

    it('ignores a line to a Flow the canvas does not draw', () => {
      // Flow 4 belongs to another Integration and exchanges no messages with this one; Flow 9 does not exist.
      const graph = withSystems([
        placement(1, 'SAP', [
          { flowId: 4, direction: 'FROM_FLOW' },
          { flowId: 9, direction: 'TO_FLOW' },
          { flowId: 2, direction: 'FROM_FLOW' },
        ]),
      ]);

      expect(graph.nodes.map(node => node.flow.id)).toEqual([1, 2]);
      expect(graph.systemLines).toEqual([{ systemId: 1, flowId: 2, direction: 'FROM_FLOW' }]);
    });

    it('puts a System that only sends left of the Flows, any other right of them, and stacks those it places', () => {
      const graph = withSystems([
        placement(1, 'Webshop', [{ flowId: 1, direction: 'TO_FLOW' }]),
        placement(2, 'SAP', [
          { flowId: 1, direction: 'TO_FLOW' },
          { flowId: 2, direction: 'FROM_FLOW' },
        ]),
        placement(3, 'Mail server', []),
        placement(4, 'Shop app', [{ flowId: 2, direction: 'TO_FLOW' }]),
        placement(5, 'Archive', [{ flowId: 9, direction: 'TO_FLOW' }]),
      ]);
      const positions = layoutSystems(
        graph,
        new Map([
          [1, { x: 100, y: 50 }],
          [2, { x: 500, y: 200 }],
        ]),
      );
      const left = 100 - LAYOUT_COLUMN_WIDTH;
      const right = 500 + LAYOUT_COLUMN_WIDTH;

      expect(Object.fromEntries(positions)).toEqual({
        1: { x: left, y: 50 },
        2: { x: right, y: 50 },
        3: { x: right, y: 50 + SYSTEM_ROW_HEIGHT },
        4: { x: left, y: 50 + SYSTEM_ROW_HEIGHT },
        // Its only line goes to a Flow that is not drawn, so it has no line yet.
        5: { x: right, y: 50 + 2 * SYSTEM_ROW_HEIGHT },
      });
    });

    it('keeps a saved position and places the other Systems around it', () => {
      const graph = withSystems([
        placement(1, 'Webshop', [{ flowId: 1, direction: 'TO_FLOW' }], { x: 900, y: 0 }),
        placement(2, 'SAP', [{ flowId: 2, direction: 'FROM_FLOW' }]),
      ]);
      const positions = layoutSystems(graph, new Map([[1, { x: 500, y: 0 }]]));

      expect(positions.get(1)).toEqual({ x: 900, y: 0 });
      expect(positions.get(2)).toEqual({ x: 500 + LAYOUT_COLUMN_WIDTH, y: SYSTEM_ROW_HEIGHT });
    });

    describe('attached to a Flow by its role', () => {
      const flowAt = { x: 400, y: 0 };

      it('goes left of a Source Flow, below an Action Flow and right of a Sink Flow, its middle in line with the Flow', () => {
        const flowPositions = new Map([[1, flowAt]]);
        const inLine = (FLOW_CARD_SIZE.height - SYSTEM_NODE_SIZE.height) / 2;

        expect(systemSpotBeside(flowAt, 'left', flowPositions, new Map())).toEqual({
          x: 400 - 80 - SYSTEM_NODE_SIZE.width,
          y: inLine,
        });
        expect(systemSpotBeside(flowAt, 'below', flowPositions, new Map())).toEqual({
          x: 400 + (FLOW_CARD_SIZE.width - SYSTEM_NODE_SIZE.width) / 2,
          y: FLOW_CARD_SIZE.height + 40,
        });
        expect(systemSpotBeside(flowAt, 'right', flowPositions, new Map())).toEqual({
          x: 400 + FLOW_CARD_SIZE.width + 80,
          y: inLine,
        });
      });

      it('steps aside from a Flow or System in the way: down beside the Flow, right below it', () => {
        const flowPositions = new Map([
          [1, flowAt],
          [2, { x: 400, y: LAYOUT_ROW_HEIGHT }],
        ]);
        const systemPositions = new Map([
          [7, { x: 140, y: 20 }],
          [8, { x: 700, y: 20 }],
        ]);

        expect(systemSpotBeside(flowAt, 'left', flowPositions, systemPositions)).toEqual({ x: 140, y: 20 + SYSTEM_ROW_HEIGHT });
        expect(systemSpotBeside(flowAt, 'right', flowPositions, systemPositions)).toEqual({ x: 700, y: 20 + SYSTEM_ROW_HEIGHT });
        // The Flow under it, then still that Flow, then free.
        expect(systemSpotBeside(flowAt, 'below', flowPositions, systemPositions)).toEqual({
          x: 420 + 2 * (SYSTEM_NODE_SIZE.width + 16),
          y: 136,
        });
      });
    });

    describe('lines', () => {
      type Box = { x: number; y: number; width: number; height: number };
      type Point = { x: number; y: number };
      const flowBox = (at: { x: number; y: number }): Box => ({ ...at, ...FLOW_CARD_SIZE });
      const systemBox = (at: { x: number; y: number }): Box => ({ ...at, ...SYSTEM_NODE_SIZE });
      /** Whether a segment of the line runs through the inside of the box; touching its edge is not crossing. */
      const crossesBox = ({ points }: SystemLineRoute, box: Box): boolean =>
        points.slice(1).some((point, i) => {
          const from = points[i];
          return (
            Math.min(from.x, point.x) < box.x + box.width &&
            Math.max(from.x, point.x) > box.x &&
            Math.min(from.y, point.y) < box.y + box.height &&
            Math.max(from.y, point.y) > box.y
          );
        });
      const rightMiddle = (box: Box): Point => ({ x: box.x + box.width, y: box.y + box.height / 2 });
      const leftMiddle = (box: Box): Point => ({ x: box.x, y: box.y + box.height / 2 });

      /** The routes of a graph's lines, each checked to run axis-aligned from the middle of a side of its sender to one of its receiver. */
      function routed(graph: ReturnType<typeof loadIntegrationGraph>, flowPositions: Map<number, { x: number; y: number }>) {
        const systemPositions = layoutSystems(graph, flowPositions);
        const routes = routeSystemLines(graph, flowPositions, systemPositions);
        const boxes = [
          ...graph.nodes.map(node => ({ id: `flow ${node.flow.id}`, box: flowBox(flowPositions.get(node.flow.id!)!) })),
          ...graph.systems.map(system => ({ id: `system ${system.id}`, box: systemBox(systemPositions.get(system.id)!) })),
        ];
        const boxOf = (id: string): Box => boxes.find(other => other.id === id)!.box;
        graph.systemLines.forEach((line, i) => {
          const [from, to] =
            line.direction === 'TO_FLOW'
              ? [`system ${line.systemId}`, `flow ${line.flowId}`]
              : [`flow ${line.flowId}`, `system ${line.systemId}`];
          const { points } = routes[i];
          // A line leaves on the right, where the dots sit, and arrives on the left, as a Channel does.
          expect([points[0], points.at(-1)]).toEqual([rightMiddle(boxOf(from)), leftMiddle(boxOf(to))]);
          expect(points.slice(1).every((point, j) => point.x === points[j].x || point.y === points[j].y)).toBe(true);
        });
        /** For each line, the boxes it crosses that are not one of its ends. */
        const crossed = graph.systemLines.map((line, i) =>
          boxes
            .filter(({ id }) => id !== `system ${line.systemId}` && id !== `flow ${line.flowId}`)
            .filter(({ box }) => crossesBox(routes[i], box))
            .map(({ id }) => id),
        );
        return { routes, crossed };
      }

      it('never runs a line behind a Flow between a System and its far Flow, in a row of unconnected Flows', () => {
        const graph = loadIntegrationGraph(
          1,
          [flow(1, 'invoice-out', [timer(10), step(11, 'SINK', 'file', { uri: 'out' })]), flow(2, 'order-intake', [timer(20)])],
          {},
          [
            placement(1, 'zz-SAP', [{ flowId: 2, direction: 'TO_FLOW' }]),
            placement(2, 'zz-CRM', [{ flowId: 1, direction: 'FROM_FLOW' }]),
            placement(3, 'zz-Idle', []),
          ],
        );
        const flowPositions = layoutIntegrationGraph(graph);
        expect([...flowPositions.values()]).toEqual([
          { x: 0, y: 0 },
          { x: UNCONNECTED_COLUMN_WIDTH, y: 0 },
        ]);

        const { routes, crossed } = routed(graph, flowPositions);

        expect(crossed).toEqual([[], []]);
        // Going straight would cross the Flow in between, so both lines bend around it.
        expect(routes.map(route => route.points.length > 2)).toEqual([true, true]);
      });

      it('draws a line straight across when nothing is in its way', () => {
        const graph = withSystems([placement(1, 'Webshop', [{ flowId: 1, direction: 'TO_FLOW' }], { x: -400, y: 20 })]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 0 }],
        ]);

        const { routes, crossed } = routed(graph, flowPositions);

        expect(crossed).toEqual([[]]);
        expect([routes[0].sourceSide, routes[0].targetSide]).toEqual(['right', 'left']);
        expect(routes[0].points).toEqual([
          { x: -220, y: 48 },
          { x: 0, y: 48 },
        ]);
      });

      it('draws a line each way between a System and a Flow apart, the one into the Flow on the top halves', () => {
        const graph = withSystems([
          placement(
            1,
            'SAP',
            [
              { flowId: 1, direction: 'TO_FLOW' },
              { flowId: 1, direction: 'FROM_FLOW' },
              { flowId: 2, direction: 'FROM_FLOW' },
            ],
            { x: -400, y: 20 },
          ),
        ]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 0 }],
        ]);
        const routes = routeSystemLines(graph, flowPositions, layoutSystems(graph, flowPositions));
        const [into, out] = routes.map(route => route.points);

        expect(graph.systemLines.map(line => systemLineHalf(line, graph.systemLines))).toEqual(['top', 'bottom', undefined]);
        // The middle of the right side of the System's top half, then of the left side of the Flow's top half.
        expect([into[0], into.at(-1)]).toEqual([
          { x: -220, y: 20 + SYSTEM_NODE_SIZE.height / 4 },
          { x: 0, y: FLOW_CARD_SIZE.height / 4 },
        ]);
        expect([out[0], out.at(-1)]).toEqual([
          { x: FLOW_CARD_SIZE.width, y: (3 * FLOW_CARD_SIZE.height) / 4 },
          { x: -400, y: 20 + (3 * SYSTEM_NODE_SIZE.height) / 4 },
        ]);
        /** Whether two axis-aligned segments run on one line and share more than a point. */
        const overlap = ([a, b]: Point[], [c, d]: Point[]): boolean => {
          const [along, across] = a.y === b.y && c.y === d.y ? (['x', 'y'] as const) : (['y', 'x'] as const);
          return (
            a[across] === b[across] &&
            c[across] === d[across] &&
            a[across] === c[across] &&
            Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) >
              Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]))
          );
        };
        const segments = (points: Point[]): Point[][] => points.slice(1).map((point, i) => [points[i], point]);
        expect(segments(into).some(one => segments(out).some(other => overlap(one, other)))).toBe(false);
        expect(into.some(point => out.some(other => other.x === point.x && other.y === point.y))).toBe(false);
      });

      it('lets a line from a System right of its Flow go around and enter the Flow on the left, never under its way out', () => {
        const graph = withSystems([placement(1, 'ERP', [{ flowId: 2, direction: 'TO_FLOW' }], { x: 800, y: 100 })]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 100 }],
        ]);

        const { routes, crossed } = routed(graph, flowPositions);

        expect(crossed).toEqual([[]]);
        expect([routes[0].sourceSide, routes[0].targetSide]).toEqual(['right', 'left']);
        expect(routes[0].points.at(-1)).toEqual({ x: 400, y: 100 + FLOW_CARD_SIZE.height / 2 });
      });

      it('draws a line that enriches straight down from its Flow into a System below it, from the Flow that asks', () => {
        const graph = withSystems([placement(1, 'Rates', [{ flowId: 1, direction: 'ENRICH' }], { x: 20, y: 136 })]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 0 }],
        ]);

        const [route] = routeSystemLines(graph, flowPositions, layoutSystems(graph, flowPositions));

        expect(route).toEqual({
          sourceSide: 'bottom',
          targetSide: 'top',
          points: [
            { x: FLOW_CARD_SIZE.width / 2, y: FLOW_CARD_SIZE.height },
            { x: FLOW_CARD_SIZE.width / 2, y: 136 },
          ],
        });
      });

      it('draws a line that enriches a System not below its Flow out of the Flow on the right, as a line from the Flow', () => {
        const graph = withSystems([placement(1, 'Rates', [{ flowId: 2, direction: 'ENRICH' }], { x: 800, y: 20 })]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 0 }],
        ]);

        const [route] = routeSystemLines(graph, flowPositions, layoutSystems(graph, flowPositions));

        expect([route.sourceSide, route.targetSide]).toEqual(['right', 'left']);
        expect(route.points).toEqual([
          { x: 400 + FLOW_CARD_SIZE.width, y: 48 },
          { x: 800, y: 48 },
        ]);
      });

      it('gives a line that enriches the half of the nodes another line between the same two leaves', () => {
        const lines = (other: 'TO_FLOW' | 'FROM_FLOW'): ReturnType<typeof loadIntegrationGraph>['systemLines'] =>
          withSystems([
            placement(1, 'Rates', [
              { flowId: 1, direction: 'ENRICH' },
              { flowId: 1, direction: other },
            ]),
          ]).systemLines;

        expect(lines('FROM_FLOW').map((line, _, all) => systemLineHalf(line, all))).toEqual(['top', 'bottom']);
        expect(lines('TO_FLOW').map((line, _, all) => systemLineHalf(line, all))).toEqual(['bottom', 'top']);
      });

      it('routes around a card when a System the user placed would have its line go straight through one', () => {
        // Webshop stands right of both Flows and sends to the left one, so a straight line would cross Order store.
        const graph = withSystems([
          placement(1, 'Webshop', [{ flowId: 1, direction: 'TO_FLOW' }], { x: 800, y: 20 }),
          placement(2, 'SAP', [{ flowId: 2, direction: 'FROM_FLOW' }], { x: -400, y: 20 }),
        ]);
        const flowPositions = new Map([
          [1, { x: 0, y: 0 }],
          [2, { x: 400, y: 0 }],
        ]);

        expect(routed(graph, flowPositions).crossed).toEqual([[], []]);
      });
    });
  });
});
