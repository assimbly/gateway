import { IApiHandler } from 'app/entities/api/api.model';
import { isDraft, loadFlowGraph, problems } from 'app/entities/flow/designer/flow-graph';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement } from 'app/shared/model/integration.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import {
  ChannelDelete,
  ChannelDraw,
  ChannelEditResult,
  ChannelMove,
  ChannelMoveResult,
  KindChange,
  NO_BROKER,
  brokersOf,
  changeKind,
  deleteChannel,
  deleteFlow,
  deleteSystemLine,
  drawChannel,
  drawSystemLine,
  movableSenders,
  moveChannelsInto,
  reverseSystemLine,
  systemToPlace,
  topicsInUse,
  validTopicName,
} from './integration-edit';
import { Channel, loadIntegrationGraph } from './integration-graph';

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
const flow = (id: number, name: string, steps: IStep[], extra: Partial<IFlow> = {}): IFlow => ({
  id,
  name,
  integrationId: 1,
  steps,
  ...extra,
});

const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
const fileSink = (id: number, uri = 'out'): IStep => step(id, 'SINK', 'file', { uri });
const callFlowSource = (id: number, options?: string, component = 'flowlink'): IStep => step(id, 'SOURCE', component, { options });
const callFlowSink = (id: number, targetFlowId: number): IStep =>
  step(id, 'SINK', 'flowlink', { options: `transport=sync&targetFlowId=${targetFlowId}&exchangePattern=InOnly` });

const handler: IApiHandler = {
  apiId: 7,
  apiName: 'Orders',
  operationId: 8,
  method: 'POST',
  fullPath: '/orders',
  runtimePath: '/api/orders',
  declaredStatuses: ['200'],
};

/** A Sync receiver, a Flow that ends in a Sink, one that is a single Open end, and an Async receiver. */
const store = flow(2, 'Order store', chain(2, [callFlowSource(20, 'transport=sync'), fileSink(21)]));
const intake = flow(1, 'Order intake', chain(1, [timer(10), fileSink(11)]));
const check = flow(3, 'Order check', chain(3, [timer(30)]));
const audit = flow(4, 'Order audit', chain(4, [callFlowSource(40, 'transport=async', 'flowlink-async'), fileSink(41)]));

/** Makes an edit, and checks that the Flows given are left as they were. */
function editOn(flows: IFlow[], edit: (flows: IFlow[]) => ChannelEditResult): ChannelEditResult {
  const before = JSON.stringify(flows);
  const result = edit(flows);
  expect(JSON.stringify(flows)).toBe(before);
  return result;
}

const drawOn = (flows: IFlow[], draw: ChannelDraw, handlers: Record<number, IApiHandler> = {}): ChannelEditResult =>
  editOn(flows, given => drawChannel(given, handlers, draw));
const deleteOn = (flows: IFlow[], channel: ChannelDelete, handlers: Record<number, IApiHandler> = {}): ChannelEditResult =>
  editOn(flows, given => deleteChannel(given, handlers, channel));
const kindOn = (flows: IFlow[], change: KindChange, handlers: Record<number, IApiHandler> = {}): ChannelEditResult =>
  editOn(flows, given => changeKind(given, handlers, change));

const asyncSink = (id: number, targetFlowId: number): IStep =>
  step(id, 'SINK', 'flowlink-async', { options: `transport=async&targetFlowId=${targetFlowId}&exchangePattern=InOnly` });
const unchosenSink = (id: number): IStep => ({ id, stepType: 'SINK' }) as IStep;

/** Queue and Topic ends on the Broker of Connection 9. */
const queueSource = (id: number, component = 'queue', extra: Partial<IStep> = {}): IStep =>
  step(id, 'SOURCE', component, { connectionId: 9, ...extra });
const topicSource = (id: number, uri = 'topic:orders', extra: Partial<IStep> = {}): IStep =>
  step(id, 'SOURCE', 'activemq', { uri, connectionId: 9, ...extra });
const queueSink = (id: number, targetQueueId: number, stepType = 'SINK'): IStep =>
  step(id, stepType, 'queue', { options: `targetQueueId=${targetQueueId}&exchangePattern=InOnly`, connectionId: 9 });
const topicSink = (id: number, stepType = 'SINK'): IStep =>
  step(id, stepType, 'activemq', { uri: 'topic:orders', options: 'exchangePattern=InOnly', connectionId: 9 });

/** A Queue receiver, one that listens on the queue with queue-async, and three Flows that listen to Topic orders. */
const orderQueue = flow(6, 'Order queue', chain(6, [queueSource(60), fileSink(61)]));
const orderBacklog = flow(7, 'Order backlog', chain(7, [queueSource(70, 'queue-async'), fileSink(71)]));
const topicAudit = flow(8, 'Topic audit', chain(8, [topicSource(80), fileSink(81)]));
const orderReport = flow(9, 'Order report', chain(9, [topicSource(90), fileSink(91)]));
const orderArchive = flow(10, 'Order archive', chain(10, [topicSource(100), fileSink(101)]));

const QUEUE_SINK = (to: number) => ({
  stepType: 'SINK',
  componentType: 'queue',
  options: `targetQueueId=${to}&exchangePattern=InOnly`,
  connectionId: 9,
});
const TOPIC_SINK = { stepType: 'SINK', componentType: 'activemq', uri: 'topic:orders', options: 'exchangePattern=InOnly', connectionId: 9 };

/** A Flow that starts with a timer and a Router whose Branches end in the given Steps, each Branch with its Link settings. */
const routing = (id: number, name: string, kind: string, branches: [IStep, Partial<ILink>?][]): IFlow =>
  flow(id, name, [
    step(id * 10, 'SOURCE', 'timer', { uri: 'tick', links: [outbound(`${id}-${id * 10 + 1}`)] }),
    step(id * 10 + 1, 'ROUTER', kind, {
      links: [inbound(`${id}-${id * 10 + 1}`), ...branches.map(([end, link]) => outbound(`${id}-${end.id}`, link))],
    }),
    ...branches.map(([end]) => ({ ...end, links: [inbound(`${id}-${end.id}`)] })),
  ]);

/** What the Flow designer reads of a Flow, apart from where its Steps stand. */
const design = (f: IFlow) => {
  const graph = loadFlowGraph(f);
  return { steps: graph.steps.map(s => ({ ...s, x: undefined, y: undefined })), links: graph.links };
};

function doneFlows(result: ChannelEditResult): IFlow[] {
  if (result.outcome !== 'done') {
    throw new Error(`Not done: ${JSON.stringify(result)}`);
  }
  return result.flows;
}

const reasonOf = (result: ChannelEditResult): string | undefined => (result.outcome === 'refused' ? result.reason : undefined);
const flowIn = (flows: IFlow[], id: number): IFlow => flows.find(f => f.id === id)!;
const stepIn = (f: IFlow, id: number): IStep => f.steps!.find(s => s.id === id)!;
const newStepsOf = (f: IFlow): IStep[] => f.steps!.filter(s => s.id! < 0);
const channelsFrom = (flows: IFlow[], from: number): Channel[] =>
  loadIntegrationGraph(flowIn(flows, from).integrationId!, flows, {}).channels.filter(c => c.from === from);
const waysOutOf = (flows: IFlow[], id: number) =>
  loadIntegrationGraph(flowIn(flows, id).integrationId!, flows, {}).nodes.find(n => n.flow.id === id)!.waysOut;

/** The Flow reads back as a complete Flow the designer can edit, as a saved one would. */
function expectComplete(f: IFlow): void {
  const graph = loadFlowGraph(f);
  expect([graph.repaired, graph.readOnlyReason]).toEqual([false, undefined]);
}

const SYNC_SINK = (to: number) => ({
  stepType: 'SINK',
  componentType: 'flowlink',
  options: `transport=sync&targetFlowId=${to}&exchangePattern=InOnly`,
});

describe('Drawing a Channel', () => {
  describe('on the sending side', () => {
    it('ends an Open end in a hand-over Sink', () => {
      const flows = doneFlows(drawOn([check, store], { from: 3, wayOutId: 30, to: 2 }));
      const sender = flowIn(flows, 3);
      const [sink] = newStepsOf(sender);

      expect(sink).toMatchObject(SYNC_SINK(2));
      expect(stepIn(sender, 30)).toMatchObject({ stepType: 'SOURCE', componentType: 'timer', uri: 'tick' });
      expectComplete(sender);
      expect(channelsFrom(flows, 3)).toEqual([{ from: 3, to: 2, kind: 'Sync', reply: false, fromStepId: sink.id, wayOutId: sink.id }]);
      expect(waysOutOf(flows, 3)).toEqual([{ id: sink.id }]);
    });

    it('puts a fan-out in front of a Sink, so it still delivers where it did and hands over too', () => {
      const flows = doneFlows(drawOn([intake, store], { from: 1, wayOutId: 11, to: 2 }));
      const sender = flowIn(flows, 1);
      const router = newStepsOf(sender).find(s => s.stepType === 'ROUTER')!;
      const sink = newStepsOf(sender).find(s => s.stepType === 'SINK')!;
      const graph = loadFlowGraph(sender);
      const key = (id: number) => graph.steps.find(s => s.id === id)!.key;

      expect(router).toMatchObject({ componentType: 'link' });
      expect(sink).toMatchObject(SYNC_SINK(2));
      expect(stepIn(sender, 11)).toMatchObject({ stepType: 'SINK', componentType: 'file', uri: 'out' });
      expect(graph.links.map(l => [l.from, l.to])).toEqual(
        expect.arrayContaining([
          [key(10), key(router.id!)],
          [key(router.id!), key(11)],
          [key(router.id!), key(sink.id!)],
        ]),
      );
      expectComplete(sender);
      expect(channelsFrom(flows, 1)).toEqual([{ from: 1, to: 2, kind: 'Sync', reply: false, fromStepId: sink.id, wayOutId: router.id }]);
      expect(waysOutOf(flows, 1)).toEqual([{ id: router.id }]);
    });

    it('makes the starter Sink of a new Action the hand-over, as it only logged until a Flow followed', () => {
      const starterSink = (id: number, extra: Partial<IStep> = {}): IStep =>
        step(id, 'SINK', 'log', { uri: 'hello', options: 'showBody=true', ...extra });
      const action = flow(
        6,
        'Map order',
        chain(6, [callFlowSource(60, 'transport=sync'), step(61, 'ACTION', 'mapper', { uri: 'Map' }), starterSink(62)]),
      );

      const sender = flowIn(doneFlows(drawOn([action, store], { from: 6, wayOutId: 62, to: 2 })), 6);

      expect(newStepsOf(sender)).toEqual([]);
      expect(stepIn(sender, 62)).toMatchObject(SYNC_SINK(2));
      // Nothing of the Log Data it was stays behind, its path neither.
      expect(stepIn(sender, 62).uri).toBeFalsy();
      expectComplete(sender);

      // A Log Sink the user changed delivers somewhere of its own, so it keeps doing so next to the hand-over.
      const changed = flow(6, 'Map order', chain(6, [callFlowSource(60, 'transport=sync'), starterSink(62, { uri: 'orders' })]));
      const fanned = flowIn(doneFlows(drawOn([changed, store], { from: 6, wayOutId: 62, to: 2 })), 6);
      expect(
        newStepsOf(fanned)
          .map(s => s.stepType)
          .sort(),
      ).toEqual(['ROUTER', 'SINK']);
      expect(stepIn(fanned, 62)).toMatchObject({ componentType: 'log', uri: 'orders' });
    });

    it('gives a fan-out one more Branch, keeping its other receivers', () => {
      const fanning = flow(5, 'Order fan', [
        step(50, 'SOURCE', 'timer', { links: [outbound('5-51')] }),
        step(51, 'ROUTER', 'link', { links: [inbound('5-51'), outbound('5-52'), outbound('5-53')] }),
        { ...callFlowSink(52, 2), links: [inbound('5-52')] },
        { ...fileSink(53), links: [inbound('5-53')] },
      ]);

      const flows = doneFlows(drawOn([fanning, store, audit], { from: 5, wayOutId: 51, to: 4 }));
      const sender = flowIn(flows, 5);

      expect(newStepsOf(sender)).toEqual([
        expect.objectContaining({
          stepType: 'SINK',
          componentType: 'flowlink-async',
          options: 'transport=async&targetFlowId=4&exchangePattern=InOnly',
        }),
      ]);
      expect(stepIn(sender, 53)).toMatchObject({ componentType: 'file' });
      expectComplete(sender);
      expect(channelsFrom(flows, 5).map(c => [c.to, c.kind, c.wayOutId, c.wayOut, c.problem])).toEqual([
        [2, 'Sync', 51, undefined, undefined],
        [4, 'Async', 51, undefined, undefined],
      ]);
      expect(waysOutOf(flows, 5)).toEqual([{ id: 51 }]);
    });

    it('draws twice from the same way out to two receivers, the second turning it into a fan-out', () => {
      const first = doneFlows(drawOn([check, store, audit], { from: 3, wayOutId: 30, to: 2 }));
      const [wayOut] = waysOutOf(first, 3);
      const second = doneFlows(drawOn(first, { from: 3, wayOutId: wayOut.id, to: 4 }));

      const channels = channelsFrom(second, 3);
      expect(channels.map(c => [c.to, c.kind, c.problem])).toEqual([
        [2, 'Sync', undefined],
        [4, 'Async', undefined],
      ]);
      expect(new Set(channels.map(c => c.wayOutId)).size).toBe(1);
      expect(waysOutOf(second, 3)).toEqual([{ id: channels[0].wayOutId }]);
      expectComplete(flowIn(second, 3));
    });

    it('gives new Steps temporary ids that are negative and unique across draws and Flows', () => {
      const first = doneFlows(drawOn([intake, check, store], { from: 1, wayOutId: 11, to: 2 }));
      const second = doneFlows(drawOn(first, { from: 3, wayOutId: 30, to: 2 }));
      const ids = second.flatMap(f => f.steps!.map(s => s.id!));

      expect(ids.filter(id => id < 0).sort((a, b) => a - b)).toEqual([-3, -2, -1]);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('carries the error handler Step over untouched', () => {
      const error = step(19, 'ERROR', 'log', { uri: 'errors' });
      const withError = { ...intake, steps: [...intake.steps!, error] };

      const sender = flowIn(doneFlows(drawOn([withError, store], { from: 1, wayOutId: 11, to: 2 })), 1);

      expect(sender.steps!.filter(s => s.stepType === 'ERROR')).toEqual([error]);
      expect(sender.steps).toContain(error);
    });

    it('replaces only the Flows that changed, by new objects', () => {
      const flows = [intake, store, check, audit];

      const result = doneFlows(drawOn(flows, { from: 1, wayOutId: 11, to: 2 }));

      expect(result.map((f, i) => f !== flows[i])).toEqual([true, false, false, false]);
      expect({ ...result[0], steps: undefined }).toEqual({ ...intake, steps: undefined });
    });

    it('draws from and to a Flow of another Integration like any Flow', () => {
      const webshop = { ...check, integrationId: 2 };
      const lookup = { ...store, integrationId: 2 };

      const from = doneFlows(drawOn([webshop, store], { from: 3, wayOutId: 30, to: 2 }));
      const to = doneFlows(drawOn([intake, lookup], { from: 1, wayOutId: 11, to: 2 }));

      expect(loadIntegrationGraph(1, from, {}).channels.map(c => [c.from, c.to, c.kind])).toEqual([[3, 2, 'Sync']]);
      expect(loadIntegrationGraph(1, from, {}).nodes.map(n => [n.flow.id, n.foreign])).toEqual([
        [2, false],
        [3, true],
      ]);
      expect(loadIntegrationGraph(1, to, {}).channels.map(c => [c.from, c.to, c.kind])).toEqual([[1, 2, 'Sync']]);
      expect(flowIn(to, 2)).toBe(lookup);
    });
  });

  describe('on the receiving side', () => {
    it('takes the kind of a Sync or Async Call Flow Source and leaves it as it is', () => {
      const sync = doneFlows(drawOn([check, store], { from: 3, wayOutId: 30, to: 2 }));
      const async = doneFlows(drawOn([check, audit], { from: 3, wayOutId: 30, to: 4 }));

      expect(flowIn(sync, 2)).toBe(store);
      expect(newStepsOf(flowIn(sync, 3))[0]).toMatchObject(SYNC_SINK(2));
      expect(flowIn(async, 4)).toBe(audit);
      expect(newStepsOf(flowIn(async, 3))[0]).toMatchObject({
        stepType: 'SINK',
        componentType: 'flowlink-async',
        options: 'transport=async&targetFlowId=4&exchangePattern=InOnly',
      });
    });

    it('adds the transport to a Call Flow Source without one, which the runtime would not start', () => {
      const plain = flow(6, 'Order lookup', chain(6, [callFlowSource(60), fileSink(61)]));
      const plainAsync = flow(7, 'Order mail', chain(7, [callFlowSource(70, 'concurrentConsumers=2', 'flowlink-async'), fileSink(71)]));

      const toPlain = doneFlows(drawOn([check, plain], { from: 3, wayOutId: 30, to: 6 }));
      const toAsync = doneFlows(drawOn([check, plainAsync], { from: 3, wayOutId: 30, to: 7 }));

      expect(stepIn(flowIn(toPlain, 6), 60)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
      expect(stepIn(flowIn(toAsync, 7), 70)).toMatchObject({
        componentType: 'flowlink-async',
        options: 'transport=async&concurrentConsumers=2',
      });
      expect(newStepsOf(flowIn(toAsync, 3))[0]).toMatchObject({ componentType: 'flowlink-async' });
      expectComplete(flowIn(toAsync, 7));
      expect(channelsFrom(toPlain, 3).map(c => [c.kind, c.problem])).toEqual([['Sync', undefined]]);
      expect(channelsFrom(toAsync, 3).map(c => [c.kind, c.problem])).toEqual([['Async', undefined]]);
    });

    it('makes a flowlink Source with transport=async a flowlink-async, and sends to it with flowlink-async', () => {
      const queued = flow(6, 'Order queue', chain(6, [callFlowSource(60, 'transport=async'), fileSink(61)]));

      const flows = doneFlows(drawOn([check, queued], { from: 3, wayOutId: 30, to: 6 }));

      expect(stepIn(flowIn(flows, 6), 60)).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async' });
      expect(newStepsOf(flowIn(flows, 3))[0]).toMatchObject({
        componentType: 'flowlink-async',
        options: 'transport=async&targetFlowId=6&exchangePattern=InOnly',
      });
      expect(channelsFrom(flows, 3).map(c => [c.kind, c.problem])).toEqual([['Async', undefined]]);
    });

    it('replaces the untouched starter Source by a Sync Call Flow Source without asking', () => {
      const starter = step(60, 'SOURCE', 'once', { uri: 'hello', options: 'body=Hello world' });
      const fresh = flow(6, 'New flow', chain(6, [starter, step(61, 'SINK', 'log', { uri: 'hello', options: 'showBody=true' })]));

      const flows = doneFlows(drawOn([check, fresh], { from: 3, wayOutId: 30, to: 6 }));
      const source = stepIn(flowIn(flows, 6), 60);

      expect(source).toMatchObject({ stepType: 'SOURCE', componentType: 'flowlink', options: 'transport=sync' });
      expect(source.uri).toBeUndefined();
      expect(stepIn(flowIn(flows, 6), 61)).toMatchObject({ componentType: 'log', uri: 'hello' });
      expectComplete(flowIn(flows, 6));
      expect(channelsFrom(flows, 3).map(c => [c.to, c.kind, c.problem])).toEqual([[6, 'Sync', undefined]]);
    });

    it('asks before replacing any other Source, and replaces it with nothing of its own left after a yes', () => {
      const files = step(60, 'SOURCE', 'file', { name: 'Read orders', uri: 'orders', options: 'delete=true', connectionId: 3 });
      const reader = flow(6, 'Order files', chain(6, [files, fileSink(61)]));
      const changedStarter = flow(
        8,
        'Greeting',
        chain(8, [step(80, 'SOURCE', 'once', { uri: 'hello', options: 'body=Hi' }), fileSink(81)]),
      );

      const replaces = (receiver: string, component: string) => ({
        outcome: 'question',
        question: `${receiver} receives from ${component}. Drawing this Channel replaces its Source by one that receives from Flows, and what that Source was set to is lost.`,
      });
      expect(drawOn([check, reader], { from: 3, wayOutId: 30, to: 6 })).toEqual(replaces('Order files', 'file'));
      expect(drawOn([check, changedStarter], { from: 3, wayOutId: 30, to: 8 })).toEqual(replaces('Greeting', 'once'));

      const flows = doneFlows(drawOn([check, reader], { from: 3, wayOutId: 30, to: 6, confirmed: true }));
      const source = stepIn(flowIn(flows, 6), 60);

      expect(source).toMatchObject({ stepType: 'SOURCE', componentType: 'flowlink', options: 'transport=sync' });
      expect([source.name, source.uri, source.connectionId]).toEqual([undefined, undefined, undefined]);
      expect(channelsFrom(flows, 3).map(c => [c.to, c.kind, c.problem])).toEqual([[6, 'Sync', undefined]]);
    });

    it('draws to a Flow of any kind whose Source needs no change', () => {
      const script = flow(6, 'Order script', [callFlowSource(60, 'transport=sync'), step(61, 'SCRIPT', 'groovy')], {
        editorType: 'script',
      });

      const flows = doneFlows(drawOn([check, script], { from: 3, wayOutId: 30, to: 6 }));

      expect(flowIn(flows, 6)).toBe(script);
      expect(channelsFrom(flows, 3).map(c => [c.to, c.kind, c.problem])).toEqual([[6, 'Sync', undefined]]);
    });

    it('makes a flowlink-async Source with transport=sync a flowlink, as the Sync endpoint takes no queue settings', () => {
      const lookup = flow(6, 'Order lookup', chain(6, [callFlowSource(60, 'transport=sync', 'flowlink-async'), fileSink(61)]));

      const flows = doneFlows(drawOn([check, lookup], { from: 3, wayOutId: 30, to: 6 }));

      expect(stepIn(flowIn(flows, 6), 60)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
      expect(newStepsOf(flowIn(flows, 3))[0]).toMatchObject(SYNC_SINK(6));
      expectComplete(flowIn(flows, 6));
      expect(channelsFrom(flows, 3).map(c => [c.kind, c.problem])).toEqual([['Sync', undefined]]);
    });
  });

  describe('to a Queue or Topic receiver', () => {
    it.each([
      ['Queue', orderQueue, QUEUE_SINK(6), {}],
      ['Topic', topicAudit, TOPIC_SINK, { topic: 'orders' }],
    ])('ends an Open end in a %s Sink on the Broker of the receiver, leaving the receiver as it is', (kind, receiver, sinkForm, topic) => {
      const flows = doneFlows(drawOn([check, receiver], { from: 3, wayOutId: 30, to: receiver.id! }));
      const sender = flowIn(flows, 3);
      const [sink] = newStepsOf(sender);

      expect(newStepsOf(sender)).toEqual([expect.objectContaining(sinkForm)]);
      expect(flowIn(flows, receiver.id!)).toBe(receiver);
      expectComplete(sender);
      expect(problems(loadFlowGraph(sender))).toEqual([]);
      expect(channelsFrom(flows, 3)).toEqual([
        { from: 3, to: receiver.id, kind, reply: false, fromStepId: sink.id, wayOutId: sink.id, ...topic },
      ]);
    });

    it('sends to a queue-async receiver with a queue Sink, as it listens on the same queue', () => {
      const flows = doneFlows(drawOn([check, orderBacklog], { from: 3, wayOutId: 30, to: 7 }));

      expect(newStepsOf(flowIn(flows, 3))).toEqual([expect.objectContaining(QUEUE_SINK(7))]);
      expect(flowIn(flows, 7)).toBe(orderBacklog);
      expect(channelsFrom(flows, 3).map(c => [c.to, c.kind, c.problem])).toEqual([[7, 'Queue', undefined]]);
    });

    it('puts a fan-out in front of a Sink for a Queue, then adds a Topic Branch next to it', () => {
      const first = doneFlows(drawOn([intake, orderQueue, topicAudit], { from: 1, wayOutId: 11, to: 6 }));
      const [wayOut] = waysOutOf(first, 1);
      const flows = doneFlows(drawOn(first, { from: 1, wayOutId: wayOut.id, to: 8 }));
      const sender = flowIn(flows, 1);

      expect(newStepsOf(sender)).toEqual([
        expect.objectContaining({ stepType: 'ROUTER', componentType: 'link' }),
        expect.objectContaining(QUEUE_SINK(6)),
        expect.objectContaining(TOPIC_SINK),
      ]);
      expect(stepIn(sender, 11)).toMatchObject({ componentType: 'file', uri: 'out' });
      expectComplete(sender);
      expect(channelsFrom(flows, 1).map(c => [c.to, c.kind, c.topic, c.wayOutId, c.problem])).toEqual([
        [6, 'Queue', undefined, wayOut.id, undefined],
        [8, 'Topic', 'orders', wayOut.id, undefined],
      ]);
      expect([flowIn(flows, 6), flowIn(flows, 8)]).toEqual([orderQueue, topicAudit]);
    });

    describe('to a Topic other Flows listen to as well', () => {
      it('asks first, naming every other listener', () => {
        expect(drawOn([check, topicAudit, orderReport, orderArchive], { from: 3, wayOutId: 30, to: 8 })).toEqual({
          outcome: 'question',
          question:
            'Order report and Order archive listen to Topic orders too, so they also receive every message Order check sends there.',
        });
        expect(drawOn([check, topicAudit, orderReport], { from: 3, wayOutId: 30, to: 8 })).toEqual({
          outcome: 'question',
          question: 'Order report listens to Topic orders too, so it also receives every message Order check sends there.',
        });
      });

      it('draws after a yes, and every listener then receives from the sender', () => {
        const flows = doneFlows(drawOn([check, topicAudit, orderReport, orderArchive], { from: 3, wayOutId: 30, to: 8, confirmed: true }));

        expect(newStepsOf(flowIn(flows, 3))).toEqual([expect.objectContaining(TOPIC_SINK)]);
        expect(channelsFrom(flows, 3).map(c => [c.to, c.kind, c.problem])).toEqual([
          [8, 'Topic', undefined],
          [9, 'Topic', undefined],
          [10, 'Topic', undefined],
        ]);
      });

      it('refuses a draw that would be refused without asking first', () => {
        const unconnected = flow(8, 'Topic audit', chain(8, [topicSource(80, 'topic:orders', { connectionId: undefined }), fileSink(81)]));

        expect(drawOn([check, unconnected, orderReport], { from: 3, wayOutId: 30, to: 8 }).outcome).toBe('refused');
      });
    });

    describe('refused', () => {
      const relay = flow(11, 'Order relay', chain(11, [topicSource(110)]));
      const publisher = flow(12, 'Order publisher', chain(12, [timer(120), topicSink(121)]));
      const forwarder = flow(13, 'Order forwarder', chain(13, [timer(130), queueSink(131, 6)]));
      const refusal = (flows: IFlow[], draw: ChannelDraw, handlers: Record<number, IApiHandler> = {}): string | undefined =>
        reasonOf(drawOn(flows, draw, handlers));

      it('a Topic without a name', () => {
        for (const uri of ['topic:', 'topic:  ']) {
          const nameless = flow(8, 'Topic audit', chain(8, [topicSource(80, uri), fileSink(81)]));
          expect(refusal([check, nameless], { from: 3, wayOutId: 30, to: 8 })).toBe(
            'Topic audit listens to a Topic without a name: give its Source a Topic name in the Flow editor first.',
          );
        }
      });

      it('a sender that listens to the Topic itself', () => {
        expect(refusal([relay, topicAudit, orderReport], { from: 11, wayOutId: 110, to: 8 })).toBe(
          'Order relay listens to Topic orders itself, so every message it sends there would come back to it.',
        );
      });

      it('the same Channel twice, by Topic and by Queue', () => {
        expect(refusal([publisher, topicAudit, orderReport], { from: 12, wayOutId: 121, to: 9 })).toBe(
          'Order publisher already hands over to Order report by this way out.',
        );
        expect(refusal([forwarder, orderQueue], { from: 13, wayOutId: 131, to: 6 })).toBe(
          'Order forwarder already hands over to Order queue by this way out.',
        );
      });

      it('a sender whose Links had to be repaired, such as an old Script Flow, or whose end answers a request', () => {
        const script = flow(14, 'Order script', [step(140, 'SOURCE', 'file', { uri: 'in' }), step(141, 'SCRIPT', 'groovy')], {
          editorType: 'script',
        });
        const answering = flow(
          15,
          'Create order',
          chain(15, [step(150, 'SOURCE', 'rest'), step(151, 'SINK', 'setmessage', { options: 'status=200' })]),
        );

        expect(refusal([script, topicAudit], { from: 14, wayOutId: 141, to: 8 })).toBe(
          "Order script can't send to Topic audit: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
        );
        expect(refusal([answering, orderQueue], { from: 15, wayOutId: 151, to: 6 }, { 15: handler })).toBe(
          'Create order answers a request at this end, so it waits for the answer of Order queue before its Response: on the canvas a Flow waits for an answer over Sync or Async only, and Order queue receives Queue messages.',
        );
      });
    });
  });

  describe('from a Handler Flow', () => {
    const response = (id: number): IStep => step(id, 'SINK', 'setmessage', { options: 'status=200' });
    const answering = flow(8, 'Create order', chain(8, [step(80, 'SOURCE', 'rest'), response(81)]));
    const unfinished = flow(9, 'Update order', chain(9, [step(90, 'SOURCE', 'rest')]));
    const tapping = flow(10, 'Delete order', [
      step(100, 'SOURCE', 'rest', { links: [outbound('10-101')] }),
      step(101, 'ROUTER', 'wiretap', { links: [inbound('10-101'), outbound('10-102', { rule: 'wiretap' }), outbound('10-103')] }),
      { ...fileSink(102, 'audit'), links: [inbound('10-102')] },
      { ...response(103), links: [inbound('10-103')] },
    ]);
    const handlers = { 8: handler, 9: { ...handler, method: 'PUT' }, 10: { ...handler, method: 'DELETE' } };
    const flows = [answering, unfinished, tapping, store, audit];
    const channelsOf = (result: IFlow[]): Channel[] => loadIntegrationGraph(1, result, handlers).channels.filter(c => c.from === 8);

    it.each([
      ['Sync', store, 'flowlink', 'transport=sync&targetFlowId=2&exchangePattern=InOut'],
      ['Async', audit, 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOut'],
    ])('calls a %s receiver from its Response by a Call Flow before it that waits for the answer', (kind, receiver, component, options) => {
      const result = doneFlows(drawOn(flows, { from: 8, wayOutId: 81, to: receiver.id! }, handlers));
      const sender = flowIn(result, 8);
      const [call] = newStepsOf(sender);

      expect(sender.steps!.map(s => [s.id, s.stepType, s.componentType, s.options])).toEqual([
        [80, 'SOURCE', 'rest', undefined],
        [81, 'SINK', 'setmessage', 'status=200'],
        [call.id, 'ACTION', component, options],
      ]);
      expect(sender.steps!.map(s => [s.id, s.links!.map(l => [l.name, l.bound])])).toEqual([
        [80, [[`8-${call.id}`, 'out']]],
        [81, [['8-81', 'in']]],
        [
          call.id,
          [
            [`8-${call.id}`, 'in'],
            ['8-81', 'out'],
          ],
        ],
      ]);
      expect(isDraft(loadFlowGraph(sender, handlers[8]))).toBe(false);
      expect(flowIn(result, receiver.id!)).toBe(receiver);
      expect(channelsOf(result).map(c => [c.to, c.kind, c.reply, c.fromStepId, c.wayOutId])).toEqual([
        [receiver.id, kind, true, call.id, undefined],
      ]);
    });

    it('asks first to replace a receiver Source that takes nothing from Flows, and calls it Sync after a yes', () => {
      const reader = flow(6, 'Order files', chain(6, [step(60, 'SOURCE', 'file', { uri: 'orders' }), fileSink(61)]));

      expect(drawOn([answering, reader], { from: 8, wayOutId: 81, to: 6 }, handlers)).toEqual({
        outcome: 'question',
        question:
          'Order files receives from file. Drawing this Channel replaces its Source by one that receives from Flows, and what that Source was set to is lost.',
      });
      const result = doneFlows(drawOn([answering, reader], { from: 8, wayOutId: 81, to: 6, confirmed: true }, handlers));
      expect(newStepsOf(flowIn(result, 8)).map(s => [s.componentType, s.options])).toEqual([
        ['flowlink', 'transport=sync&targetFlowId=6&exchangePattern=InOut'],
      ]);
      expect(stepIn(flowIn(result, 6), 60)).toEqual(expect.objectContaining({ componentType: 'flowlink', options: 'transport=sync' }));
    });

    it('refuses a Queue or Topic receiver, which gives no answer on the canvas', () => {
      const news = flow(11, 'Order news', chain(11, [topicSource(110), fileSink(111)]));
      const waits = (to: string, kind: string) =>
        `Create order answers a request at this end, so it waits for the answer of ${to} before its Response: on the canvas a Flow waits for an answer over Sync or Async only, and ${to} receives ${kind} messages.`;

      expect(reasonOf(drawOn([...flows, orderQueue], { from: 8, wayOutId: 81, to: 6 }, handlers))).toBe(waits('Order queue', 'Queue'));
      expect(reasonOf(drawOn([...flows, news], { from: 8, wayOutId: 81, to: 11 }, handlers))).toBe(waits('Order news', 'Topic'));
    });

    it('refuses calling the same Flow twice before the Response, but calls another one after the first', () => {
      const once = doneFlows(drawOn(flows, { from: 8, wayOutId: 81, to: 2 }, handlers));

      expect(reasonOf(drawOn(once, { from: 8, wayOutId: 81, to: 2 }, handlers))).toBe(
        'Create order already calls Order store before this Response.',
      );
      const twice = doneFlows(drawOn(once, { from: 8, wayOutId: 81, to: 4 }, handlers));
      expect(channelsOf(twice).map(c => [c.to, c.reply])).toEqual([
        [2, true],
        [4, true],
      ]);
    });

    it('refuses an end that answers the request without a Response, so the Handler Flow does not become a Draft', () => {
      expect(reasonOf(drawOn(flows, { from: 9, wayOutId: 90, to: 2 }, handlers))).toBe(
        "Update order answers a request at this end, so it can't hand the message over there. Call Order store from a Step before the Response, in the Flow editor.",
      );
    });

    it('deletes the Channel by taking the Call Flow out, so the Handler Flow reads as before', () => {
      const drawn = doneFlows(drawOn(flows, { from: 8, wayOutId: 81, to: 2 }, handlers));
      const [channel] = channelsOf(drawn);

      const result = doneFlows(deleteOn(drawn, channel, handlers));

      expect(design(flowIn(result, 8))).toEqual(design(answering));
      expect(flowIn(result, 8).steps!.every(s => s.id! > 0)).toBe(true);
      expect(channelsOf(result)).toEqual([]);
    });

    it('draws from an end that does not answer the request, such as the Branch of a wiretap Router', () => {
      expect(isDraft(loadFlowGraph(tapping, handlers[10]))).toBe(false);

      const result = doneFlows(drawOn(flows, { from: 10, wayOutId: 102, to: 2 }, handlers));
      const sender = flowIn(result, 10);

      expect(newStepsOf(sender).map(s => s.componentType)).toEqual(['link', 'flowlink']);
      expect(isDraft(loadFlowGraph(sender, handlers[10]))).toBe(false);
      expect(loadIntegrationGraph(1, result, handlers).channels.map(c => [c.from, c.to, c.wayOut])).toEqual([[10, 2, 'wiretap']]);
    });
  });

  describe('refused', () => {
    const queueStore = flow(6, 'Order queue', chain(6, [step(60, 'SOURCE', 'queue'), fileSink(61)]));
    const topicAudit = flow(7, 'Topic audit', chain(7, [step(70, 'SOURCE', 'activemq', { uri: 'topic:orders' }), fileSink(71)]));
    const createOrder = flow(8, 'Create order', chain(8, [step(80, 'SOURCE', 'rest'), step(81, 'SINK', 'setmessage')]));
    const script = flow(9, 'Order script', [step(90, 'SOURCE', 'file', { uri: 'in' }), step(91, 'SCRIPT', 'groovy')], {
      editorType: 'script',
    });
    const route = flow(12, 'Order route', [step(120, 'ROUTE', 'route')], { editorType: 'route' });
    const oldImport = flow(13, 'Old import', [step(130, 'SOURCE', 'timer', { links: [outbound('13-131')] }), step(131, 'TO', 'file')]);
    const unlinked = flow(14, 'Unlinked', [timer(140), fileSink(141)]);
    const plainScript = flow(15, 'Script lookup', [callFlowSource(150), step(151, 'SCRIPT', 'groovy')], { editorType: 'script' });
    const unlinkedFiles = flow(16, 'Unlinked files', [step(160, 'SOURCE', 'file', { uri: 'in' }), fileSink(161)]);
    const sending = flow(17, 'Order router', [
      step(170, 'SOURCE', 'timer', { links: [outbound('17-171')] }),
      step(171, 'ROUTER', 'if', { links: [inbound('17-171'), outbound('17-172', { rule: 'if', expression: 'x' }), outbound('17-173')] }),
      { ...callFlowSink(172, 2), links: [inbound('17-172')] },
      { ...fileSink(173), links: [inbound('17-173')] },
    ]);
    const all = [
      intake,
      store,
      check,
      queueStore,
      topicAudit,
      createOrder,
      script,
      route,
      oldImport,
      unlinked,
      plainScript,
      unlinkedFiles,
      sending,
    ];
    const refusal = (draw: ChannelDraw): string | undefined => reasonOf(drawOn(all, draw, { 8: handler }));

    it('a Flow to itself', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 1 })).toBe("Order intake can't send to itself.");
    });

    it('an unknown Flow or way out', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 99 })).toBe('There is no Flow 99.');
      expect(refusal({ from: 98, wayOutId: 11, to: 2 })).toBe('There is no Flow 98.');
      expect(refusal({ from: 1, wayOutId: 10, to: 2 })).toBe('Order intake has no such way out.');
      expect(refusal({ from: 1, wayOutId: 21, to: 2 })).toBe('Order intake has no such way out.');
    });

    it('the same Channel twice, while another way out of the same Flow may hand over to that Flow', () => {
      expect(refusal({ from: 17, wayOutId: 172, to: 2 })).toBe('Order router already hands over to Order store by this way out.');
      expect(drawOn(all, { from: 17, wayOutId: 173, to: 2 }).outcome).toBe('done');
    });

    it('a Handler Flow as receiver', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 8 })).toBe(
        'Create order is the Handler Flow of POST /orders: it receives from its Operation, not from Flows.',
      );
    });

    it('a Queue or Topic receiver without a Connection to a Broker', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 6 })).toBe(
        'Order queue has no Connection to a Broker yet: choose one for its Source in the Flow editor first.',
      );
      expect(refusal({ from: 1, wayOutId: 11, to: 7 })).toBe(
        'Topic audit has no Connection to a Broker yet: choose one for its Source in the Flow editor first.',
      );
    });

    it('a Camel route Flow whose Routes receive nothing from Flows', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 12 })).toBe(
        'Order route receives nothing from other Flows. Add this <from> to it in its editor first, then draw the Channel again.',
      );
    });

    it('a sender that the Flow designer cannot edit, or whose Links had to be repaired, such as an old Script Flow', () => {
      expect(refusal({ from: 9, wayOutId: 91, to: 2 })).toBe(
        "Order script can't send to Order store: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      expect(refusal({ from: 13, wayOutId: 130, to: 2 })).toBe(
        "Old import can't send to Order store: the Flow designer can't edit Old import. This Flow uses Step types the designer can't edit: TO.",
      );
      expect(refusal({ from: 14, wayOutId: 141, to: 2 })).toBe(
        "Unlinked can't send to Order store: the Links of Unlinked don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
    });

    it('a receiver whose Source would change and whose Links had to be repaired, such as an old Script Flow, before asking', () => {
      expect(refusal({ from: 1, wayOutId: 11, to: 15 })).toBe(
        "The Source of Script lookup can't be changed to take messages from Flows: the Links of Script lookup don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      expect(refusal({ from: 1, wayOutId: 11, to: 9 })).toBe(
        "The Source of Order script can't be changed to take messages from Flows: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      expect(refusal({ from: 1, wayOutId: 11, to: 16 })).toBe(
        "The Source of Unlinked files can't be changed to take messages from Flows: the Links of Unlinked files don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
    });
  });

  describe('from a Sink whose Component is still to be chosen', () => {
    const BIG = { rule: 'big', language: 'simple', expression: '${body.size} > 5' };

    it('makes that Sink the hand-over, without a fan-out in front of it', () => {
      const unfinished = routing(5, 'Order router', 'content', [[fileSink(52)], [unchosenSink(53), BIG]]);
      expect(isDraft(loadFlowGraph(unfinished))).toBe(true);

      const flows = doneFlows(drawOn([unfinished, store], { from: 5, wayOutId: 53, to: 2 }));
      const sender = flowIn(flows, 5);

      expect(newStepsOf(sender)).toEqual([]);
      expect(stepIn(sender, 53)).toMatchObject(SYNC_SINK(2));
      expect(loadFlowGraph(sender).links.find(l => l.to === 'step-53')).toMatchObject(BIG);
      expect(isDraft(loadFlowGraph(sender))).toBe(false);
      expect(channelsFrom(flows, 5)).toEqual([{ from: 5, to: 2, kind: 'Sync', reply: false, fromStepId: 53, wayOutId: 53, wayOut: 'big' }]);
    });

    it('fills the Sink a deleted Channel left on a Branch of a Router', () => {
      const routed = routing(5, 'Order router', 'content', [[fileSink(52)], [callFlowSink(53, 2), BIG]]);
      const deleted = doneFlows(deleteOn([routed, store, audit], { from: 5, fromStepId: 53, to: 2 }));

      const flows = doneFlows(drawOn(deleted, { from: 5, wayOutId: 53, to: 4 }));
      const sender = flowIn(flows, 5);

      expect(newStepsOf(sender)).toEqual([]);
      expect(stepIn(sender, 53)).toMatchObject({
        componentType: 'flowlink-async',
        options: 'transport=async&targetFlowId=4&exchangePattern=InOnly',
      });
      expect(channelsFrom(flows, 5).map(c => [c.to, c.kind, c.fromStepId, c.problem])).toEqual([[4, 'Async', 53, undefined]]);
    });
  });
});

describe('Deleting a Channel', () => {
  const forward = flow(5, 'Order forward', chain(5, [timer(50), callFlowSink(51, 2)]));
  const mail = flow(6, 'Order mail', chain(6, [timer(60), callFlowSink(61, 2)]));

  const draftOf = (f: IFlow): boolean => isDraft(loadFlowGraph(f));
  const stepIdsOf = (f: IFlow): number[] => f.steps!.map(s => s.id!).sort((a, b) => a - b);

  describe('after a Source or an Action', () => {
    it('takes the Sink away, so the sender has an Open end and is a Draft, and the receiver keeps its Source', () => {
      const flows = doneFlows(deleteOn([forward, store, mail], { from: 5, fromStepId: 51, to: 2 }));
      const sender = flowIn(flows, 5);

      expect(stepIdsOf(sender)).toEqual([50]);
      expect(draftOf(sender)).toBe(true);
      expect(problems(loadFlowGraph(sender)).map(p => p.message)).toEqual(['Add the next Step: the Flow ends in a Sink.']);
      expect(flowIn(flows, 2)).toBe(store);
      expect(flowIn(flows, 6)).toBe(mail);
      expect(channelsFrom(flows, 5)).toEqual([]);
      expect(channelsFrom(flows, 6).map(c => [c.to, c.kind])).toEqual([[2, 'Sync']]);
    });

    it('leaves the Open end after an Action', () => {
      const enriching = flow(5, 'Order forward', chain(5, [timer(50), step(51, 'ACTION', 'setbody'), callFlowSink(52, 2)]));

      const sender = flowIn(doneFlows(deleteOn([enriching, store], { from: 5, fromStepId: 52, to: 2 })), 5);

      expect(stepIdsOf(sender)).toEqual([50, 51]);
      expect(loadFlowGraph(sender).links.map(l => [l.from, l.to])).toEqual([['step-50', 'step-51']]);
      expect(draftOf(sender)).toBe(true);
    });
  });

  describe('on a fan-out', () => {
    it('takes the Branch away from a fan-out of three, keeping the other receivers', () => {
      const fan = routing(5, 'Order fan', 'link', [[callFlowSink(52, 2)], [asyncSink(53, 4)], [fileSink(54)]]);

      const flows = doneFlows(deleteOn([fan, store, audit, mail], { from: 5, fromStepId: 52, to: 2 }));
      const sender = flowIn(flows, 5);

      expect(stepIdsOf(sender)).toEqual([50, 51, 53, 54]);
      expect(draftOf(sender)).toBe(false);
      expect(channelsFrom(flows, 5).map(c => [c.to, c.kind, c.wayOutId])).toEqual([[4, 'Async', 51]]);
      expect(channelsFrom(flows, 6).map(c => [c.to, c.kind])).toEqual([[2, 'Sync']]);
      expect(flowIn(flows, 6)).toBe(mail);
    });

    it('takes a fan-out left with one Branch away too, so that Branch follows the Step before it', () => {
      const fan = routing(5, 'Order fan', 'link', [[callFlowSink(52, 2)], [asyncSink(53, 4)]]);

      const flows = doneFlows(deleteOn([fan, store, audit], { from: 5, fromStepId: 52, to: 2 }));
      const sender = flowIn(flows, 5);

      expect(stepIdsOf(sender)).toEqual([50, 53]);
      expect(loadFlowGraph(sender).links.map(l => [l.from, l.to])).toEqual([['step-50', 'step-53']]);
      expect(draftOf(sender)).toBe(false);
      expect(channelsFrom(flows, 5)).toEqual([{ from: 5, to: 4, kind: 'Async', reply: false, fromStepId: 53, wayOutId: 53 }]);
      expect(waysOutOf(flows, 5)).toEqual([{ id: 53 }]);
    });

    it('takes a fan-out of only this Branch away, leaving an Open end', () => {
      const fan = routing(5, 'Order fan', 'link', [[callFlowSink(52, 2)]]);

      const sender = flowIn(doneFlows(deleteOn([fan, store], { from: 5, fromStepId: 52, to: 2 })), 5);

      expect(stepIdsOf(sender)).toEqual([50]);
      expect(draftOf(sender)).toBe(true);
    });
  });

  describe('on a Branch of any other Router', () => {
    const BIG = { rule: 'big', language: 'simple', expression: '${body.size} > 5' };

    /** The Sink stays, with nothing of its own left, so the Flow is a Draft until that end is chosen. */
    function expectUnchosen(sender: IFlow, id: number): void {
      expect(stepIn(sender, id)).toEqual(expect.objectContaining({ id, stepType: 'SINK' }));
      expect(['componentType', 'uri', 'options', 'name', 'connectionId'].map(field => stepIn(sender, id)[field as keyof IStep])).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
      expect(problems(loadFlowGraph(sender)).map(p => p.message)).toEqual(['Choose a component for this Step.']);
    }

    it('keeps a Branch of a Content router with its Condition', () => {
      const routed = routing(5, 'Order router', 'content', [[fileSink(52)], [{ ...callFlowSink(53, 2), name: 'To store' }, BIG]]);

      const flows = doneFlows(deleteOn([routed, store], { from: 5, fromStepId: 53, to: 2 }));
      const sender = flowIn(flows, 5);

      expectUnchosen(sender, 53);
      expect(stepIdsOf(sender)).toEqual([50, 51, 52, 53]);
      expect(loadFlowGraph(sender).links.find(l => l.to === 'step-53')).toMatchObject(BIG);
      expect(channelsFrom(flows, 5)).toEqual([]);
      expect(flowIn(flows, 2)).toBe(store);
    });

    it('keeps the Default branch', () => {
      const routed = routing(5, 'Order router', 'content', [[callFlowSink(52, 2)], [fileSink(53), BIG]]);

      const sender = flowIn(doneFlows(deleteOn([routed, store], { from: 5, fromStepId: 52, to: 2 })), 5);

      expectUnchosen(sender, 52);
      expect(loadFlowGraph(sender).links.find(l => l.to === 'step-52')!.rule).toBeUndefined();
    });

    it('keeps the wiretap Branch', () => {
      const tapping = routing(5, 'Order tap', 'wiretap', [[callFlowSink(52, 2), { rule: 'wiretap' }], [fileSink(53)]]);

      const sender = flowIn(doneFlows(deleteOn([tapping, store], { from: 5, fromStepId: 52, to: 2 })), 5);

      expectUnchosen(sender, 52);
      expect(loadFlowGraph(sender).links.find(l => l.to === 'step-52')!.rule).toBe('wiretap');
    });
  });

  describe('on the Broker', () => {
    it('takes a Queue Sink away, leaving an Open end after the Source, and the receiver keeps its Source', () => {
      const queued = flow(5, 'Order forward', chain(5, [timer(50), queueSink(51, 6)]));

      const flows = doneFlows(deleteOn([queued, orderQueue], { from: 5, fromStepId: 51, to: 6 }));
      const sender = flowIn(flows, 5);

      expect(stepIdsOf(sender)).toEqual([50]);
      expect(draftOf(sender)).toBe(true);
      expect(flowIn(flows, 6)).toBe(orderQueue);
      expect(channelsFrom(flows, 5)).toEqual([]);
    });

    it('takes a Topic Sink away without asking when only the receiver listens, leaving an Open end after an Action', () => {
      const published = flow(5, 'Order forward', chain(5, [timer(50), step(51, 'ACTION', 'setbody'), topicSink(52)]));

      const flows = doneFlows(deleteOn([published, topicAudit], { from: 5, fromStepId: 52, to: 8 }));
      const sender = flowIn(flows, 5);

      expect(stepIdsOf(sender)).toEqual([50, 51]);
      expect(draftOf(sender)).toBe(true);
      expect(flowIn(flows, 8)).toBe(topicAudit);
    });

    it('takes a Queue and then a Topic Branch away from a fan-out, keeping the other Branches', () => {
      const fan = routing(5, 'Order fan', 'link', [[queueSink(52, 6)], [topicSink(53)], [fileSink(54)]]);

      const withoutQueue = doneFlows(deleteOn([fan, orderQueue, topicAudit], { from: 5, fromStepId: 52, to: 6 }));
      expect(stepIdsOf(flowIn(withoutQueue, 5))).toEqual([50, 51, 53, 54]);
      expect(channelsFrom(withoutQueue, 5).map(c => [c.to, c.kind, c.wayOutId])).toEqual([[8, 'Topic', 51]]);

      const withoutTopic = doneFlows(deleteOn(withoutQueue, { from: 5, fromStepId: 53, to: 8 }));
      expect(stepIdsOf(flowIn(withoutTopic, 5))).toEqual([50, 54]);
      expect(draftOf(flowIn(withoutTopic, 5))).toBe(false);
      expect(channelsFrom(withoutTopic, 5)).toEqual([]);
    });

    describe('to a Topic other Flows listen to as well', () => {
      const published = flow(5, 'Order forward', chain(5, [timer(50), topicSink(51)]));

      it('asks first, naming every other listener', () => {
        expect(deleteOn([published, topicAudit, orderReport, orderArchive], { from: 5, fromStepId: 51, to: 8 })).toEqual({
          outcome: 'question',
          question:
            'Deleting this Channel takes away the Step of Order forward that sends to Topic orders, so Order report and Order archive, which listen to it too, stop receiving those messages as well.',
        });
        expect(deleteOn([published, topicAudit, orderReport], { from: 5, fromStepId: 51, to: 9 })).toEqual({
          outcome: 'question',
          question:
            'Deleting this Channel takes away the Step of Order forward that sends to Topic orders, so Topic audit, which listens to it too, stops receiving those messages as well.',
        });
      });

      it('deletes after a yes, so no listener receives from that Step any more', () => {
        const flows = doneFlows(
          deleteOn([published, topicAudit, orderReport, orderArchive], { from: 5, fromStepId: 51, to: 8, confirmed: true }),
        );

        expect(stepIdsOf(flowIn(flows, 5))).toEqual([50]);
        expect(channelsFrom(flows, 5)).toEqual([]);
        expect([flowIn(flows, 8), flowIn(flows, 9), flowIn(flows, 10)]).toEqual([topicAudit, orderReport, orderArchive]);
      });
    });
  });

  describe('from a Call Flow Step that waits for the answer', () => {
    it('takes the Step out and links the Step before it to the one after it', () => {
      const lookup = flow(
        10,
        'Order lookup',
        chain(10, [
          timer(100),
          step(101, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' }),
          fileSink(102),
        ]),
      );

      const flows = doneFlows(deleteOn([lookup, store], { from: 10, fromStepId: 101, to: 2 }));

      expect(design(flowIn(flows, 10))).toEqual(design(flow(10, 'Order lookup', chain(10, [timer(100), fileSink(102)]))));
      expect(flowIn(flows, 2)).toBe(store);
    });
  });

  describe('drawn and not saved yet', () => {
    const fanning = routing(5, 'Order fan', 'link', [[callFlowSink(52, 2)], [fileSink(53)]]);

    it.each([
      ['an Open end', check, 30, 2],
      ['a Sink', intake, 11, 2],
      ['a fan-out', fanning, 51, 4],
    ])('reads as before after drawing from %s and deleting that Channel', (_, original, wayOutId, to) => {
      const drawn = doneFlows(drawOn([original, store, audit], { from: original.id!, wayOutId, to }));
      const channel = channelsFrom(drawn, original.id!).find(c => c.to === to)!;
      expect(channel.fromStepId).toBeLessThan(0);

      const flows = doneFlows(deleteOn(drawn, channel));
      const sender = flowIn(flows, original.id!);

      expect(sender).not.toBe(original);
      expect(design(sender)).toEqual(design(original));
      expect(sender.steps!.every(s => s.id! > 0)).toBe(true);
      expect(flowIn(flows, 2)).toBe(store);
    });
  });

  describe('refused', () => {
    const queueAsker = flow(
      14,
      'Order queue asker',
      chain(14, [
        timer(140),
        step(141, 'ACTION', 'queue', { options: 'targetQueueId=6&exchangePattern=InOut', connectionId: 9 }),
        fileSink(142),
      ]),
    );
    const topicTeller = flow(15, 'Order topic teller', chain(15, [timer(150), topicSink(151, 'ACTION'), fileSink(152)]));
    const lookup = flow(
      10,
      'Order lookup',
      chain(10, [
        timer(100),
        step(101, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' }),
        fileSink(102),
      ]),
    );
    const script = flow(
      11,
      'Order script',
      [step(110, 'SOURCE', 'file', { uri: 'in' }), step(111, 'SCRIPT', 'groovy'), callFlowSink(112, 2)],
      {
        editorType: 'script',
      },
    );
    const oldImport = flow(12, 'Old import', [
      step(120, 'SOURCE', 'timer', { links: [outbound('12-121')] }),
      step(121, 'TO', 'file', { links: [inbound('12-121')] }),
      callFlowSink(122, 2),
    ]);
    const unlinked = flow(13, 'Unlinked', [timer(130), callFlowSink(131, 2)]);
    const route = flow(19, 'Order route', [step(190, 'ROUTE', '', { routeId: 1 })], { editorType: 'route' });
    const all = [forward, store, orderQueue, topicAudit, queueAsker, topicTeller, lookup, script, oldImport, unlinked, audit, route];
    const refusal = (channel: ChannelDelete): string | undefined => reasonOf(deleteOn(all, channel));

    it('an unknown Flow or Channel', () => {
      expect(refusal({ from: 98, fromStepId: 51, to: 2 })).toBe('There is no Flow 98.');
      expect(refusal({ from: 5, fromStepId: 51, to: 99 })).toBe('There is no Flow 99.');
      expect(refusal({ from: 5, fromStepId: 50, to: 2 })).toBe('That Step of Order forward does not hand over to Order store.');
      expect(refusal({ from: 5, fromStepId: 51, to: 4 })).toBe('That Step of Order forward does not hand over to Order audit.');
    });

    it('a Channel sent by a queue Step, or a Call Flow Step without a next Step, that waits for the answer', () => {
      const asking = flow(16, 'Order ask', chain(16, [timer(160), step(161, 'ACTION', 'flowlink', { options: lookup.steps![1].options })]));

      expect(reasonOf(deleteOn([...all, asking], { from: 16, fromStepId: 161, to: 2 }))).toBe(
        'Order ask waits for the answer of Order store and goes on with it, so that Step is deleted in the Flow editor.',
      );
      expect(refusal({ from: 14, fromStepId: 141, to: 6 })).toBe(
        'Order queue asker waits for the answer of Order queue and goes on with it, so that Step is deleted in the Flow editor.',
      );
    });

    it('a Channel sent to a Topic by a Step in the middle of the Flow', () => {
      expect(refusal({ from: 15, fromStepId: 151, to: 8 })).toBe(
        'Order topic teller hands over to Topic audit from a Step in the middle of the Flow, so that Step is deleted in the Flow editor.',
      );
    });

    it('a sender the Flow designer cannot edit', () => {
      expect(refusal({ from: 11, fromStepId: 112, to: 2 })).toBe(
        "The Channel from Order script to Order store can't be deleted: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      expect(refusal({ from: 12, fromStepId: 122, to: 2 })).toBe(
        "The Channel from Old import to Order store can't be deleted: the Flow designer can't edit Old import. This Flow uses Step types the designer can't edit: TO.",
      );
      expect(refusal({ from: 13, fromStepId: 131, to: 2 })).toBe(
        "The Channel from Unlinked to Order store can't be deleted: the Links of Unlinked don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      // A Camel route's Channel, read from its Routes, leaves by its Route Step.
      expect(refusal({ from: 19, fromStepId: 190, to: 2 })).toBe(
        "The Channel from Order route to Order store can't be deleted: Order route is not a Visual Flow, so it is changed in its own editor.",
      );
    });
  });
});

describe('Deleting a Flow', () => {
  const forward = flow(5, 'Order forward', chain(5, [timer(50), callFlowSink(51, 2)]));
  /** In another Integration, so it is drawn on this canvas as it sends to Order store. */
  const mail = flow(6, 'Order mail', chain(6, [timer(60), callFlowSink(61, 2)]), { integrationId: 2 });
  const published = flow(5, 'Order forward', chain(5, [timer(50), topicSink(51)]));

  const deleteFlowOn = (flows: IFlow[], flowId: number, handlers: Record<number, IApiHandler> = {}, routes = new Map<number, string>()) =>
    editOn(flows, given => deleteFlow(given, handlers, 1, flowId, routes));
  const stepIdsOf = (f: IFlow): number[] => f.steps!.map(s => s.id!);
  const flowIds = (flows: IFlow[]): number[] => flows.map(f => f.id!);

  it('takes a Flow without Channels away, leaving every other Flow as it was', () => {
    expect(doneFlows(deleteFlowOn([intake, check, store], 3))).toEqual([intake, store]);
  });

  it('takes its own Steps with it, and a Flow it sends to keeps its Source', () => {
    const flows = doneFlows(deleteFlowOn([forward, store], 5));

    expect(flows).toHaveLength(1);
    expect(flows[0]).toBe(store);
  });

  it("takes every Sync sender's hand-over away, also of a sender in another Integration", () => {
    const flows = doneFlows(deleteFlowOn([forward, store, mail, intake], 2));

    expect(flowIds(flows)).toEqual([5, 6, 1]);
    expect([stepIdsOf(flowIn(flows, 5)), stepIdsOf(flowIn(flows, 6))]).toEqual([[50], [60]]);
    expect(flowIn(flows, 1)).toBe(intake);
  });

  it("takes an Async sender's and a Queue sender's hand-over away", () => {
    const toAudit = flow(11, 'Order async', chain(11, [timer(110), asyncSink(111, 4)]));
    const queued = flow(12, 'Order queued', chain(12, [timer(120), queueSink(121, 6)]));

    const withoutAudit = doneFlows(deleteFlowOn([toAudit, audit], 4));
    const withoutQueue = doneFlows(deleteFlowOn([queued, orderQueue], 6));

    expect([flowIds(withoutAudit), stepIdsOf(flowIn(withoutAudit, 11))]).toEqual([[11], [110]]);
    expect([flowIds(withoutQueue), stepIdsOf(flowIn(withoutQueue, 12))]).toEqual([[12], [120]]);
  });

  it('leaves a Topic sender its Step while another Flow listens to that Topic, without asking', () => {
    const flows = doneFlows(deleteFlowOn([published, topicAudit, orderReport], 8));

    expect(flows).toEqual([published, orderReport]);
    expect(channelsFrom(flows, 5).map(c => c.to)).toEqual([9]);
  });

  it('takes a Topic sender its Step when no other Flow listens to that Topic', () => {
    const flows = doneFlows(deleteFlowOn([published, topicAudit], 8));

    expect([flowIds(flows), stepIdsOf(flowIn(flows, 5))]).toEqual([[5], [50]]);
  });

  describe('refused', () => {
    const lookup = flow(4, 'Order lookup', chain(4, [callFlowSource(40), fileSink(41)]), { integrationId: 2 });
    const handlerFlow = flow(20, 'Create order', chain(20, [step(200, 'SOURCE', 'rest'), fileSink(201)]));
    const route = flow(12, 'Order route', [step(120, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' });
    const routes = new Map([
      [100, '<routes xmlns="http://camel.apache.org/schema/spring"><route><from uri="timer:tick"/><to uri="sync:2"/></route></routes>'],
    ]);

    it('for an unknown Flow', () => {
      expect(reasonOf(deleteFlowOn([intake], 99))).toBe('There is no Flow 99.');
    });

    it('for a Flow of another Integration', () => {
      expect(reasonOf(deleteFlowOn([intake, lookup], 4))).toBe(
        "Order lookup belongs to another Integration, so it is deleted on that Integration's canvas.",
      );
    });

    it("for an API's Handler Flow", () => {
      expect(reasonOf(deleteFlowOn([handlerFlow], 20, { 20: handler }))).toBe(
        'Create order handles POST /orders of the API Orders, so it goes when that Operation is deleted in the API Designer.',
      );
    });

    it('for a Flow a Camel route sends to, with the Endpoint to remove from the route', () => {
      expect(reasonOf(deleteFlowOn([forward, store, route], 2, {}, routes))).toBe(
        'Order store can\'t be deleted while Order route sends to it. Remove <to uri="sync:2"/> from Order route in its editor.',
      );
    });
  });
});

describe('Changing the Channel kind', () => {
  /** Sends to Order store from both Branches of an if Router, and from a Call Flow Action in another Integration. */
  const forward = routing(5, 'Order forward', 'if', [
    [callFlowSink(52, 2), { rule: 'if', language: 'simple', expression: 'x' }],
    [callFlowSink(53, 2)],
  ]);
  const lookup = flow(
    6,
    'Order lookup',
    chain(6, [timer(60), step(61, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' }), fileSink(62)]),
    { integrationId: 2 },
  );
  const flows = [store, forward, lookup, intake, audit];

  /** Every Channel into a Flow as [from, kind, reply, problem]. */
  const into = (result: IFlow[], to: number) =>
    loadIntegrationGraph(1, result, {})
      .channels.filter(c => c.to === to)
      .map(c => [c.from, c.kind, c.reply, c.problem]);

  it('asks first, naming the receiver and every sending Flow once', () => {
    expect(kindOn(flows, { flow: 2, kind: 'Async' })).toEqual({
      outcome: 'question',
      question:
        'Every Channel into Order store has the same kind. Making it Async also changes how Order forward and Order lookup send to it.',
    });
  });

  it('makes the Source and every sending Step Async after a yes, a waiting Action still waiting', () => {
    const result = doneFlows(kindOn(flows, { flow: 2, kind: 'Async', confirmed: true }));

    expect(stepIn(flowIn(result, 2), 20)).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async' });
    for (const id of [52, 53]) {
      expect(stepIn(flowIn(result, 5), id)).toMatchObject({
        stepType: 'SINK',
        componentType: 'flowlink-async',
        options: 'transport=async&targetFlowId=2&exchangePattern=InOnly',
      });
    }
    expect(stepIn(flowIn(result, 6), 61)).toMatchObject({
      stepType: 'ACTION',
      componentType: 'flowlink-async',
      options: 'transport=async&targetFlowId=2&exchangePattern=InOut',
    });
    expect(result.map((f, i) => f !== flows[i])).toEqual([true, true, true, false, false]);
    [2, 5, 6].forEach(id => expectComplete(flowIn(result, id)));
    expect(into(result, 2)).toEqual([
      [5, 'Async', false, undefined],
      [5, 'Async', false, undefined],
      [6, 'Async', true, undefined],
    ]);
  });

  it('goes back to Sync with one sender, as it was', () => {
    const one = [store, flow(5, 'Order forward', chain(5, [timer(50), callFlowSink(51, 2)]))];

    const there = doneFlows(kindOn(one, { flow: 2, kind: 'Async', confirmed: true }));
    const back = doneFlows(kindOn(there, { flow: 2, kind: 'Sync', confirmed: true }));

    expect(design(flowIn(back, 2))).toEqual(design(store));
    expect(design(flowIn(back, 5))).toEqual(design(one[1]));
    expect(into(back, 2)).toEqual([[5, 'Sync', false, undefined]]);
  });

  it('drops concurrentConsumers from the Source and requestTimeout from the sender on the way to Sync, and keeps the other options', () => {
    const mailer = flow(
      7,
      'Order mailer',
      chain(7, [callFlowSource(70, 'transport=async&concurrentConsumers=5&bridgeErrorHandler=true', 'flowlink-async'), fileSink(71)]),
    );
    const ask = flow(
      8,
      'Order ask',
      chain(8, [
        timer(80),
        step(81, 'ACTION', 'flowlink-async', { options: 'transport=async&targetFlowId=7&exchangePattern=InOut&requestTimeout=3000' }),
        fileSink(82),
      ]),
    );

    const sync = doneFlows(kindOn([mailer, ask], { flow: 7, kind: 'Sync', confirmed: true }));
    expect(stepIn(flowIn(sync, 7), 70)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync&bridgeErrorHandler=true' });
    expect(stepIn(flowIn(sync, 8), 81)).toMatchObject({
      componentType: 'flowlink',
      options: 'transport=sync&targetFlowId=7&exchangePattern=InOut',
    });
    expect(into(sync, 7)).toEqual([[8, 'Sync', true, undefined]]);

    const async = doneFlows(kindOn(sync, { flow: 7, kind: 'Async', confirmed: true }));
    expect(stepIn(flowIn(async, 7), 70)).toMatchObject({
      componentType: 'flowlink-async',
      options: 'transport=async&bridgeErrorHandler=true',
    });
    expect(stepIn(flowIn(async, 8), 81)).toMatchObject({
      componentType: 'flowlink-async',
      options: 'transport=async&targetFlowId=7&exchangePattern=InOut',
    });
  });

  it('changes a receiver nobody sends to without asking', () => {
    const archive = flow(9, 'Order archive', chain(9, [callFlowSource(90, 'transport=sync'), fileSink(91)]));
    const given = [archive, store, intake];

    const result = doneFlows(kindOn(given, { flow: 9, kind: 'Async' }));

    expect(stepIn(flowIn(result, 9), 90)).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async' });
    expect(result.map((f, i) => f !== given[i])).toEqual([true, false, false]);
  });

  describe('repairs ends the runtime does not take, keeping the kind', () => {
    it('a Source without a transport and a flowlink Sink with transport=async, as Sync', () => {
      const plain = flow(7, 'Order plain', chain(7, [callFlowSource(70), fileSink(71)]));
      const wrong = flow(
        8,
        'Order wrong',
        chain(8, [timer(80), step(81, 'SINK', 'flowlink', { options: 'transport=async&targetFlowId=7' })]),
      );
      expect(into([plain, wrong], 7)[0][3]).toBeDefined();
      expect(kindOn([plain, wrong], { flow: 7, kind: 'Sync' }).outcome).toBe('question');

      const result = doneFlows(kindOn([plain, wrong], { flow: 7, kind: 'Sync', confirmed: true }));

      expect(stepIn(flowIn(result, 7), 70)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
      expect(stepIn(flowIn(result, 8), 81)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync&targetFlowId=7' });
      expect(into(result, 7)).toEqual([[8, 'Sync', false, undefined]]);
    });

    it('a flowlink Source and Sink with transport=async, as Async', () => {
      const queued = flow(7, 'Order queued', chain(7, [callFlowSource(70, 'transport=async'), fileSink(71)]));
      const sender = flow(
        8,
        'Order sender',
        chain(8, [timer(80), step(81, 'SINK', 'flowlink', { options: 'transport=async&targetFlowId=7' })]),
      );

      const result = doneFlows(kindOn([queued, sender], { flow: 7, kind: 'Async', confirmed: true }));

      expect(stepIn(flowIn(result, 7), 70)).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async' });
      expect(stepIn(flowIn(result, 8), 81)).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async&targetFlowId=7' });
      expect(into(result, 7)).toEqual([[8, 'Async', false, undefined]]);
    });

    it("only the receiver's Source, without asking, leaving a sender that is already right as it is", () => {
      const plain = flow(7, 'Order plain', chain(7, [callFlowSource(70), fileSink(71)]));
      const right = flow(8, 'Order right', chain(8, [timer(80), callFlowSink(81, 7)]));

      const result = doneFlows(kindOn([plain, right], { flow: 7, kind: 'Sync' }));

      expect(stepIn(flowIn(result, 7), 70)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
      expect(flowIn(result, 8)).toBe(right);
      expect(into(result, 7)).toEqual([[8, 'Sync', false, undefined]]);
    });

    it('one of two senders, asking about that one only', () => {
      const right = flow(5, 'Order right', chain(5, [timer(50), callFlowSink(51, 2)]));
      const wrong = flow(
        8,
        'Order wrong',
        chain(8, [timer(80), step(81, 'SINK', 'flowlink', { options: 'transport=async&targetFlowId=2' })]),
      );
      const given = [store, right, wrong];

      expect(kindOn(given, { flow: 2, kind: 'Sync' })).toEqual({
        outcome: 'question',
        question: 'Every Channel into Order store has the same kind. Making it Sync also changes how Order wrong sends to it.',
      });

      const result = doneFlows(kindOn(given, { flow: 2, kind: 'Sync', confirmed: true }));

      expect(result.map((f, i) => f !== given[i])).toEqual([false, false, true]);
      expect(stepIn(flowIn(result, 8), 81)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync&targetFlowId=2' });
    });
  });

  describe('refused', () => {
    const queueStore = flow(7, 'Order queue', chain(7, [step(70, 'SOURCE', 'queue'), fileSink(71)]));
    const topicAudit = flow(8, 'Topic audit', chain(8, [step(80, 'SOURCE', 'activemq', { uri: 'topic:orders' }), fileSink(81)]));
    const createOrder = flow(9, 'Create order', chain(9, [step(90, 'SOURCE', 'rest'), step(91, 'SINK', 'setmessage')]));
    const scriptLookup = flow(10, 'Script lookup', [callFlowSource(100, 'transport=sync'), step(101, 'SCRIPT', 'groovy')], {
      editorType: 'script',
    });
    const scriptSender = flow(
      11,
      'Order script',
      [step(110, 'SOURCE', 'file', { uri: 'in' }), step(111, 'SCRIPT', 'groovy'), callFlowSink(112, 2)],
      {
        editorType: 'script',
      },
    );
    const all = [store, forward, intake, queueStore, topicAudit, createOrder, scriptLookup];
    const refusal = (given: IFlow[], change: KindChange): string | undefined => reasonOf(kindOn(given, change, { 9: handler }));

    it('an unknown Flow', () => {
      expect(refusal(all, { flow: 99, kind: 'Async' })).toBe('There is no Flow 99.');
    });

    it('a Flow that does not receive from Flows', () => {
      expect(refusal(all, { flow: 9, kind: 'Async' })).toBe(
        'Create order is the Handler Flow of POST /orders: it receives from its Operation, not from Flows.',
      );
      expect(refusal(all, { flow: 1, kind: 'Async' })).toBe('Order intake receives from timer, not from Flows: it has no Channel kind.');
      const route = flow(19, 'Order route', [step(190, 'ROUTE', '', { routeId: 1 })], { editorType: 'route' });
      expect(refusal([...all, route], { flow: 19, kind: 'Async' })).toBe(
        'Order route is a Camel route Flow, so the kind it receives is changed in its editor. To receive Async messages, give it this <from>:',
      );
    });

    it('a receiver or a sender the Flow designer cannot edit, naming it, before asking', () => {
      expect(refusal(all, { flow: 10, kind: 'Async' })).toBe(
        "The Channel kind of Script lookup can't be changed: the Links of Script lookup don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
      expect(refusal([...all, scriptSender], { flow: 2, kind: 'Async' })).toBe(
        "The Channel kind of Order store can't be changed: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
    });

    it('a receiver with an old FROM Source, unless only its senders have to change', () => {
      const oldStore = flow(2, 'Old store', chain(2, [step(20, 'FROM', 'flowlink', { options: 'transport=sync' }), fileSink(21)]));
      const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
      const reason =
        "The Channel kind of Old store can't be changed: the Flow designer can't edit Old store. This Flow uses Step types the designer can't edit: FROM.";

      expect(refusal([oldStore], { flow: 2, kind: 'Async' })).toBe(reason);
      expect(reasonOf(changeKind([oldStore], {}, { flow: 2, kind: 'Queue' }, [broker]))).toBe(reason);

      const asyncSender = flow(5, 'Order forward', chain(5, [timer(50), asyncSink(51, 2)]));
      const result = doneFlows(kindOn([oldStore, asyncSender], { flow: 2, kind: 'Sync', confirmed: true }));
      expect(flowIn(result, 2)).toBe(oldStore);
      expect(stepIn(flowIn(result, 5), 51)).toEqual(expect.objectContaining(SYNC_SINK(2)));
    });

    it('nothing to change', () => {
      expect(refusal(all, { flow: 2, kind: 'Sync' })).toBe('Order store already receives Sync messages.');
      expect(refusal(all, { flow: 2, kind: 'Sync', confirmed: true })).toBe('Order store already receives Sync messages.');
    });
  });
});

describe('Switching a receiver to and from Queue', () => {
  const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
  const second: IConnection = { id: 12, name: 'Second broker', type: 'activemq' };
  const database: IConnection = { id: 13, name: 'Orders database', type: 'JDBC' };

  /** Sends to Order store from both Branches of an if Router, and from a Flow of another Integration. */
  const forward = routing(5, 'Order forward', 'if', [
    [callFlowSink(52, 2), { rule: 'if', language: 'simple', expression: 'x' }],
    [callFlowSink(53, 2)],
  ]);
  const remote = flow(11, 'Remote order', chain(11, [timer(110), callFlowSink(111, 2)]), { integrationId: 2 });
  const flows = [store, forward, remote, intake];
  /** A Sync receiver nothing sends to. */
  const archive = flow(12, 'Order archive', chain(12, [callFlowSource(120, 'transport=sync'), fileSink(121)]));

  /** Sends to Order queue from a Sink, and from one Branch of a fan-out. */
  const feed = flow(13, 'Order feed', chain(13, [timer(130), queueSink(131, 6)]));
  const split = routing(14, 'Order split', 'link', [[queueSink(142, 6)], [fileSink(143)]]);
  const queued = [orderQueue, feed, split];

  const switchOn = (given: IFlow[], change: KindChange, brokers: IConnection[] = [broker], handlers: Record<number, IApiHandler> = {}) =>
    editOn(given, edited => changeKind(edited, handlers, change, brokers));
  const into = (result: IFlow[], to: number) =>
    loadIntegrationGraph(1, result, {})
      .channels.filter(c => c.to === to)
      .map(c => [c.from, c.kind, c.problem]);
  const callFlowSinkOf = (kind: 'sync' | 'async', to: number) => ({
    stepType: 'SINK',
    componentType: kind === 'sync' ? 'flowlink' : 'flowlink-async',
    options: `transport=${kind}&targetFlowId=${to}&exchangePattern=InOnly`,
  });

  describe('to Queue', () => {
    it('asks first, naming every sending Flow once, also one of another Integration', () => {
      expect(switchOn(flows, { flow: 2, kind: 'Queue' })).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order store has the same kind. Making it Queue also changes how Order forward and Remote order send to it.',
      });
    });

    it('makes the Source a queue Source and every sending Sink a queue Sink on the one Broker after a yes', () => {
      const result = doneFlows(switchOn(flows, { flow: 2, kind: 'Queue', confirmed: true }));

      const source = stepIn(flowIn(result, 2), 20);
      expect(source).toMatchObject({ stepType: 'SOURCE', componentType: 'queue', connectionId: 9 });
      expect(source.options).toBeUndefined();
      for (const [flowId, stepId] of [
        [5, 52],
        [5, 53],
        [11, 111],
      ]) {
        expect(stepIn(flowIn(result, flowId), stepId)).toMatchObject(QUEUE_SINK(2));
      }
      expect(result.map((f, i) => f !== flows[i])).toEqual([true, true, true, false]);
      [2, 5, 11].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 2)).toEqual([
        [5, 'Queue', undefined],
        [5, 'Queue', undefined],
        [11, 'Queue', undefined],
      ]);
    });

    it('uses the one Connection to a Broker without asking when nothing sends to the Flow', () => {
      const given = [archive, store];

      const result = doneFlows(switchOn(given, { flow: 12, kind: 'Queue' }, brokersOf([database, broker])));

      expect(stepIn(flowIn(result, 12), 120)).toMatchObject({ componentType: 'queue', connectionId: 9 });
      expect(result.map((f, i) => f !== given[i])).toEqual([true, false]);
    });

    it('asks which Connection to a Broker when there are several, then uses the one picked', () => {
      expect(switchOn([archive], { flow: 12, kind: 'Queue' }, [broker, second])).toEqual({
        outcome: 'question',
        question: 'Order archive is to receive Queue messages. Choose the Connection to the Broker its queue is on.',
        brokers: { connections: [broker, second], preselected: undefined },
      });
      expect(switchOn(flows, { flow: 2, kind: 'Queue', confirmed: true }, [broker, second])).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order store has the same kind. Making it Queue also changes how Order forward and Remote order send to it. Choose the Connection to the Broker its queue is on.',
        brokers: { connections: [broker, second], preselected: undefined },
      });

      const result = doneFlows(switchOn(flows, { flow: 2, kind: 'Queue', connectionId: 12, confirmed: true }, [broker, second]));

      expect(stepIn(flowIn(result, 2), 20)).toMatchObject({ componentType: 'queue', connectionId: 12 });
      expect(stepIn(flowIn(result, 11), 111)).toMatchObject({ ...QUEUE_SINK(2), connectionId: 12 });
    });

    it('preselects the Connection to a Broker the Source already uses', () => {
      const brokered = flow(
        12,
        'Order archive',
        chain(12, [step(120, 'SOURCE', 'flowlink', { options: 'transport=sync', connectionId: 12 })]),
      );

      const result = switchOn([brokered], { flow: 12, kind: 'Queue' }, [broker, second]);

      expect(result.outcome === 'question' && result.brokers).toEqual({ connections: [broker, second], preselected: 12 });
    });

    it("starts the choice on the Gateway's own Broker when the Source uses none of them", () => {
      const gateway: IConnection = { id: 15, name: 'Gateway broker', type: 'Artemis' };

      const result = switchOn([archive], { flow: 12, kind: 'Queue' }, [broker, gateway]);

      expect(result.outcome === 'question' && result.brokers).toEqual({ connections: [broker, gateway], preselected: 15 });
    });

    describe('refused', () => {
      const lookup = flow(
        15,
        'Order lookup',
        chain(15, [
          timer(150),
          step(151, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' }),
          fileSink(152),
        ]),
        { integrationId: 2 },
      );
      const scriptLookup = flow(16, 'Script lookup', [callFlowSource(160, 'transport=sync'), step(161, 'SCRIPT', 'groovy')], {
        editorType: 'script',
      });
      const createOrder = flow(17, 'Create order', chain(17, [step(170, 'SOURCE', 'rest'), step(171, 'SINK', 'setmessage')]));
      const refusal = (given: IFlow[], change: KindChange, brokers: IConnection[] = [broker]): string | undefined =>
        reasonOf(switchOn(given, change, brokers, { 17: handler }));

      it('while a sender waits for the answer, naming it, also with a yes', () => {
        const reason =
          "Order store can't receive Queue messages while Order lookup waits for its answer: on the canvas a Flow waits for an answer over Sync or Async only.";
        expect(refusal([...flows, lookup], { flow: 2, kind: 'Queue' })).toBe(reason);
        expect(refusal([...flows, lookup], { flow: 2, kind: 'Queue', confirmed: true })).toBe(reason);
      });

      it('without a Connection to a Broker, which only an ActiveMQ or an Artemis Connection is', () => {
        expect(refusal(flows, { flow: 2, kind: 'Queue' }, [])).toBe(NO_BROKER);
        expect(refusal(flows, { flow: 2, kind: 'Queue' }, brokersOf([database]))).toBe(
          'Queue and Topic need a Connection to a Broker. Add one under Connections.',
        );
        expect(refusal(flows, { flow: 2, kind: 'Queue', connectionId: 13, confirmed: true })).toBe(
          'Connection 13 is not a Connection to a Broker.',
        );
      });

      it('a Handler Flow, a Flow that takes no messages from Flows, and one the Flow designer cannot edit', () => {
        expect(refusal([createOrder], { flow: 17, kind: 'Queue' })).toBe(
          'Create order is the Handler Flow of POST /orders: it receives from its Operation, not from Flows.',
        );
        expect(refusal([intake], { flow: 1, kind: 'Queue' })).toBe(
          'Order intake receives from timer, not from Flows: it has no Channel kind.',
        );
        expect(refusal([scriptLookup], { flow: 16, kind: 'Queue' })).toBe(
          "The Channel kind of Script lookup can't be changed: the Links of Script lookup don't form a complete Flow. Open it in the Flow editor and save it first.",
        );
      });

      it('nothing to change', () => {
        expect(refusal([orderQueue], { flow: 6, kind: 'Queue' })).toBe('Order queue already receives Queue messages.');
      });
    });
  });

  describe('from Queue', () => {
    it('asks first, naming every sending Flow, also one that sends from a Branch of a fan-out', () => {
      expect(switchOn(queued, { flow: 6, kind: 'Async' })).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order queue has the same kind. Making it Async also changes how Order feed and Order split send to it.',
      });
    });

    it('makes the Source and every queue Sink Async Call Flow ends without a Connection after a yes', () => {
      const result = doneFlows(switchOn(queued, { flow: 6, kind: 'Async', confirmed: true }));

      const source = stepIn(flowIn(result, 6), 60);
      expect(source).toMatchObject({ componentType: 'flowlink-async', options: 'transport=async' });
      expect(source.connectionId).toBeUndefined();
      for (const [flowId, stepId] of [
        [13, 131],
        [14, 142],
      ]) {
        const sink = stepIn(flowIn(result, flowId), stepId);
        expect(sink).toMatchObject(callFlowSinkOf('async', 6));
        expect(sink.connectionId).toBeUndefined();
      }
      [6, 13, 14].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 6)).toEqual([
        [13, 'Async', undefined],
        [14, 'Async', undefined],
      ]);
    });

    it('makes them Sync, and goes back to Queue as it was, without asking for a Connection to a Broker', () => {
      const sync = doneFlows(switchOn(queued, { flow: 6, kind: 'Sync', confirmed: true }, []));
      expect(stepIn(flowIn(sync, 6), 60)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
      expect(stepIn(flowIn(sync, 13), 131)).toMatchObject(callFlowSinkOf('sync', 6));
      expect(into(sync, 6)).toEqual([
        [13, 'Sync', undefined],
        [14, 'Sync', undefined],
      ]);

      const back = doneFlows(switchOn(sync, { flow: 6, kind: 'Queue', confirmed: true }));
      queued.forEach(f => expect(design(flowIn(back, f.id!))).toEqual(design(f)));
    });

    it('changes a Queue receiver nobody sends to without asking', () => {
      const result = doneFlows(switchOn([orderQueue, intake], { flow: 6, kind: 'Sync' }));

      expect(stepIn(flowIn(result, 6), 60)).toMatchObject({ componentType: 'flowlink', options: 'transport=sync' });
    });

    it('refuses while a sender waits for the answer over the queue', () => {
      const ask = flow(15, 'Order ask', chain(15, [timer(150), queueSink(151, 6, 'ACTION'), fileSink(152)]));

      expect(reasonOf(switchOn([...queued, ask], { flow: 6, kind: 'Sync' }))).toBe(
        'Order ask waits for the answer of Order queue over its queue, so its Channel kind is changed in the Flow editor for now.',
      );
    });
  });
});

describe('Switching a receiver to and from Topic', () => {
  type Kind = 'Sync' | 'Async' | 'Queue' | 'Topic';
  const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
  const second: IConnection = { id: 12, name: 'Second broker', type: 'activemq' };
  const gateway: IConnection = { id: 15, name: 'Gateway broker', type: 'Artemis' };

  const sourceOf = (kind: Kind): IStep =>
    ({
      Sync: callFlowSource(20, 'transport=sync'),
      Async: callFlowSource(20, 'transport=async', 'flowlink-async'),
      Queue: queueSource(20),
      Topic: topicSource(20),
    })[kind];
  const sinkOf = (kind: Kind, id: number): IStep =>
    ({ Sync: callFlowSink(id, 2), Async: asyncSink(id, 2), Queue: queueSink(id, 2), Topic: topicSink(id) })[kind];

  /**
   * Order store receives the kind, a Topic on Topic orders, from Order forward; with `several`, also from a Branch of a
   * fan-out in Order split and from Remote order of another Integration. Order intake has nothing to do with it.
   */
  const receiving = (kind: Kind, several = false): IFlow[] => [
    flow(2, 'Order store', chain(2, [sourceOf(kind), fileSink(21)])),
    flow(5, 'Order forward', chain(5, [timer(50), sinkOf(kind, 51)])),
    ...(several
      ? [
          routing(14, 'Order split', 'link', [[sinkOf(kind, 142)], [fileSink(143)]]),
          flow(11, 'Remote order', chain(11, [timer(110), sinkOf(kind, 111)]), { integrationId: 2 }),
        ]
      : []),
    intake,
  ];
  /** The sending Steps of `receiving`, as [Flow id, Step id]. */
  const SENDERS = [
    [5, 51],
    [14, 142],
    [11, 111],
  ];
  /** A Sync receiver nothing sends to. */
  const archive = flow(12, 'Order archive', chain(12, [callFlowSource(120, 'transport=sync'), fileSink(121)]));
  /** Listens to and sends to Topic invoices. */
  const invoiceAudit = flow(15, 'Invoice audit', chain(15, [topicSource(150, 'topic:invoices'), fileSink(151)]));
  const invoicePublisher = flow(
    16,
    'Invoice publisher',
    chain(16, [timer(160), step(161, 'SINK', 'activemq', { uri: 'topic:invoices', options: 'exchangePattern=InOnly', connectionId: 9 })]),
  );
  const orderPublisher = flow(17, 'Order publisher', chain(17, [timer(170), topicSink(171)]));

  /** What a Step is written with as an end of a Channel; a setting it lacks reads as undefined. */
  const endOf = (s: IStep) => ({
    stepType: s.stepType,
    componentType: s.componentType,
    uri: s.uri,
    options: s.options,
    connectionId: s.connectionId,
  });
  /** The Source of each kind as changing the kind writes it; to Topic, Topic invoices on the Broker of Connection 9. */
  const SOURCES: Record<Kind, object> = {
    Sync: { stepType: 'SOURCE', componentType: 'flowlink', options: 'transport=sync' },
    Async: { stepType: 'SOURCE', componentType: 'flowlink-async', options: 'transport=async' },
    Queue: { stepType: 'SOURCE', componentType: 'queue', connectionId: 9 },
    Topic: { stepType: 'SOURCE', componentType: 'activemq', uri: 'topic:invoices', connectionId: 9 },
  };
  const topicSinkOn = (name: string, connectionId = 9) => ({
    stepType: 'SINK',
    componentType: 'activemq',
    uri: `topic:${name}`,
    options: 'exchangePattern=InOnly',
    connectionId,
  });
  const SINKS: Record<Kind, object> = {
    Sync: SYNC_SINK(2),
    Async: { stepType: 'SINK', componentType: 'flowlink-async', options: 'transport=async&targetFlowId=2&exchangePattern=InOnly' },
    Queue: QUEUE_SINK(2),
    Topic: topicSinkOn('invoices'),
  };

  const toInvoices: KindChange = { flow: 2, kind: 'Topic', topic: 'invoices' };
  const switchOn = (given: IFlow[], change: KindChange, brokers: IConnection[] = [broker]) =>
    editOn(given, edited => changeKind(edited, {}, change, brokers));
  const into = (result: IFlow[], to: number) =>
    loadIntegrationGraph(1, result, {})
      .channels.filter(c => c.to === to)
      .map(c => [c.from, c.kind, c.problem]);
  const changedOf = (result: IFlow[], given: IFlow[]) => result.map((f, i) => f !== given[i]);

  describe.each(['Sync', 'Async', 'Queue'] as const)('from %s to Topic', from => {
    it('asks first, naming the sender, then makes the Source and its Sink Topic ends on the Broker', () => {
      const given = receiving(from);

      expect(switchOn(given, toInvoices)).toEqual({
        outcome: 'question',
        question: 'Every Channel into Order store has the same kind. Making it Topic also changes how Order forward sends to it.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Topic);
      expect(endOf(stepIn(flowIn(result, 5), 51))).toEqual(SINKS.Topic);
      expect(changedOf(result, given)).toEqual([true, true, false]);
      [2, 5].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 2)).toEqual([[5, 'Topic', undefined]]);
    });

    it('rewrites every sender, also one of another Integration and one on a Branch of a fan-out', () => {
      const given = receiving(from, true);

      expect(switchOn(given, toInvoices)).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order store has the same kind. Making it Topic also changes how Order forward, Order split and Remote order send to it.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Topic);
      for (const [flowId, stepId] of SENDERS) {
        expect(endOf(stepIn(flowIn(result, flowId), stepId))).toEqual(SINKS.Topic);
      }
      expect(stepIn(flowIn(result, 14), 143)).toMatchObject({ componentType: 'file', uri: 'out' });
      expect(changedOf(result, given)).toEqual([true, true, true, true, false]);
      [2, 5, 14, 11].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 2)).toEqual([
        [5, 'Topic', undefined],
        [14, 'Topic', undefined],
        [11, 'Topic', undefined],
      ]);
    });
  });

  describe.each(['Sync', 'Async', 'Queue'] as const)('from Topic to %s, with nobody else listening', to => {
    it('asks first, naming the sender, then makes the Source and its Sink ends of that kind', () => {
      const given = receiving('Topic');

      expect(switchOn(given, { flow: 2, kind: to })).toEqual({
        outcome: 'question',
        question: `Every Channel into Order store has the same kind. Making it ${to} also changes how Order forward sends to it.`,
      });

      const result = doneFlows(switchOn(given, { flow: 2, kind: to, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES[to]);
      expect(endOf(stepIn(flowIn(result, 5), 51))).toEqual(SINKS[to]);
      expect(changedOf(result, given)).toEqual([true, true, false]);
      [2, 5].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 2)).toEqual([[5, to, undefined]]);
    });

    it('moves every sender along, also one of another Integration and one on a Branch of a fan-out', () => {
      const given = receiving('Topic', true);

      expect(switchOn(given, { flow: 2, kind: to })).toEqual({
        outcome: 'question',
        question: `Every Channel into Order store has the same kind. Making it ${to} also changes how Order forward, Order split and Remote order send to it.`,
      });

      const result = doneFlows(switchOn(given, { flow: 2, kind: to, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES[to]);
      for (const [flowId, stepId] of SENDERS) {
        expect(endOf(stepIn(flowIn(result, flowId), stepId))).toEqual(SINKS[to]);
      }
      expect(changedOf(result, given)).toEqual([true, true, true, true, false]);
      [2, 5, 14, 11].forEach(id => expectComplete(flowIn(result, id)));
      expect(into(result, 2)).toEqual([
        [5, to, undefined],
        [14, to, undefined],
        [11, to, undefined],
      ]);
    });
  });

  describe('a shared Topic', () => {
    it('on joining, names the Flows that listen to it too and those that send to it already', () => {
      const given = [...receiving('Sync'), topicAudit, orderReport, orderPublisher];
      const toOrders: KindChange = { flow: 2, kind: 'Topic', topic: 'orders' };

      expect(switchOn(given, toOrders)).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order store has the same kind. Making it Topic also changes how Order forward sends to it. Topic audit and Order report listen to Topic orders too, so they also receive every message Order forward sends there. Order publisher already sends to Topic orders, so Order store receives its messages too.',
      });

      const result = doneFlows(switchOn(given, { ...toOrders, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual({ ...SOURCES.Topic, uri: 'topic:orders' });
      expect(endOf(stepIn(flowIn(result, 5), 51))).toEqual(topicSinkOn('orders'));
      expect(changedOf(result, given)).toEqual([true, true, false, false, false, false]);
      expect(channelsFrom(result, 5).map(c => c.to)).toEqual([2, 8, 9]);
      expect(into(result, 2)).toEqual([
        [5, 'Topic', undefined],
        [17, 'Topic', undefined],
      ]);
    });

    it('on joining, asks about the Flows that send to it even without senders of its own, and not about other listeners', () => {
      expect(switchOn([archive, topicAudit, orderPublisher], { flow: 12, kind: 'Topic', topic: 'orders' })).toEqual({
        outcome: 'question',
        question: 'Order publisher already sends to Topic orders, so Order archive receives its messages too.',
      });

      const given = [archive, topicAudit, orderReport];
      const result = doneFlows(switchOn(given, { flow: 12, kind: 'Topic', topic: 'orders' }));

      expect(endOf(stepIn(flowIn(result, 12), 120))).toEqual({ ...SOURCES.Topic, uri: 'topic:orders' });
      expect(changedOf(result, given)).toEqual([true, false, false]);
    });

    it('on leaving while others listen, keeps the senders on the Topic for them and changes only the Source', () => {
      const given = [...receiving('Topic'), topicAudit];

      expect(switchOn(given, { flow: 2, kind: 'Sync' })).toEqual({
        outcome: 'question',
        question: 'Order forward keeps sending to Topic orders for Topic audit, so Order store no longer receives from it.',
      });

      const result = doneFlows(switchOn(given, { flow: 2, kind: 'Sync', confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Sync);
      expect(changedOf(result, given)).toEqual([true, false, false, false]);
      expect(into(result, 2)).toEqual([]);
      expect(channelsFrom(result, 5).map(c => [c.to, c.kind])).toEqual([[8, 'Topic']]);
    });

    it('on leaving while others listen, names every sender that keeps sending and every Flow they keep sending to', () => {
      const given = [...receiving('Topic', true), topicAudit, orderReport];

      expect(switchOn(given, { flow: 2, kind: 'Async' })).toEqual({
        outcome: 'question',
        question:
          'Order forward, Order split and Remote order keep sending to Topic orders for Topic audit and Order report, so Order store no longer receives from them.',
      });

      const result = doneFlows(switchOn(given, { flow: 2, kind: 'Async', confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Async);
      expect(changedOf(result, given)).toEqual([true, false, false, false, false, false, false]);
    });

    it('on leaving for Queue while others listen, asks for the Connection too, starting on the one the Source uses', () => {
      const given = [...receiving('Topic'), topicAudit];

      expect(switchOn(given, { flow: 2, kind: 'Queue' }, [second, broker])).toEqual({
        outcome: 'question',
        question:
          'Order forward keeps sending to Topic orders for Topic audit, so Order store no longer receives from it. Choose the Connection to the Broker its queue is on.',
        brokers: { connections: [second, broker], preselected: 9 },
      });

      const result = doneFlows(switchOn(given, { flow: 2, kind: 'Queue', connectionId: 12, confirmed: true }, [second, broker]));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual({ ...SOURCES.Queue, connectionId: 12 });
      expect(changedOf(result, given)).toEqual([true, false, false, false]);
    });

    it('changes a Topic receiver nobody sends to without asking', () => {
      const given = [flow(2, 'Order store', chain(2, [topicSource(20), fileSink(21)])), topicAudit];

      const result = doneFlows(switchOn(given, { flow: 2, kind: 'Sync' }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Sync);
      expect(changedOf(result, given)).toEqual([true, false]);
    });
  });

  describe('to another Topic', () => {
    it('moves the senders along when nobody else listens to the old Topic, on the same Connection', () => {
      const given = receiving('Topic');

      expect(switchOn(given, toInvoices, [])).toEqual({
        outcome: 'question',
        question: 'Order store is the only Flow that listens to Topic orders, so Order forward moves to Topic invoices with it.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }, []));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Topic);
      expect(endOf(stepIn(flowIn(result, 5), 51))).toEqual(SINKS.Topic);
      expect(changedOf(result, given)).toEqual([true, true, false]);
      expect(into(result, 2)).toEqual([[5, 'Topic', undefined]]);
    });

    it('moves several senders along, keeping what else the Source was set to', () => {
      const [, ...rest] = receiving('Topic', true);
      const given = [
        flow(2, 'Order store', chain(2, [topicSource(20, 'topic:orders', { options: 'clientId=store' }), fileSink(21)])),
        ...rest,
      ];

      expect(switchOn(given, toInvoices)).toEqual({
        outcome: 'question',
        question:
          'Order store is the only Flow that listens to Topic orders, so Order forward, Order split and Remote order move to Topic invoices with it.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual({ ...SOURCES.Topic, options: 'clientId=store' });
      for (const [flowId, stepId] of SENDERS) {
        expect(endOf(stepIn(flowIn(result, flowId), stepId))).toEqual(SINKS.Topic);
      }
      expect(changedOf(result, given)).toEqual([true, true, true, true, false]);
    });

    it('leaves the senders on the old Topic when others listen to it, and only the Source moves', () => {
      const given = [...receiving('Topic'), topicAudit];

      expect(switchOn(given, toInvoices)).toEqual({
        outcome: 'question',
        question: 'Order forward keeps sending to Topic orders for Topic audit, so Order store no longer receives from it.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual(SOURCES.Topic);
      expect(changedOf(result, given)).toEqual([true, false, false, false]);
      expect(into(result, 2)).toEqual([]);
    });

    it("names the new Topic's listeners and senders as well", () => {
      const given = [...receiving('Topic'), invoiceAudit, invoicePublisher];

      expect(switchOn(given, toInvoices)).toEqual({
        outcome: 'question',
        question:
          'Order store is the only Flow that listens to Topic orders, so Order forward moves to Topic invoices with it. Invoice audit listens to Topic invoices too, so it also receives every message Order forward sends there. Invoice publisher already sends to Topic invoices, so Order store receives its messages too.',
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, confirmed: true }));

      expect(into(result, 2)).toEqual([
        [5, 'Topic', undefined],
        [16, 'Topic', undefined],
      ]);
      expect(channelsFrom(result, 5).map(c => c.to)).toEqual([2, 15]);
    });
  });

  describe('the Connection to a Broker', () => {
    it('is asked for when there are several, then the one picked is used on both ends', () => {
      expect(switchOn([archive], { flow: 12, kind: 'Topic', topic: 'invoices' }, [broker, second])).toEqual({
        outcome: 'question',
        question: 'Order archive is to receive Topic messages. Choose the Connection to the Broker its Topic is on.',
        brokers: { connections: [broker, second], preselected: undefined },
      });
      const given = receiving('Sync');
      expect(switchOn(given, { ...toInvoices, confirmed: true }, [broker, second])).toEqual({
        outcome: 'question',
        question:
          'Every Channel into Order store has the same kind. Making it Topic also changes how Order forward sends to it. Choose the Connection to the Broker its Topic is on.',
        brokers: { connections: [broker, second], preselected: undefined },
      });

      const result = doneFlows(switchOn(given, { ...toInvoices, connectionId: 12, confirmed: true }, [broker, second]));

      expect(endOf(stepIn(flowIn(result, 2), 20))).toEqual({ ...SOURCES.Topic, connectionId: 12 });
      expect(endOf(stepIn(flowIn(result, 5), 51))).toEqual(topicSinkOn('invoices', 12));
    });

    it("starts the choice on the Source's own Connection, else on the Gateway's own Broker", () => {
      const fromQueue = switchOn(receiving('Queue'), toInvoices, [gateway, broker]);
      const fromSync = switchOn(receiving('Sync'), toInvoices, [broker, gateway]);

      expect(fromQueue.outcome === 'question' && fromQueue.brokers).toEqual({ connections: [gateway, broker], preselected: 9 });
      expect(fromSync.outcome === 'question' && fromSync.brokers).toEqual({ connections: [broker, gateway], preselected: 15 });
    });

    it('starts the choice on the Connection of the Topic Source on the way to Queue', () => {
      const result = switchOn(receiving('Topic'), { flow: 2, kind: 'Queue' }, [second, broker]);

      expect(result.outcome === 'question' && result.brokers).toEqual({ connections: [second, broker], preselected: 9 });
    });
  });

  describe('refused', () => {
    const refusal = (given: IFlow[], change: KindChange, brokers: IConnection[] = [broker]): string | undefined =>
      reasonOf(switchOn(given, change, brokers));
    const NAME_RULE = 'A Topic name has letters, digits, dots, dashes and underscores only.';

    it('a Topic name with anything but letters, digits, dots, dashes and underscores', () => {
      for (const topic of [undefined, '', ' orders', 'or ders', 'orders?x=1', 'topic:orders', 'orders/eu', 'orders&x']) {
        expect(refusal(receiving('Sync'), { ...toInvoices, topic, confirmed: true })).toBe(NAME_RULE);
      }
      expect(refusal(receiving('Topic'), { ...toInvoices, topic: '', confirmed: true })).toBe(NAME_RULE);
    });

    it('a sender that waits for the answer, naming it, also with a yes', () => {
      const lookup = flow(
        18,
        'Order lookup',
        chain(18, [
          timer(180),
          step(181, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' }),
          fileSink(182),
        ]),
      );
      const ask = flow(19, 'Order ask', chain(19, [timer(190), queueSink(191, 2, 'ACTION'), fileSink(192)]));
      const reason = (who: string, waits: string) =>
        `Order store can't receive Topic messages while ${who} ${waits} for its answer: a Topic gives no answer.`;

      expect(refusal([...receiving('Sync'), lookup], toInvoices)).toBe(reason('Order lookup', 'waits'));
      expect(refusal([...receiving('Sync'), lookup], { ...toInvoices, confirmed: true })).toBe(reason('Order lookup', 'waits'));
      expect(refusal([...receiving('Queue'), ask], toInvoices)).toBe(reason('Order ask', 'waits'));
      const both = flow(
        20,
        'Order recheck',
        chain(20, [timer(200), step(201, 'ACTION', 'flowlink', { options: 'transport=sync&targetFlowId=2' })]),
      );
      expect(refusal([...receiving('Sync'), lookup, both], toInvoices)).toBe(reason('Order lookup and Order recheck', 'wait'));
    });

    it('a sender that sends to the Topic from a Step in the middle of the Flow, while its Step would have to change', () => {
      const middle = flow(18, 'Order tap', chain(18, [timer(180), topicSink(181, 'ACTION'), fileSink(182)]));
      const reason =
        'Order tap sends to Topic orders from a Step in the middle of the Flow, so the Channel kind of Order store is changed in the Flow editor for now.';

      expect(refusal([...receiving('Topic'), middle], { flow: 2, kind: 'Sync' })).toBe(reason);
      expect(refusal([...receiving('Topic'), middle], { ...toInvoices, confirmed: true })).toBe(reason);
      // While another Flow listens to it, the Step keeps sending there and nothing about it changes.
      expect(switchOn([...receiving('Topic'), middle, topicAudit], { flow: 2, kind: 'Sync', confirmed: true }).outcome).toBe('done');
    });

    it('a sender that listens to the Topic itself, and a receiver that sends to it', () => {
      const relay = flow(18, 'Order relay', chain(18, [topicSource(180, 'topic:invoices'), callFlowSink(181, 2)]));
      const loop = flow(19, 'Invoice loop', chain(19, [topicSource(190, 'topic:invoices'), callFlowSink(191, 2)]));
      const selfSending = flow(2, 'Order store', chain(2, [callFlowSource(20, 'transport=sync'), invoicePublisher.steps![1]]));

      expect(refusal([...receiving('Sync'), relay], toInvoices)).toBe(
        'Order relay listens to Topic invoices itself, so every message it sends there would come back to it.',
      );
      expect(refusal([...receiving('Sync'), relay, loop], toInvoices)).toBe(
        'Order relay and Invoice loop listen to Topic invoices themselves, so every message they send there would come back to them.',
      );
      expect(refusal([selfSending], toInvoices)).toBe(
        'Order store sends to Topic invoices itself, so every message it sends there would come back to it.',
      );
    });

    it('the Topic the receiver already listens to', () => {
      expect(refusal(receiving('Topic'), { flow: 2, kind: 'Topic', topic: 'orders' })).toBe('Order store already listens to Topic orders.');
      expect(refusal(receiving('Topic'), { flow: 2, kind: 'Topic', topic: 'orders', confirmed: true })).toBe(
        'Order store already listens to Topic orders.',
      );
    });

    it('without a Connection to a Broker, unless the receiver only moves to another Topic', () => {
      expect(refusal(receiving('Sync'), toInvoices, [])).toBe(NO_BROKER);
      expect(refusal(receiving('Topic'), { flow: 2, kind: 'Queue' }, [])).toBe(NO_BROKER);
      expect(switchOn([archive], { flow: 12, kind: 'Topic', topic: 'invoices' }, []).outcome).toBe('refused');
      expect(switchOn(receiving('Topic'), { ...toInvoices, confirmed: true }, []).outcome).toBe('done');
    });

    it('a sender the Flow designer cannot edit, before asking', () => {
      const scriptSender = flow(
        18,
        'Order script',
        [step(180, 'SOURCE', 'file', { uri: 'in' }), step(181, 'SCRIPT', 'groovy'), topicSink(182)],
        {
          editorType: 'script',
        },
      );

      expect(refusal([...receiving('Topic'), scriptSender], { flow: 2, kind: 'Sync' })).toBe(
        "The Channel kind of Order store can't be changed: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
      );
    });
  });
});

describe('Moving the Channels into a Flow to a Flow put in front of it', () => {
  /** Order enrich, new in front of the receiver, receives the same kind and already sends on to it. */
  const enrich = (receiving: IStep, sink: IStep): IFlow => flow(20, 'Order enrich', chain(20, [receiving, sink]));
  const feed = flow(13, 'Order feed', chain(13, [timer(130), callFlowSink(131, 2)]));
  const relay = flow(14, 'Order relay', chain(14, [timer(140), callFlowSink(141, 2)]));

  const moveOn = (flows: IFlow[], move: ChannelMove, routes = new Map<number, string>()): ChannelMoveResult => {
    const before = JSON.stringify(flows);
    const result = moveChannelsInto(flows, {}, move, routes);
    expect(JSON.stringify(flows)).toBe(before);
    return result;
  };
  /** The Flow as the designer reads it, with one Step's options changed: everything else of the Flow stays. */
  const withOptions = (f: IFlow, id: number, options: string): IFlow => ({
    ...f,
    steps: f.steps!.map(s => (s.id === id ? { ...s, options } : s)),
  });
  const into = (flows: IFlow[], to: number): number[] =>
    loadIntegrationGraph(1, flows, {})
      .channels.filter(c => c.to === to)
      .map(c => c.from);

  it('makes every Sync sender hand over to the new Flow instead, keeping the rest of its Step, and leaves the new Flow sending on', () => {
    const added = enrich(callFlowSource(200, 'transport=sync'), callFlowSink(201, 2));
    const flows = [store, feed, relay, added];

    const result = moveOn(flows, { from: 2, to: 20 });

    expect(result.moved).toEqual([feed, relay]);
    expect(result.kept).toBeUndefined();
    expect(result.flows.map((f, i) => f === flows[i])).toEqual([true, false, false, true]);
    expect(design(flowIn(result.flows, 13))).toEqual(
      design(withOptions(feed, 131, 'transport=sync&targetFlowId=20&exchangePattern=InOnly')),
    );
    expect(design(flowIn(result.flows, 14))).toEqual(
      design(withOptions(relay, 141, 'transport=sync&targetFlowId=20&exchangePattern=InOnly')),
    );
    expect([into(result.flows, 20), into(result.flows, 2)]).toEqual([[13, 14], [20]]);
  });

  it('moves Async and Queue Channels the same way, keeping the Connection of a queue Sink', () => {
    const asyncFeed = flow(13, 'Order feed', chain(13, [timer(130), asyncSink(131, 4)]));
    const asyncAdded = enrich(callFlowSource(200, 'transport=async', 'flowlink-async'), asyncSink(201, 4));
    const queueFeed = flow(13, 'Order feed', chain(13, [timer(130), queueSink(131, 6)]));
    const queueAdded = enrich(queueSource(200), queueSink(201, 6));

    const asyncMoved = moveOn([audit, asyncFeed, asyncAdded], { from: 4, to: 20 });
    const queueMoved = moveOn([orderQueue, queueFeed, queueAdded], { from: 6, to: 20 });

    expect(design(flowIn(asyncMoved.flows, 13))).toEqual(
      design(withOptions(asyncFeed, 131, 'transport=async&targetFlowId=20&exchangePattern=InOnly')),
    );
    expect(stepIn(flowIn(queueMoved.flows, 13), 131)).toEqual(expect.objectContaining(QUEUE_SINK(20)));
    expect([into(asyncMoved.flows, 4), into(queueMoved.flows, 6)]).toEqual([[20], [20]]);
  });

  it('moves only the hand-overs by the Steps given', () => {
    const forward = routing(5, 'Order forward', 'if', [
      [callFlowSink(52, 2), { rule: 'if', language: 'simple', expression: 'x' }],
      [callFlowSink(53, 2)],
    ]);
    const added = enrich(callFlowSource(200, 'transport=sync'), callFlowSink(201, 2));

    const result = moveOn([store, forward, feed, added], { from: 2, to: 20, stepIds: [52] });

    expect(result.moved).toEqual([forward]);
    expect([stepIn(flowIn(result.flows, 5), 52).options, stepIn(flowIn(result.flows, 5), 53).options]).toEqual([
      'transport=sync&targetFlowId=20&exchangePattern=InOnly',
      'transport=sync&targetFlowId=2&exchangePattern=InOnly',
    ]);
    expect(flowIn(result.flows, 13)).toBe(feed);
  });

  it('moves no Topic Channel, as the senders publish to the Topic, and says so', () => {
    const teller = flow(13, 'Order teller', chain(13, [timer(130), topicSink(131)]));
    const added = enrich(callFlowSource(200, 'transport=sync'), topicSink(201));
    const flows = [topicAudit, teller, added];

    expect(moveOn(flows, { from: 8, to: 20 })).toEqual({
      flows,
      moved: [],
      kept: "A Topic Channel can't be moved, so Order teller still sends to Topic audit.",
    });
    expect(movableSenders(flows.slice(0, 2), {}, { from: 8 })).toEqual({
      senders: [],
      kept: "A Topic Channel can't be moved, so Order teller still sends to Topic audit.",
    });
  });

  it('leaves a Camel route Flow and a Flow the Flow designer cannot edit sending as they do, and moves the others', () => {
    const routes = new Map([
      [100, '<routes xmlns="http://camel.apache.org/schema/spring"><route><from uri="timer:tick"/><to uri="sync:2"/></route></routes>'],
    ]);
    const orderRoute = flow(12, 'Order route', [step(120, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' });
    // Without Links, which the Flow designer can't read as a complete Flow.
    const script = flow(15, 'Order script', [timer(150), step(151, 'SCRIPT', 'groovy'), callFlowSink(152, 2)], { editorType: 'script' });
    const added = enrich(callFlowSource(200, 'transport=sync'), callFlowSink(201, 2));

    const result = moveOn([store, orderRoute, script, feed, added], { from: 2, to: 20 }, routes);

    expect(result.moved).toEqual([feed]);
    expect(result.kept).toBe(
      "Order route is a Camel route Flow, which the canvas doesn't change, so it still sends to Order store. " +
        "Order script still sends to Order store: the Links of Order script don't form a complete Flow. Open it in the Flow editor and save it first.",
    );
    expect(flowIn(result.flows, 15)).toBe(script);
  });

  it('moves nothing when nothing sends to the Flow', () => {
    const flows = [store, intake];

    expect(moveOn(flows, { from: 2, to: 20 })).toEqual({ flows, moved: [] });
  });
});

describe('Camel route Flows', () => {
  const camelRoute = (from: string, ...to: string[]): string =>
    `<routes xmlns="http://camel.apache.org/schema/spring"><route><from uri="${from}"/>${to.map(uri => `<to uri="${uri}"/>`).join('')}</route></routes>`;
  /** A Camel route Flow with one Route Step, numbered id * 10, that holds the Route with the id. */
  const routeFlow = (id: number, name: string, routeId: number, extra: Partial<IStep> = {}): IFlow =>
    flow(id, name, [step(id * 10, 'ROUTE', '', { routeId, ...extra })], { editorType: 'route' });
  const ROUTES = new Map([
    [100, camelRoute('sync:12', 'sync:2')],
    [101, camelRoute('activemq:13')],
    [102, camelRoute('activemq:topic:orders')],
    [103, camelRoute('timer:tick', 'async:4?size=10000&amp;blockWhenFull=true')],
    [104, camelRoute('activemq:queue:16')],
  ]);
  /** Sends to Order store; receives Queue messages without a Connection; listens to Topic orders on Broker 9; receives nothing; receives Queue messages on Broker 9. */
  const orderRoute = routeFlow(12, 'Order route', 100);
  const queueRoute = routeFlow(13, 'Queue route', 101);
  const topicRoute = routeFlow(14, 'Topic route', 102, { connectionId: 9 });
  const timerRoute = routeFlow(15, 'Timer route', 103);
  const brokeredRoute = routeFlow(16, 'Brokered route', 104, { connectionId: 9 });
  const forward = flow(17, 'Order forward', chain(17, [timer(170), callFlowSink(171, 12)]));
  const teller = flow(18, 'Order teller', chain(18, [timer(180), topicSink(181)]));
  const all = [
    intake,
    store,
    check,
    audit,
    orderQueue,
    topicAudit,
    orderRoute,
    queueRoute,
    topicRoute,
    timerRoute,
    brokeredRoute,
    forward,
    teller,
  ];
  const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
  const second: IConnection = { id: 12, name: 'Second broker', type: 'activemq' };
  const gateway: IConnection = { id: 15, name: 'Gateway broker', type: 'Artemis' };

  const drawOnRoutes = (draw: ChannelDraw, brokers: IConnection[] = [], flows = all): ChannelEditResult =>
    editOn(flows, given => drawChannel(given, { 20: handler }, draw, ROUTES, brokers));
  const deleteOnRoutes = (channel: ChannelDelete, flows = all): ChannelEditResult =>
    editOn(flows, given => deleteChannel(given, {}, channel, ROUTES));
  const kindOnRoutes = (flows: IFlow[], change: KindChange, brokers: IConnection[] = []): ChannelEditResult =>
    editOn(flows, given => changeKind(given, {}, change, brokers, ROUTES));
  const channelsWithRoutes = (flows: IFlow[]): Channel[] => loadIntegrationGraph(1, flows, {}, [], ROUTES).channels;

  describe('drawing from a route', () => {
    it('is refused with the <to> to add for the kind the receiver takes in, also from a route that already sends there', () => {
      const changed = 'is a Camel route Flow, so where it sends to is changed in its editor.';
      expect([
        drawOnRoutes({ from: 15, wayOutId: 150, to: 4 }),
        drawOnRoutes({ from: 12, wayOutId: 120, to: 8 }),
        drawOnRoutes({ from: 12, wayOutId: 120, to: 13 }),
        drawOnRoutes({ from: 15, wayOutId: 150, to: 2 }),
        drawOnRoutes({ from: 12, wayOutId: 120, to: 2 }),
      ]).toEqual([
        {
          outcome: 'refused',
          reason: `Timer route ${changed} To send to Order audit, add this <to> to it:`,
          endpoint: '<to uri="async:4?size=10000"/>',
        },
        {
          outcome: 'refused',
          reason: `Order route ${changed} To send to Topic audit, add this <to> to it:`,
          endpoint: '<to uri="activemq:topic:orders"/>',
        },
        {
          outcome: 'refused',
          reason: `Order route ${changed} To send to Queue route, add this <to> to it:`,
          endpoint: '<to uri="activemq:13"/>',
        },
        {
          outcome: 'refused',
          reason: `Timer route ${changed} To send to Order store, add this <to> to it:`,
          endpoint: '<to uri="sync:2"/>',
        },
        {
          outcome: 'refused',
          reason: `Order route ${changed} To send to Order store, add this <to> to it:`,
          endpoint: '<to uri="sync:2"/>',
        },
      ]);
    });

    it('is refused without an Endpoint into a Flow that takes in no messages from Flows', () => {
      const changed = 'is a Camel route Flow, so where it sends to is changed in its editor.';
      expect([
        drawOnRoutes({ from: 12, wayOutId: 120, to: 15 }),
        drawOnRoutes({ from: 12, wayOutId: 120, to: 1 }),
        drawOnRoutes(
          { from: 12, wayOutId: 120, to: 20 },
          [],
          [orderRoute, flow(20, 'Create order', chain(20, [step(200, 'SOURCE', 'rest')]))],
        ),
      ]).toEqual([
        { outcome: 'refused', reason: `Order route ${changed} Timer route receives nothing from other Flows.` },
        { outcome: 'refused', reason: `Order route ${changed} Order intake receives from timer, not from Flows.` },
        {
          outcome: 'refused',
          reason: `Order route ${changed} Create order is the Handler Flow of POST /orders: it receives from its Operation, not from Flows.`,
        },
      ]);
    });
  });

  describe('drawing into a route', () => {
    it('gives the sender the hand-over of the kind the route receives, and leaves the route as it is', () => {
      const result = doneFlows(drawOnRoutes({ from: 3, wayOutId: 30, to: 12 }));

      expect(result.map((f, i) => f !== all[i])).toEqual(all.map(f => f === check));
      expect(newStepsOf(flowIn(result, 3))).toEqual([expect.objectContaining(SYNC_SINK(12))]);
      expect(channelsWithRoutes(result).filter(c => c.from === 3)).toEqual([
        {
          from: 3,
          to: 12,
          kind: 'Sync',
          reply: false,
          fromStepId: newStepsOf(flowIn(result, 3))[0].id,
          wayOutId: newStepsOf(flowIn(result, 3))[0].id,
        },
      ]);
    });

    it('hands over on the queue a route receives on, over the Connection of its Route Step', () => {
      const result = doneFlows(drawOnRoutes({ from: 3, wayOutId: 30, to: 16 }));

      expect(newStepsOf(flowIn(result, 3))).toEqual([expect.objectContaining(QUEUE_SINK(16))]);
      expect(
        channelsWithRoutes(result)
          .filter(c => c.from === 3)
          .map(c => [c.to, c.kind, c.problem]),
      ).toEqual([[16, 'Queue', undefined]]);
    });

    it('hands over on the Topic a route listens to, after a yes that names the other listeners', () => {
      const draw: ChannelDraw = { from: 3, wayOutId: 30, to: 14 };

      expect(drawOnRoutes(draw)).toEqual({
        outcome: 'question',
        question: 'Topic audit listens to Topic orders too, so it also receives every message Order check sends there.',
      });

      const result = doneFlows(drawOnRoutes({ ...draw, confirmed: true }));
      expect(newStepsOf(flowIn(result, 3))).toEqual([expect.objectContaining(TOPIC_SINK)]);
      expect(
        channelsWithRoutes(result)
          .filter(c => c.from === 3)
          .map(c => [c.to, c.kind]),
      ).toEqual([
        [8, 'Topic'],
        [14, 'Topic'],
      ]);
    });

    it('names a route that listens to the Topic of a Visual receiver too', () => {
      expect(drawOnRoutes({ from: 3, wayOutId: 30, to: 8 })).toEqual({
        outcome: 'question',
        question: 'Topic route listens to Topic orders too, so it also receives every message Order check sends there.',
      });
    });

    it('goes over the only Connection to a Broker when the Route Step names none, and is refused without one', () => {
      const draw: ChannelDraw = { from: 3, wayOutId: 30, to: 13 };

      expect(reasonOf(drawOnRoutes(draw))).toBe(NO_BROKER);
      expect(newStepsOf(flowIn(doneFlows(drawOnRoutes(draw, [broker])), 3))).toEqual([expect.objectContaining(QUEUE_SINK(13))]);
    });

    it('asks which Connection to a Broker the route receives on, starting on the Gateway broker, and draws over the one picked', () => {
      const draw: ChannelDraw = { from: 3, wayOutId: 30, to: 13 };

      expect(drawOnRoutes(draw, [broker, second, gateway])).toEqual({
        outcome: 'question',
        question:
          'Queue route is a Camel route Flow that receives Queue messages, and its Route Step names no Connection to a Broker. Choose the Connection to the Broker its queue is on.',
        brokers: { connections: [broker, second, gateway], preselected: 15 },
      });

      const result = doneFlows(drawOnRoutes({ ...draw, connectionId: 12, confirmed: true }, [broker, second, gateway]));
      expect(newStepsOf(flowIn(result, 3))).toEqual([expect.objectContaining({ ...QUEUE_SINK(13), connectionId: 12 })]);
    });

    it('is refused with the <from> to add when the route receives nothing from Flows', () => {
      expect(drawOnRoutes({ from: 3, wayOutId: 30, to: 15 })).toEqual({
        outcome: 'refused',
        reason: 'Timer route receives nothing from other Flows. Add this <from> to it in its editor first, then draw the Channel again.',
        endpoint: '<from uri="sync:15"/>',
      });
    });

    it('is refused when the way out already hands over to the route', () => {
      expect(reasonOf(drawOnRoutes({ from: 17, wayOutId: 171, to: 12 }))).toBe(
        'Order forward already hands over to Order route by this way out.',
      );
    });
  });

  describe('deleting a Channel', () => {
    it('that a route sends is refused with the Endpoint to remove, as the route has it', () => {
      expect([
        reasonOf(deleteOnRoutes({ from: 12, fromStepId: 120, to: 2 })),
        reasonOf(deleteOnRoutes({ from: 15, fromStepId: 150, to: 4 })),
      ]).toEqual([
        'Remove <to uri="sync:2"/> from Order route in its editor.',
        'Remove <to uri="async:4?size=10000&amp;blockWhenFull=true"/> from Timer route in its editor.',
      ]);
    });

    it('of a Visual Flow into a route takes its hand-over away', () => {
      const result = doneFlows(deleteOnRoutes({ from: 17, fromStepId: 171, to: 12 }));

      expect(flowIn(result, 17).steps!.map(s => s.id)).toEqual([170]);
      expect(channelsWithRoutes(result).filter(c => c.from === 17)).toEqual([]);
    });

    it('of a Visual Flow to a Topic a route listens to asks first, as for any other listener', () => {
      const channel: ChannelDelete = { from: 18, fromStepId: 181, to: 14 };

      expect(deleteOnRoutes(channel)).toEqual({
        outcome: 'question',
        question:
          'Deleting this Channel takes away the Step of Order teller that sends to Topic orders, so Topic audit, which listens to it too, stops receiving those messages as well.',
      });
      expect(flowIn(doneFlows(deleteOnRoutes({ ...channel, confirmed: true })), 18).steps!.map(s => s.id)).toEqual([180]);
    });
  });

  describe('changing the kind', () => {
    it('of a route is refused with the <from> to give it', () => {
      const changed = 'Order route is a Camel route Flow, so the kind it receives is changed in its editor.';
      expect([
        kindOnRoutes(all, { flow: 12, kind: 'Async' }),
        kindOnRoutes(all, { flow: 12, kind: 'Queue' }, [broker]),
        kindOnRoutes(all, { flow: 12, kind: 'Topic', topic: 'invoices' }),
        kindOnRoutes(all, { flow: 12, kind: 'Topic', topic: 'in voices' }),
      ]).toEqual([
        {
          outcome: 'refused',
          reason: `${changed} To receive Async messages, give it this <from>:`,
          endpoint: '<from uri="async:12?size=10000"/>',
        },
        { outcome: 'refused', reason: `${changed} To receive Queue messages, give it this <from>:`, endpoint: '<from uri="activemq:12"/>' },
        {
          outcome: 'refused',
          reason: `${changed} To receive Topic messages, give it this <from>:`,
          endpoint: '<from uri="activemq:topic:invoices"/>',
        },
        { outcome: 'refused', reason: changed },
      ]);
    });

    it('of a Visual receiver a route sends to asks first, naming the route, which is then flagged with the new Endpoint', () => {
      const given = [store, orderRoute];
      const routeSentence =
        "Order route is a Camel route Flow, which the canvas doesn't change: change its <to> in its editor afterwards. Until then its Channel is flagged with the Endpoint to use.";

      expect(kindOnRoutes(given, { flow: 2, kind: 'Async' })).toEqual({ outcome: 'question', question: routeSentence });

      const result = doneFlows(kindOnRoutes(given, { flow: 2, kind: 'Async', confirmed: true }));
      expect(result.map((f, i) => f !== given[i])).toEqual([true, false]);
      expect(channelsWithRoutes(result)).toEqual([
        {
          from: 12,
          to: 2,
          kind: 'Async',
          sends: 'Sync',
          reply: false,
          fromStepId: 120,
          wayOutId: 120,
          problem: 'Order route sends Sync messages, but Order store receives Async messages.',
          endpoint: '<to uri="async:2?size=10000"/>',
        },
      ]);
    });

    it('leaves out a route that already sends in the new kind, which then matches', () => {
      const asyncRoute = routeFlow(19, 'Invoice route', 105);
      const routes = new Map([...ROUTES, [105, camelRoute('timer:tock', 'async:2?size=10000')]]);
      const given = [store, orderRoute, asyncRoute];
      const routeSentence =
        "Order route is a Camel route Flow, which the canvas doesn't change: change its <to> in its editor afterwards. Until then its Channel is flagged with the Endpoint to use.";

      expect(editOn(given, flows => changeKind(flows, {}, { flow: 2, kind: 'Async' }, [], routes))).toEqual({
        outcome: 'question',
        question: routeSentence,
      });
    });

    it('names the routes after the Visual senders it rewrites, also when switching to Queue', () => {
      const sender = flow(5, 'Order check', chain(5, [timer(50), callFlowSink(51, 2)]));
      const other = routeFlow(19, 'Invoice route', 105);
      const routes = new Map([...ROUTES, [105, camelRoute('timer:tock', 'sync:2')]]);
      const given = [store, sender, orderRoute, other];

      expect(editOn(given, flows => changeKind(flows, {}, { flow: 2, kind: 'Queue' }, [broker], routes))).toEqual({
        outcome: 'question',
        question:
          "Every Channel into Order store has the same kind. Making it Queue also changes how Order check sends to it. Order route and Invoice route are Camel route Flows, which the canvas doesn't change: change their <to> in their editor afterwards. Until then their Channels are flagged with the Endpoint to use.",
      });
      expect(editOn(given, flows => changeKind(flows, {}, { flow: 2, kind: 'Async' }, [], routes))).toEqual({
        outcome: 'question',
        question:
          "Every Channel into Order store has the same kind. Making it Async also changes how Order check sends to it. Order route and Invoice route are Camel route Flows, which the canvas doesn't change: change their <to> in their editor afterwards. Until then their Channels are flagged with the Endpoint to use.",
      });
    });
  });
});

describe('Topics a Camel route listens or sends to', () => {
  const route = (id: number, name: string, routeId: number): IFlow =>
    flow(id, name, [step(id * 10, 'ROUTE', '', { routeId })], { editorType: 'route' });
  const listening = route(12, 'Audit route', 100);
  const sending = route(13, 'Publish route', 101);
  const routes = new Map([
    [100, '<route><from uri="activemq:topic:orders"/></route>'],
    [101, '<route><from uri="timer:tick"/><to uri="activemq:topic:billing"/></route>'],
  ]);
  const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
  const teller = flow(18, 'Order teller', chain(18, [timer(180), topicSink(181)]));
  const caller = flow(19, 'Order caller', chain(19, [timer(190), callFlowSink(191, 2)]));
  const changeOn = (flows: IFlow[], change: KindChange): ChannelEditResult =>
    editOn(flows, given => changeKind(given, {}, change, [broker], routes));

  it.each<KindChange>([
    { flow: 8, kind: 'Topic', topic: 'invoices' },
    { flow: 8, kind: 'Sync' },
  ])('keep their senders for the route when a Visual listener leaves: %o', change => {
    const given = [topicAudit, teller, listening];

    expect(changeOn(given, change)).toEqual({
      outcome: 'question',
      question: 'Order teller keeps sending to Topic orders for Audit route, so Topic audit no longer receives from it.',
    });

    const result = doneFlows(changeOn(given, { ...change, confirmed: true }));
    expect(result.map((f, i) => f !== given[i])).toEqual([true, false, false]);
    expect(loadIntegrationGraph(1, result, {}, [], routes).channels.map(c => [c.from, c.to])).toEqual([[18, 12]]);
  });

  it('name the route when a receiver joins them', () => {
    const given = [store, caller, listening, sending];
    const joins = 'Every Channel into Order store has the same kind. Making it Topic also changes how Order caller sends to it.';

    expect(changeOn(given, { flow: 2, kind: 'Topic', topic: 'orders' })).toEqual({
      outcome: 'question',
      question: `${joins} Audit route listens to Topic orders too, so it also receives every message Order caller sends there.`,
    });
    expect(changeOn(given, { flow: 2, kind: 'Topic', topic: 'billing' })).toEqual({
      outcome: 'question',
      question: `${joins} Publish route already sends to Topic billing, so Order store receives its messages too.`,
    });
  });

  it('are suggested too', () => {
    expect(topicsInUse([listening, sending, store], routes)).toEqual(['billing', 'orders']);
  });
});

describe('Brokers and Topics to choose from', () => {
  it('takes Connections of type ActiveMQ and Artemis as Connections to a Broker, in any case', () => {
    const connections: IConnection[] = [
      { id: 1, name: 'Broker', type: 'ActiveMQ' },
      { id: 2, name: 'Gateway broker', type: 'ARTEMIS' },
      { id: 3, name: 'Orders database', type: 'JDBC' },
      { id: 4, name: 'Untyped' },
    ];

    expect(brokersOf(connections).map(c => c.id)).toEqual([1, 2]);
  });

  it('knows a Topic name of letters, digits, dots, dashes and underscores', () => {
    expect(['orders', 'Orders.v2-eu_1', '7'].map(validTopicName)).toEqual([true, true, true]);
    expect(['', 'or ders', 'orders?x=1', 'topic:orders', 'ordërs'].map(validTopicName)).toEqual([false, false, false, false, false]);
  });

  it('lists the Topics Flows listen or send to, sorted, once each, without nameless ones', () => {
    const middle = flow(18, 'Order tap', chain(18, [timer(180), step(181, 'ACTION', 'activemq', { uri: 'topic:audit' }), fileSink(182)]));
    const nameless = flow(19, 'Nameless', chain(19, [topicSource(190, 'topic:'), step(191, 'SINK', 'activemq', { uri: 'queue:orders' })]));
    const imported = flow(20, 'Imported', chain(20, [timer(200), step(201, 'SINK', '', { uri: 'activemq:topic:billing' })]));
    const publisher = flow(21, 'Invoice publisher', chain(21, [timer(210), step(211, 'SINK', 'activemq', { uri: 'topic:invoices' })]));

    expect(topicsInUse([topicAudit, orderReport, publisher, middle, nameless, imported, orderQueue, store])).toEqual([
      'audit',
      'billing',
      'invoices',
      'orders',
    ]);
  });
});

describe('Lines to Systems', () => {
  const sap: ISystemPlacement = { id: 20, systemId: 2, name: 'SAP', x: 900, y: 0, lines: [{ id: 6, flowId: 3, direction: 'FROM_FLOW' }] };
  const shop: ISystemPlacement = { id: 10, systemId: 1, name: 'Webshop', lines: [] };
  const placements = [shop, sap];

  it('adds a line to the System, from the System for TO_FLOW, and leaves the other placements as they are', () => {
    const result = drawSystemLine(placements, { systemId: 2, flowId: 3, direction: 'TO_FLOW' }, 'Order store');

    expect(result).toEqual({
      outcome: 'done',
      placements: [
        shop,
        {
          ...sap,
          lines: [
            { id: 6, flowId: 3, direction: 'FROM_FLOW' },
            { flowId: 3, direction: 'TO_FLOW' },
          ],
        },
      ],
    });
    expect(result.outcome === 'done' && result.placements[0]).toBe(shop);
    expect(placements[1].lines.length).toBe(1);
  });

  it('refuses a line that is there already in that direction', () => {
    expect(drawSystemLine(placements, { systemId: 2, flowId: 3, direction: 'FROM_FLOW' }, 'Order store')).toEqual({
      outcome: 'refused',
      reason: 'Order store already sends to SAP.',
    });
  });

  it('reverses a line, unless the reverse is there already', () => {
    expect(reverseSystemLine(placements, { systemId: 2, flowId: 3, direction: 'FROM_FLOW' }, 'Order store')).toEqual({
      outcome: 'done',
      placements: [shop, { ...sap, lines: [{ flowId: 3, direction: 'TO_FLOW' }] }],
    });

    const bothWays = [shop, { ...sap, lines: [...sap.lines, { flowId: 3, direction: 'TO_FLOW' as const }] }];
    expect(reverseSystemLine(bothWays, { systemId: 2, flowId: 3, direction: 'FROM_FLOW' }, 'Order store')).toEqual({
      outcome: 'refused',
      reason: 'SAP already sends to Order store.',
    });
  });

  it('adds a line that enriches next to the lines each way, and refuses it twice', () => {
    const result = drawSystemLine(placements, { systemId: 2, flowId: 3, direction: 'ENRICH' }, 'Order store');

    expect(result).toEqual({
      outcome: 'done',
      placements: [
        shop,
        {
          ...sap,
          lines: [
            { id: 6, flowId: 3, direction: 'FROM_FLOW' },
            { flowId: 3, direction: 'ENRICH' },
          ],
        },
      ],
    });
    expect(
      drawSystemLine(result.outcome === 'done' ? result.placements : [], { systemId: 2, flowId: 3, direction: 'ENRICH' }, 'Order store'),
    ).toEqual({ outcome: 'refused', reason: 'SAP already enriches Order store.' });
  });

  it('does not reverse a line that enriches, which goes both ways', () => {
    const enriching = [shop, { ...sap, lines: [{ flowId: 3, direction: 'ENRICH' as const }] }];

    expect(reverseSystemLine(enriching, { systemId: 2, flowId: 3, direction: 'ENRICH' }, 'Order store')).toEqual({
      outcome: 'refused',
      reason: 'A line that enriches goes both ways.',
    });
  });

  it('deletes only the line in that direction', () => {
    const bothWays = [shop, { ...sap, lines: [...sap.lines, { flowId: 3, direction: 'TO_FLOW' as const }] }];

    expect(deleteSystemLine(bothWays, { systemId: 2, flowId: 3, direction: 'FROM_FLOW' })).toEqual([
      shop,
      { ...sap, lines: [{ flowId: 3, direction: 'TO_FLOW' }] },
    ]);
  });

  it('places a System taken off since the last save as it was saved, with its lines to the Flows still drawn', () => {
    const saved = { ...sap, lines: [...sap.lines, { id: 7, flowId: 99, direction: 'TO_FLOW' as const }] };

    expect(systemToPlace({ id: 2, name: 'SAP S/4', description: 'The ERP' }, saved, new Set([1, 3]))).toEqual({
      ...sap,
      name: 'SAP S/4',
      description: 'The ERP',
    });
    expect(systemToPlace({ id: 4, name: 'CRM' }, undefined, new Set([1, 3]))).toEqual({
      systemId: 4,
      name: 'CRM',
      description: undefined,
      lines: [],
    });
  });
});
