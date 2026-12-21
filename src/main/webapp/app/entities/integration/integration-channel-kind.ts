import { IApiHandler } from 'app/entities/api/api.model';
import { EditResult, FlowGraph, changeComponent, loadFlowGraph, updateStep } from 'app/entities/flow/designer/flow-graph';
import { sourceStepOf } from 'app/entities/flow/flow-status';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { IStep, StepType } from 'app/shared/model/step.model';
import {
  BrokerChoice,
  CALL_FLOW_COMPONENTS,
  CallFlowKind,
  ChannelEditResult,
  HandOverSink,
  QUEUE_COMPONENTS,
  SwitchableKind,
  applyAll,
  brokerFor,
  callFlowComponent,
  done,
  flowOf,
  handOverSink,
  listed,
  listenersOf,
  notEditable,
  receivingEnd,
  refused,
  startOfChoice,
  temporaryIds,
  withTransport,
} from './integration-edit';
import {
  ChannelKind,
  TOPIC_PREFIX,
  endpointOf,
  isRouteFlow,
  loadIntegrationGraph,
  nameOf,
  optionOf,
  readRoutes,
  receivingKind,
  topicName,
} from './integration-graph';
import { RouteHandOver, endpointElement, handOverUri, readRouteFlow } from './integration-route';

/** The Channel kind a receiving Flow is to take in. */
export interface KindChange {
  flow: number;
  kind: SwitchableKind;
  /** The name of the Topic to listen to, as the user typed it; only for Topic. */
  topic?: string;
  /** The Connection to a Broker a Queue or Topic Channel goes over, as the user picked it. */
  connectionId?: number;
  /** The user agreed to change how every sender sends to it, and to what sharing a Topic brings. */
  confirmed?: boolean;
}

/** Channels into one Flow that move to another Flow: every one, or only those handed over by the Steps given. */
export interface ChannelMove {
  /** The Flow the Channels go into now. */
  from: number;
  /** The Flow they go into instead, which receives the same kind; its own Channel into `from` stays. */
  to: number;
  /** When set, only the hand-overs by these Steps move. */
  stepIds?: number[];
}

/** What moving Channels comes to: the Flows with each changed one replaced, the senders that moved, and why any stayed. */
export interface ChannelMoveResult {
  flows: IFlow[];
  moved: IFlow[];
  kept?: string;
}

/**
 * What each kind means, in one plain sentence for whoever picks it, as CONTEXT.md describes a Channel kind. Async says the
 * sender can go on, not that it does, as a Call Flow Action still waits for the answer; Topic says running, as a Flow that is
 * stopped misses what is published meanwhile.
 */
export const CHANNEL_KIND_HINTS: Record<SwitchableKind, string> = {
  Sync: 'The sending Flow waits until the receiving Flow has handled the message.',
  Async: "The message waits in the Gateway's memory until the receiving Flow takes it, so the sending Flow can go on at once.",
  Queue: 'The message waits in a queue on the Broker until the receiving Flow takes it.',
  Topic: 'The message is published on a Topic on the Broker; every running Flow that listens to it gets a copy.',
};

export const TOPIC_NAME_RULE = 'A Topic name has letters, digits, dots, dashes and underscores only.';

/** Whether a Topic can have this name: it becomes the path of `activemq` Steps, where other characters mean more. */
export function validTopicName(name: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(name);
}

/** The names of the Topics any Flow listens or sends to, to suggest one of; a Camel route's are read from `routes`. */
export function topicsInUse(flows: IFlow[], routes = new Map<number, string>()): string[] {
  const reads = readRoutes(flows, routes);
  const names = flows.flatMap(flow => {
    const read = reads.get(flow.id!);
    if (read) {
      return [...(read.receives ? [read.receives] : []), ...read.sends].map(handOver => topicOf(handOver) ?? '');
    }
    const source = sourceStepOf(flow.steps);
    const listened = source && receivingKind(source) === 'Topic' ? [topicName(source)] : [];
    return [...listened, ...(flow.steps ?? []).filter(isTopicSend).map(topicName)];
  });
  return [...new Set(names.filter(name => name))].sort();
}

/**
 * Changes the Channel kind a Flow receives (story 28). All Channels into one Flow share it (ADR 0006), so its Source
 * and the hand-over Step of its sender change together; while another Flow sends to it, that needs a yes first. Multi-sender
 * and shared-Topic rewrites are refused so the user updates them explicitly in the Flow editor.
 */
export function changeKind(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  change: KindChange,
  brokers: IConnection[] = [],
  routes = new Map<number, string>(),
): ChannelEditResult {
  const receiver = flows.find(flow => flow.id === change.flow);
  if (!receiver) {
    return refused(`There is no Flow ${change.flow}.`);
  }
  if (isRouteFlow(receiver)) {
    return routeKindRefusal(receiver, change);
  }
  const receiving = receivingEnd(receiver, handlers[change.flow]);
  if (typeof receiving === 'string') {
    return refused(receiving);
  }
  if (receiving.change?.replaced) {
    return refused(`${nameOf(receiver)} receives from ${endpointOf(receiving.source).component}, not from Flows: it has no Channel kind.`);
  }
  const routeSenders = routesSendingTo(flows, handlers, receiver, routes, change);
  if (change.kind === 'Queue' || change.kind === 'Topic' || receiving.kind === 'Queue' || receiving.kind === 'Topic') {
    return switchBroker(
      flows,
      handlers,
      { receiver, source: receiving.source, kind: receiving.kind },
      change,
      brokers,
      routes,
      routeSenders,
    );
  }
  const kind = change.kind;
  const { source } = receiving;
  const senders = flows.filter(flow => flow !== receiver && callsTo(flow, receiver.id!).length);
  if (senders.length > 1) {
    return refused(
      `Multiple Flows (${listed(senders)}) send to ${nameOf(receiver)}. Change the Channel kind in the Flow editor so each sender is updated explicitly.`,
    );
  }
  const rewritten = rewriteFlows(flows, handlers, receiver, senders, flow => [
    ...(flow === receiver ? endEdits(source, kind, 'concurrentConsumers') : []),
    ...callsTo(flow, receiver.id!).flatMap(step => endEdits(step, kind, 'requestTimeout')),
  ]);
  if (typeof rewritten === 'string') {
    return refused(rewritten);
  }
  if (!rewritten.size) {
    return refused(`${nameOf(receiver)} already receives ${kind} messages.`);
  }
  // A repair may leave some senders as they are: ask only about the ones it rewrites.
  const rewrittenSenders = senders.filter(sender => rewritten.has(sender));
  const sentences = [
    ...(rewrittenSenders.length ? [kindQuestion(receiver, rewrittenSenders, kind)] : []),
    ...routeSendersSentences(routeSenders),
  ];
  return sentences.length && !change.confirmed ? { outcome: 'question', question: sentences.join(' ') } : done(flows, rewritten);
}

/**
 * The senders whose Channels into a Flow can move to another Flow, and a sentence on those that keep sending to it. No
 * Topic Channel moves: its senders publish to the Topic, not to a Flow. A Camel route Flow is never rewritten, and a
 * Flow the Flow designer can't edit is changed in its own editor, so those keep sending as they do.
 */
export function movableSenders(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  { from, to, stepIds }: Omit<ChannelMove, 'to'> & { to?: number },
  routes = new Map<number, string>(),
): { senders: IFlow[]; kept?: string } {
  const receiver = flows.find(flow => flow.id === from);
  if (!receiver) {
    return { senders: [] };
  }
  const channels = loadIntegrationGraph(receiver.integrationId!, flows, handlers, [], routes).channels.filter(
    channel => channel.to === from && channel.from !== from && channel.from !== to && (!stepIds || stepIds.includes(channel.fromStepId)),
  );
  const senders = flows.filter(flow => channels.some(channel => channel.from === flow.id));
  const name = nameOf(receiver);
  if (channels.some(channel => channel.kind === 'Topic')) {
    const send = senders.length > 1 ? 'send' : 'sends';
    return { senders: [], kept: `A Topic Channel can't be moved, so ${listed(senders)} still ${send} to ${name}.` };
  }
  const routed = senders.filter(isRouteFlow);
  const unedited = new Map(
    senders
      .filter(flow => !isRouteFlow(flow))
      .flatMap(flow => {
        const refusal = notEditable(flow, loadFlowGraph(flow, handlers[flow.id!]), `${nameOf(flow)} still sends to ${name}`);
        return refusal ? [[flow, refusal] as const] : [];
      }),
  );
  const kept = [...(routed.length ? [routesKeptSentence(routed, name)] : []), ...unedited.values()];
  return {
    senders: senders.filter(flow => !isRouteFlow(flow) && !unedited.has(flow)),
    ...(kept.length ? { kept: kept.join(' ') } : {}),
  };
}

/**
 * Moves the Channels into one Flow to another that receives the same kind, as for a Flow put in front of it: each
 * sender's hand-over Step names the other Flow, or its queue for Queue, instead, and keeps everything else. A sender
 * that can't be moved keeps sending as it does, which `kept` says. Nothing is saved.
 */
export function moveChannelsInto(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  move: ChannelMove,
  routes = new Map<number, string>(),
): ChannelMoveResult {
  const { senders, kept } = movableSenders(flows, handlers, move, routes);
  const stayed = (why: string | undefined): ChannelMoveResult => ({ flows, moved: [], ...(why ? { kept: why } : {}) });
  const receiver = flows.find(flow => flow.id === move.from);
  if (!receiver || !senders.length) {
    return stayed(kept);
  }
  const receiving = receivingEnd(receiver, handlers[move.from]);
  if (typeof receiving === 'string') {
    return stayed(receiving);
  }
  const end = { receiver, source: receiving.source, kind: receiving.kind };
  const target = receiving.kind === 'Queue' ? 'targetQueueId' : 'targetFlowId';
  const moving = (flow: IFlow): IStep[] =>
    flow === receiver ? [] : handOversInto(flow, end).filter(step => !move.stepIds || move.stepIds.includes(step.id!));
  const rewritten = rewriteFlows(
    flows,
    handlers,
    receiver,
    senders,
    flow =>
      moving(flow).map(step => (g: FlowGraph) => updateStep(g, keyOf(g, step), { options: withOption(step.options, target, move.to) })),
    `The Channels into ${nameOf(receiver)} can't be moved`,
  );
  if (typeof rewritten === 'string') {
    return stayed(rewritten);
  }
  const moved = senders.filter(sender => rewritten.has(sender));
  return { flows: flows.map(flow => rewritten.get(flow) ?? flow), moved, ...(kept ? { kept } : {}) };
}

/**
 * The Source a receiver of the kind takes Channels in with: a queue Source listens on the queue named after its Flow,
 * an activemq one on the Topic of that name. A Flow added on the canvas starts with it too (role-flow.ts).
 */
export function receiverSource(kind: SwitchableKind, connectionId: number | undefined, topic?: string): HandOverSink {
  if (kind === 'Queue') {
    return { componentType: 'queue', options: undefined, connectionId };
  }
  if (kind === 'Topic') {
    return { componentType: 'activemq', uri: `${TOPIC_PREFIX}${topic}`, options: undefined, connectionId };
  }
  return { componentType: callFlowComponent(kind), options: `transport=${kind.toLowerCase()}` };
}

type Edit = (graph: FlowGraph) => EditResult;

/** The receiving Flow, its Source and the kind that Source takes in. */
interface ReceiverEnd {
  receiver: IFlow;
  source: IStep;
  kind: ChannelKind;
}

/** The name of the Topic a route hands over on; undefined for any other kind. */
function topicOf({ kind, target }: RouteHandOver): string | undefined {
  return kind === 'Topic' ? target.slice(TOPIC_PREFIX.length) : undefined;
}

/** A Camel route receives by the `<from>` of its route, so its kind is changed there; this gives the one to use. */
function routeKindRefusal(receiver: IFlow, { kind, topic }: KindChange): ChannelEditResult {
  const changed = `${nameOf(receiver)} is a Camel route Flow, so the kind it receives is changed in its editor.`;
  if (kind === 'Topic' && !validTopicName(topic ?? '')) {
    return refused(changed);
  }
  return refused(
    `${changed} To receive ${kind} messages, give it this <from>:`,
    endpointElement('from', handOverUri(kind, receiver.id!, topic)),
  );
}

/**
 * The Camel route Flows that send to the receiver and won't match its new kind: they keep sending as they do. A route
 * that already hands over in the new kind, on the new Topic for a Topic, matches once the kind changes.
 */
function routesSendingTo(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  receiver: IFlow,
  routes: Map<number, string>,
  { kind, topic }: KindChange,
): IFlow[] {
  if (!routes.size) {
    return [];
  }
  const channels = loadIntegrationGraph(receiver.integrationId!, flows, handlers, [], routes).channels;
  const target = kind === 'Topic' ? `${TOPIC_PREFIX}${topic}` : String(receiver.id);
  const matches = (flow: IFlow): boolean => readRouteFlow(flow, routes).sends.some(send => send.kind === kind && send.target === target);
  return flows.filter(
    flow => flow !== receiver && isRouteFlow(flow) && channels.some(c => c.from === flow.id && c.to === receiver.id) && !matches(flow),
  );
}

function routeSendersSentences(routeSenders: IFlow[]): string[] {
  if (!routeSenders.length) {
    return [];
  }
  const many = routeSenders.length > 1;
  const their = many ? 'their' : 'its';
  return [
    `${listed(routeSenders)} ${many ? 'are Camel route Flows' : 'is a Camel route Flow'}, which the canvas doesn't change: change ${their} <to> in ${their} editor afterwards. Until then ${many ? 'their Channels are' : 'its Channel is'} flagged with the Endpoint to use.`,
  ];
}

/**
 * Switches a receiver to, from or between Queue and Topic: its Source and its single sender's hand-over become the
 * ends of the new kind. Multi-sender and shared-Topic-with-sender rewrites are refused so the user updates them
 * explicitly in the Flow editor.
 */
function switchBroker(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  end: ReceiverEnd,
  change: KindChange,
  brokers: IConnection[],
  routes: Map<number, string>,
  routeSenders: IFlow[],
): ChannelEditResult {
  const { receiver, source } = end;
  const senders = flows.filter(flow => flow !== receiver && handOversInto(flow, end).length);
  if (senders.length > 1) {
    return refused(
      `Multiple Flows (${listed(senders)}) send to ${nameOf(receiver)}. Change the Channel kind in the Flow editor so each sender is updated explicitly.`,
    );
  }
  const listeners = end.kind === 'Topic' ? listenersOf(flows, receiver, endpointOf(source).path, routes) : [];
  if (senders.length > 0 && listeners.length > 0) {
    return refused(`Other Flows (${listed(listeners)}) also listen to Topic ${topicName(source)}. Change the Topic in the Flow editor.`);
  }
  const handOvers = (flow: IFlow): IStep[] => handOversInto(flow, end);
  // The receiver may also send to itself.
  const moving = [receiver, ...senders].filter(flow => handOvers(flow).length);
  const refusal = sameEndRefusal(end, change) ?? senderRefusal(end, change, moving, handOvers);
  if (refusal) {
    return refused(refusal);
  }
  const rename = end.kind === 'Topic' && change.kind === 'Topic';
  const onBroker = !rename && (change.kind === 'Queue' || change.kind === 'Topic');
  const broker = onBroker ? brokerFor(change.connectionId, brokers) : undefined;
  if (typeof broker === 'string') {
    return refused(broker);
  }
  const preselected = startOfChoice(source, brokers);
  // Written before asking, so a switch that is refused never asks first; any of the Connections will do for that.
  const connectionId = rename ? source.connectionId : onBroker ? (broker ?? preselected ?? brokers[0].id) : undefined;
  const newSource = receiverSource(change.kind, connectionId, change.topic);
  // A new name changes nothing else about how the Source listens to its Topic.
  const sourceEnd = rename ? { ...newSource, options: source.options } : newSource;
  const sink = handOverSink({ kind: change.kind, source: newSource, asks: false }, receiver.id!);
  const rewritten = rewriteFlows(flows, handlers, receiver, senders, flow => [
    ...(flow === receiver ? becomes(source, sourceEnd) : []),
    ...handOvers(flow).flatMap(step => becomes(step, sink)),
  ]);
  if (typeof rewritten === 'string') {
    return refused(rewritten);
  }
  const choice = onBroker && broker === undefined ? { connections: brokers, preselected } : undefined;
  const sentences = [
    ...leaveSentences(end, change, senders),
    ...(change.kind === 'Topic' ? joinSentences(flows, receiver, senders, change.topic!, routes) : []),
    ...routeSendersSentences(routeSenders),
  ];
  return choice || (sentences.length && !change.confirmed)
    ? brokerQuestion(receiver, change.kind, sentences, choice)
    : done(flows, rewritten);
}

/** The Steps of a Flow that hand over to the receiver in the kind it takes in now. */
function handOversInto(flow: IFlow, { receiver, source, kind }: ReceiverEnd): IStep[] {
  if (kind === 'Topic') {
    return topicSends(flow, endpointOf(source).path);
  }
  return kind === 'Queue' ? queuesTo(flow, receiver.id!) : callsTo(flow, receiver.id!);
}

function routesKeptSentence(routed: IFlow[], receiver: string): string {
  return routed.length > 1
    ? `${listed(routed)} are Camel route Flows, which the canvas doesn't change, so they still send to ${receiver}.`
    : `${listed(routed)} is a Camel route Flow, which the canvas doesn't change, so it still sends to ${receiver}.`;
}

/** The options with the key set to the value in place of what it was. */
function withOption(options: string | undefined, key: string, value: number): string {
  return (options ?? '')
    .split('&')
    .map(option => (option.startsWith(`${key}=`) ? `${key}=${value}` : option))
    .join('&');
}

/** Why the receiver can't take the kind in: the Topic's name can't be used, or it takes that in already. */
function sameEndRefusal({ receiver, source, kind }: ReceiverEnd, change: KindChange): string | undefined {
  if (change.kind === 'Topic' && !validTopicName(change.topic ?? '')) {
    return TOPIC_NAME_RULE;
  }
  if (change.kind === 'Topic' && kind === 'Topic' && topicName(source) === change.topic) {
    return `${nameOf(receiver)} already listens to Topic ${change.topic}.`;
  }
  return kind === 'Queue' && change.kind === 'Queue' ? `${nameOf(receiver)} already receives Queue messages.` : undefined;
}

/** Why the Flows whose hand-overs move along can't: one waits for the answer, or would get its own messages back. */
function senderRefusal(end: ReceiverEnd, change: KindChange, moving: IFlow[], handOvers: (flow: IFlow) => IStep[]): string | undefined {
  const waiting = moving.filter(flow => handOvers(flow).some(step => step.stepType === StepType.ACTION));
  if (waiting.length) {
    return waitingRefusal(end, waiting, change.kind);
  }
  return change.kind === 'Topic' ? echoRefusal(end.receiver, moving, change.topic!) : undefined;
}

/**
 * A sender waits for the answer by an Action; a Step that sends to a Topic as an Action does so from the middle of its Flow.
 * Switching to Queue is refused while one waits because the canvas draws a waiting hand-over as Sync or Async only.
 */
function waitingRefusal({ receiver, source, kind }: ReceiverEnd, waiting: IFlow[], to: SwitchableKind): string {
  const many = waiting.length > 1;
  const waits = many ? 'wait' : 'waits';
  if (kind === 'Topic') {
    return `${listed(waiting)} ${many ? 'send' : 'sends'} to Topic ${topicName(source)} from a Step in the middle of the Flow, so the Channel kind of ${nameOf(receiver)} is changed in the Flow editor for now.`;
  }
  if (to === 'Queue') {
    return `${nameOf(receiver)} can't receive Queue messages while ${listed(waiting)} ${waits} for its answer: on the canvas a Flow waits for an answer over Sync or Async only.`;
  }
  if (to === 'Topic') {
    return `${nameOf(receiver)} can't receive Topic messages while ${listed(waiting)} ${waits} for its answer: a Topic gives no answer.`;
  }
  return `${listed(waiting)} ${waits} for the answer of ${nameOf(receiver)} over its queue, so its Channel kind is changed in the Flow editor for now.`;
}

/** Why a Topic would bring a Flow its own messages back: it is to send to a Topic it listens to. */
function echoRefusal(receiver: IFlow, moving: IFlow[], topic: string): string | undefined {
  const path = `${TOPIC_PREFIX}${topic}`;
  if (moving.includes(receiver) || topicSends(receiver, path).length) {
    return `${nameOf(receiver)} sends to Topic ${topic} itself, so every message it sends there would come back to it.`;
  }
  const echoing = moving.filter(flow => listensOn(flow, path));
  const many = echoing.length > 1;
  return echoing.length
    ? `${listed(echoing)} ${many ? 'listen' : 'listens'} to Topic ${topic} ${many ? 'themselves' : 'itself'}, so every message ${many ? 'they send' : 'it sends'} there would come back to ${many ? 'them' : 'it'}.`
    : undefined;
}

/** What the switch does to the sender: it moves along to the new kind. */
function leaveSentences({ receiver, source, kind }: ReceiverEnd, change: KindChange, senders: IFlow[]): string[] {
  if (!senders.length) {
    return [];
  }
  if (kind === 'Topic' && change.kind === 'Topic') {
    return [
      `${nameOf(receiver)} is the only Flow that listens to Topic ${topicName(source)}, so ${listed(senders)} moves to Topic ${change.topic} with it.`,
    ];
  }
  return [kindQuestion(receiver, senders, change.kind)];
}

/** What joining a Topic brings: its listeners get what the senders moving along send, and the receiver what others send there. */
function joinSentences(flows: IFlow[], receiver: IFlow, moving: IFlow[], topic: string, routes: Map<number, string>): string[] {
  const path = `${TOPIC_PREFIX}${topic}`;
  const listeners = listenersOf(flows, receiver, path, routes);
  const reads = readRoutes(flows, routes);
  const sending = flows.filter(
    flow => flow !== receiver && (topicSends(flow, path).length || reads.get(flow.id!)?.sends.some(send => send.target === path)),
  );
  const [manyListen, manyMove, manySend] = [listeners.length > 1, moving.length > 1, sending.length > 1];
  const shared =
    listeners.length && moving.length
      ? `${listed(listeners)} ${manyListen ? 'listen' : 'listens'} to Topic ${topic} too, so ${manyListen ? 'they' : 'it'} also ${manyListen ? 'receive' : 'receives'} every message ${listed(moving)} ${manyMove ? 'send' : 'sends'} there.`
      : undefined;
  const received = sending.length
    ? `${listed(sending)} already ${manySend ? 'send' : 'sends'} to Topic ${topic}, so ${nameOf(receiver)} receives ${manySend ? 'their' : 'its'} messages too.`
    : undefined;
  return [shared, received].filter((sentence): sentence is string => !!sentence);
}

function brokerQuestion(receiver: IFlow, kind: SwitchableKind, sentences: string[], choice: BrokerChoice | undefined): ChannelEditResult {
  const said = sentences.length ? sentences.join(' ') : `${nameOf(receiver)} is to receive ${kind} messages.`;
  const on = kind === 'Topic' ? 'Topic' : 'queue';
  return choice
    ? { outcome: 'question', question: `${said} Choose the Connection to the Broker its ${on} is on.`, brokers: choice }
    : { outcome: 'question', question: said };
}

/** Makes a Step the end given, in place; what the old end was set to means nothing to the new Component. */
function becomes(step: IStep, { componentType, ...settings }: HandOverSink): Edit[] {
  return [
    (g: FlowGraph) => changeComponent(g, keyOf(g, step), componentType),
    (g: FlowGraph) => updateStep(g, keyOf(g, step), { uri: undefined, connectionId: undefined, ...settings }),
  ];
}

/**
 * Only for use inside an `Edit`, which is made after `notEditable`: the graph leaves out a Step the Flow designer can't
 * edit, such as an old FROM Source.
 */
function keyOf(graph: FlowGraph, step: IStep): string {
  return graph.steps.find(held => held.id === step.id)!.key;
}

/** Applies the edits each Flow needs, the receiver's first, and returns the Flows that changed; a string says why not. */
function rewriteFlows(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  receiver: IFlow,
  senders: IFlow[],
  editsOf: (flow: IFlow) => Edit[],
  what = `The Channel kind of ${nameOf(receiver)} can't be changed`,
): Map<IFlow, IFlow> | string {
  const nextId = temporaryIds(flows);
  const changed = new Map<IFlow, IFlow>();
  // The receiver may also send to itself.
  for (const flow of [receiver, ...senders]) {
    const edits = editsOf(flow);
    if (!edits.length) {
      continue;
    }
    const graph = loadFlowGraph(flow, handlers[flow.id!]);
    const refusal = notEditable(flow, graph, what);
    if (refusal) {
      return refusal;
    }
    const result = applyAll(graph, edits);
    if (result.outcome === 'rejected') {
      return `${what}: ${result.reason}`;
    }
    changed.set(flow, flowOf(flow, result.graph, nextId));
  }
  return changed;
}

/**
 * Makes a Step a Call Flow end of the kind: its Component and transport; every other option stays, except
 * `asyncOnly`, which only the Async Component knows. No edit when the Step already is such an end.
 */
function endEdits(step: IStep, kind: CallFlowKind, asyncOnly: string): Edit[] {
  const componentType = callFlowComponent(kind);
  const options = withTransport(step.options, kind, kind === 'Sync' ? [asyncOnly] : []);
  return [
    ...(step.componentType === componentType ? [] : [(g: FlowGraph) => changeComponent(g, keyOf(g, step), componentType)]),
    ...(step.options === options ? [] : [(g: FlowGraph) => updateStep(g, keyOf(g, step), { options })]),
  ];
}

/** The Steps of a Flow that hand over to the receiver by Call Flow, as a Sink or as an Action that waits for the answer. */
function callsTo(flow: IFlow, receiverId: number): IStep[] {
  return handOversTo(flow, CALL_FLOW_COMPONENTS, 'targetFlowId', receiverId);
}

/** The Steps of a Flow that hand over to the receiver's queue, as a Sink or as an Action that waits for the answer. */
function queuesTo(flow: IFlow, receiverId: number): IStep[] {
  return handOversTo(flow, QUEUE_COMPONENTS, 'targetQueueId', receiverId);
}

/** The Steps of a Flow that send to the Topic on this path, as a Sink or from a Step in the middle of the Flow. */
function topicSends(flow: IFlow, path: string): IStep[] {
  return (flow.steps ?? []).filter(step => isTopicSend(step) && endpointOf(step).path === path);
}

function isTopicSend(step: IStep): boolean {
  const { component, path } = endpointOf(step);
  return (
    (step.stepType === StepType.ACTION || step.stepType === StepType.SINK) && component === 'activemq' && path.startsWith(TOPIC_PREFIX)
  );
}

function handOversTo(flow: IFlow, components: string[], target: string, receiverId: number): IStep[] {
  return (flow.steps ?? []).filter(
    step =>
      (step.stepType === StepType.ACTION || step.stepType === StepType.SINK) &&
      components.includes(endpointOf(step).component) &&
      optionOf(step.options, target) === String(receiverId),
  );
}

function kindQuestion(receiver: IFlow, senders: IFlow[], kind: SwitchableKind): string {
  return `Every Channel into ${nameOf(receiver)} has the same kind. Making it ${kind} also changes how ${listed(senders)} ${senders.length > 1 ? 'send' : 'sends'} to it.`;
}

function listensOn(flow: IFlow, topicPath: string): boolean {
  const source = sourceStepOf(flow.steps);
  return !!source && endpointOf(source).component === 'activemq' && endpointOf(source).path === topicPath;
}
