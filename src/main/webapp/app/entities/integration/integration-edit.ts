import { IApiHandler } from 'app/entities/api/api.model';
import {
  DesignStep,
  EditResult,
  FlowGraph,
  StepSettings,
  addBranch,
  appendStep,
  changeComponent,
  clearStep,
  deleteBranch,
  deleteStep,
  insertStep,
  isResponse,
  linksToSave,
  loadFlowGraph,
  opensOnCanvas,
  problems,
  renameStep,
  routerKind,
  routerOf,
  stepsToSave,
  updateStep,
} from 'app/entities/flow/designer/flow-graph';
import { sourceStepOf } from 'app/entities/flow/flow-status';
import { STARTER_FLOW, STARTER_SOURCE } from 'app/entities/flow/templates/starter-flow';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { ISystem, ISystemPlacement, LineDirection } from 'app/shared/model/integration.model';
import { IStep, StepType } from 'app/shared/model/step.model';
import {
  Channel,
  ChannelKind,
  FAN_OUT_ROUTER,
  SystemLine,
  TOPIC_PREFIX,
  endpointOf,
  isRouteFlow,
  listens,
  listensOn,
  loadIntegrationGraph,
  nameOf,
  optionOf,
  readRoutes,
  receivingKind,
  topicName,
  waysOutOf,
} from './integration-graph';
import { RouteHandOver, endpointElement, handOverUri, readRouteFlow } from './integration-route';

/** What drawing, deleting or changing the kind of a Channel comes to. */
export type ChannelEditResult =
  /** `flows` is the input with each changed Flow replaced by a new object; every other Flow is the same object. */
  | { outcome: 'done'; flows: IFlow[] }
  /**
   * The edit needs a yes first: ask this, then make the same edit again with `confirmed`. With `brokers`, the yes also
   * picks one of those Connections, which the edit is made again with.
   */
  | { outcome: 'question'; question: string; brokers?: BrokerChoice }
  /** With `endpoint` when a Camel route has to change instead, as the canvas never rewrites one: the Endpoint to put in it. */
  | { outcome: 'refused'; reason: string; endpoint?: string };

/** The Connections to a Broker to pick one of; `preselected` is the one the receiver's Source already uses. */
export interface BrokerChoice {
  connections: IConnection[];
  preselected?: number;
}

/** A Channel the user drew: from a way out of one Flow to another Flow. */
export interface ChannelDraw {
  from: number;
  wayOutId: number;
  to: number;
  /** The user agreed to replace the receiver's Source, or to send to a Topic other Flows listen to as well. */
  confirmed?: boolean;
  /**
   * The Connection to a Broker the user picked for a Queue or Topic Channel into a Camel route Flow whose Route Step
   * names none.
   */
  connectionId?: number;
}

/** The Channel to delete, as the Integration graph reads it. */
export type ChannelDelete = Pick<Channel, 'from' | 'fromStepId' | 'to'> &
  // Which of the sends of a Route Step to the same Flow it is; left out, the first.
  Partial<Pick<Channel, 'kind' | 'sends' | 'reply'>> & {
    /** The user agreed that the other Flows listening to the same Topic stop receiving from this sender too. */
    confirmed?: boolean;
  };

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

export type CallFlowKind = Extract<ChannelKind, 'Sync' | 'Async'>;

/** The kinds a receiver is switched to: every Channel kind. A Topic also needs its name. */
export type SwitchableKind = ChannelKind;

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

/** Why Queue and Topic can't be chosen: no Connection exists that a queue or activemq Step can use. */
export const NO_BROKER = 'Queue and Topic need a Connection to a Broker. Add one under Connections.';

/** The Connection the Gateway makes to its own Broker at first start (GatewayConventions.BROKER_CONNECTION). */
const GATEWAY_BROKER = 'Gateway broker';

export const TOPIC_NAME_RULE = 'A Topic name has letters, digits, dots, dashes and underscores only.';

/** The Connections a Queue or Topic Channel can go over: those to a Broker of type ActiveMQ or Artemis. */
export function brokersOf<T extends IConnection>(connections: T[]): T[] {
  return connections.filter(connection => ['activemq', 'artemis'].includes(connection.type?.toLowerCase() ?? ''));
}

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

/** How the receiver's Source has to change; a field left out stays as it is. */
interface SourceChange {
  componentType?: string;
  options?: string;
  /** The Source took no messages from Flows: it becomes a Call Flow Source without any other setting. */
  replaced?: boolean;
}

/** How the receiver takes the Channel in. */
interface Receiving {
  kind: ChannelKind;
  source: IStep;
  /** Unset when the Source already takes this Channel in a form the runtime starts. */
  change?: SourceChange;
  /** Replacing this Source loses what the user set up, so it needs a yes first. */
  asks: boolean;
  /** The Connections to pick the one from that the sender reaches a Camel route Flow's Broker by. */
  choice?: BrokerChoice;
}

/**
 * The Call Flow component of a kind, on both ends of the Channel. The runtime's flowlink-async adds queue settings to
 * its endpoint that a Sync one does not take, so each kind has its own.
 */
function callFlowComponent(kind: CallFlowKind): string {
  return kind === 'Async' ? 'flowlink-async' : 'flowlink';
}

const CALL_FLOW_COMPONENTS = ['flowlink', 'flowlink-async'];
export const QUEUE_COMPONENTS = ['queue', 'queue-async'];

const refused = (reason: string, endpoint?: string): ChannelEditResult =>
  endpoint ? { outcome: 'refused', reason, endpoint } : { outcome: 'refused', reason };

const done = (flows: IFlow[], changed: Map<IFlow, IFlow>): ChannelEditResult => ({
  outcome: 'done',
  flows: flows.map(flow => changed.get(flow) ?? flow),
});

/**
 * Draws a Channel from a way out of one Flow to another Flow, as edits of the Flows that hold it (ADR 0006): the
 * sender gets one more hand-over, keeping what it did, and the receiver's Source is made to take it in. Nothing is
 * saved; the Flows that changed come back as new objects, with new Steps under temporary negative ids. A Camel route
 * Flow, read from the XML of its Routes in `routes`, is never rewritten: drawing from one is refused with the `<to>` to
 * add, and drawing into one hands over in the kind it receives, over one of the `brokers` for Queue and Topic when its
 * Route Step names no Connection.
 */
export function drawChannel(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  draw: ChannelDraw,
  routes = new Map<number, string>(),
  brokers: IConnection[] = [],
): ChannelEditResult {
  const sender = flows.find(flow => flow.id === draw.from);
  const receiver = flows.find(flow => flow.id === draw.to);
  if (!sender || !receiver) {
    return refused(`There is no Flow ${sender ? draw.to : draw.from}.`);
  }
  if (sender === receiver) {
    return refused(`${nameOf(sender)} can't send to itself.`);
  }
  if (isRouteFlow(sender)) {
    return routeSenderRefusal(sender, receiver, handlers[draw.to], routes);
  }
  const senderGraph = loadFlowGraph(sender, handlers[draw.from]);
  const end = senderGraph.steps.find(step => step.id === draw.wayOutId);
  if (!end || !waysOutOf(senderGraph).some(wayOut => wayOut.id === draw.wayOutId)) {
    return refused(`${nameOf(sender)} has no such way out.`);
  }
  const receiving = isRouteFlow(receiver)
    ? routeReceiving(receiver, routes, draw.connectionId, brokers)
    : receivingEnd(receiver, handlers[draw.to]);
  if (typeof receiving === 'string') {
    return refused(receiving);
  }
  if ('outcome' in receiving) {
    return receiving;
  }
  const receiverGraph = loadFlowGraph(receiver);
  const refusal =
    brokerRefusal(sender, receiver, receiving) ??
    alreadySends(flows, handlers, draw, sender, receiver, routes) ??
    notEditable(sender, senderGraph, `${nameOf(sender)} can't send to ${nameOf(receiver)}`) ??
    (receiving.change
      ? notEditable(receiver, receiverGraph, `The Source of ${nameOf(receiver)} can't be changed to take messages from Flows`)
      : undefined);
  if (refusal) {
    return refused(refusal);
  }
  // Made before asking, so a draw that is refused never asks first.
  const result = drawn(flows, { flow: sender, graph: senderGraph, end }, { flow: receiver, graph: receiverGraph, receiving });
  if (result.outcome !== 'done') {
    return result;
  }
  if (receiving.choice) {
    return routeBrokerQuestion(flows, sender, receiver, receiving, routes);
  }
  if (draw.confirmed) {
    return result;
  }
  return (
    (receiving.asks ? replaceQuestion(receiver, receiving.source) : sharedTopicQuestion(flows, sender, receiver, receiving, routes)) ??
    result
  );
}

/** Where a Camel route sends to is changed in its editor, so drawing from one gives the `<to>` to add for the receiver. */
function routeSenderRefusal(
  sender: IFlow,
  receiver: IFlow,
  handler: IApiHandler | undefined,
  routes: Map<number, string>,
): ChannelEditResult {
  const changed = `${nameOf(sender)} is a Camel route Flow, so where it sends to is changed in its editor.`;
  const takes = takenIn(receiver, handler, routes);
  if (typeof takes === 'string') {
    return refused(`${changed} ${takes}`);
  }
  return refused(
    `${changed} To send to ${nameOf(receiver)}, add this <to> to it:`,
    endpointElement('to', handOverUri(takes.kind, receiver.id!, takes.topic)),
  );
}

/** The kind a Flow takes in from Flows, with its Topic's name; a string says why it takes in none. */
function takenIn(
  receiver: IFlow,
  handler: IApiHandler | undefined,
  routes: Map<number, string>,
): { kind: ChannelKind; topic?: string } | string {
  const name = nameOf(receiver);
  if (isRouteFlow(receiver)) {
    const receives = readRouteFlow(receiver, routes).receives;
    return receives ? { kind: receives.kind, topic: topicOf(receives) } : `${name} receives nothing from other Flows.`;
  }
  const receiving = receivingEnd(receiver, handler);
  if (typeof receiving === 'string') {
    return receiving;
  }
  const { kind, source, change } = receiving;
  if (change?.replaced) {
    return `${name} receives from ${endpointOf(source).component}, not from Flows.`;
  }
  if (kind === 'Topic' && !topicName(source)) {
    return `${name} listens to a Topic without a name: give its Source a Topic name in the Flow editor first.`;
  }
  return kind === 'Topic' ? { kind, topic: topicName(source) } : { kind };
}

/** The name of the Topic a route hands over on; undefined for any other kind. */
function topicOf({ kind, target }: RouteHandOver): string | undefined {
  return kind === 'Topic' ? target.slice(TOPIC_PREFIX.length) : undefined;
}

/**
 * How a Camel route Flow takes the Channel in: in the kind its `<from>` receives, which drawing never changes. A Queue
 * or Topic Channel goes over the Connection its Route Step names; without one, over the one picked, the only one, or,
 * while there is a choice to make, the one a choice starts on. A route that receives nothing is refused with the
 * `<from>` to add, of the kind a Visual receiver would start with.
 */
function routeReceiving(
  receiver: IFlow,
  routes: Map<number, string>,
  picked: number | undefined,
  brokers: IConnection[],
): Receiving | ChannelEditResult {
  const receives = readRouteFlow(receiver, routes).receives;
  if (!receives) {
    return refused(
      `${nameOf(receiver)} receives nothing from other Flows. Add this <from> to it in its editor first, then draw the Channel again.`,
      endpointElement('from', handOverUri('Sync', receiver.id!)),
    );
  }
  const { kind } = receives;
  const topic = topicOf(receives);
  const connectionId = receiver.steps?.find(step => step.id === receives.stepId)?.connectionId;
  const source: IStep = topic ? { componentType: 'activemq', uri: receives.target, connectionId } : { connectionId };
  if ((kind !== 'Queue' && kind !== 'Topic') || connectionId) {
    return { kind, source, asks: false };
  }
  const broker = brokerFor(picked, brokers);
  if (typeof broker === 'string') {
    return refused(broker);
  }
  const preselected = startOfChoice(source, brokers);
  const onBroker = { ...source, connectionId: broker ?? preselected ?? brokers[0].id };
  return { kind, source: onBroker, asks: false, choice: broker === undefined ? { connections: brokers, preselected } : undefined };
}

/** Asks which Broker a route's queue or Topic is on, after what sending to a shared Topic brings. */
function routeBrokerQuestion(
  flows: IFlow[],
  sender: IFlow,
  receiver: IFlow,
  receiving: Receiving,
  routes: Map<number, string>,
): ChannelEditResult {
  const shared = sharedTopicQuestion(flows, sender, receiver, receiving, routes);
  const on = receiving.kind === 'Topic' ? `Topic ${topicName(receiving.source)} is` : 'its queue is';
  const question = `${nameOf(receiver)} is a Camel route Flow that receives ${receiving.kind} messages, and its Route Step names no Connection to a Broker. Choose the Connection to the Broker ${on} on.`;
  return {
    outcome: 'question',
    question: shared?.outcome === 'question' ? `${shared.question} ${question}` : question,
    brokers: receiving.choice,
  };
}

function replaceQuestion(receiver: IFlow, source: IStep): ChannelEditResult {
  return {
    outcome: 'question',
    question: `${nameOf(receiver)} receives from ${endpointOf(source).component}. Drawing this Channel replaces its Source by one that receives from Flows, and what that Source was set to is lost.`,
  };
}

/** A Topic is shared: every other Flow that listens to it gets what the sender sends there too. */
function sharedTopicQuestion(
  flows: IFlow[],
  sender: IFlow,
  receiver: IFlow,
  { kind, source }: Receiving,
  routes: Map<number, string>,
): ChannelEditResult | undefined {
  const others = kind === 'Topic' ? listenersOf(flows, receiver, endpointOf(source).path, routes).filter(flow => flow !== sender) : [];
  if (!others.length) {
    return undefined;
  }
  const many = others.length > 1;
  return {
    outcome: 'question',
    question: `${listed(others)} ${many ? 'listen' : 'listens'} to Topic ${topicName(source)} too, so ${many ? 'they' : 'it'} also ${many ? 'receive' : 'receives'} every message ${nameOf(sender)} sends there.`,
  };
}

/** Why a Queue or Topic Channel can't be drawn yet: the sender needs the receiver's Broker, and the Topic a name. */
function brokerRefusal(sender: IFlow, receiver: IFlow, { kind, source }: Receiving): string | undefined {
  if (kind !== 'Queue' && kind !== 'Topic') {
    return undefined;
  }
  if (!source.connectionId) {
    return `${nameOf(receiver)} has no Connection to a Broker yet: choose one for its Source in the Flow editor first.`;
  }
  if (kind === 'Topic' && !topicName(source)) {
    return `${nameOf(receiver)} listens to a Topic without a name: give its Source a Topic name in the Flow editor first.`;
  }
  if (kind === 'Topic' && listensOn(sender, endpointOf(source).path)) {
    return `${nameOf(sender)} listens to Topic ${topicName(source)} itself, so every message it sends there would come back to it.`;
  }
  return undefined;
}

/** What the receiver's Source sets (ADR 0006), and how it has to change; a string says why it can't receive. */
function receivingEnd(receiver: IFlow, handler: IApiHandler | undefined): Receiving | string {
  const name = nameOf(receiver);
  if (handler) {
    return `${name} is the Handler Flow of ${handler.method} ${handler.fullPath}: it receives from its Operation, not from Flows.`;
  }
  const source = sourceStepOf(receiver.steps);
  if (!source) {
    return `${name} has no Source to take messages in.`;
  }
  const kind = receivingKind(source);
  if (kind === 'Queue' || kind === 'Topic') {
    // It takes messages from the Broker as it is: the sender is made to fit it.
    return { kind, source, asks: false };
  }
  if (!kind) {
    const change = { componentType: callFlowComponent('Sync'), options: 'transport=sync', replaced: true };
    return { kind: 'Sync', source, change, asks: !isStarterSource(source) };
  }
  // The runtime starts no Call Flow Source without a transport, nor one whose component is not that of its kind.
  const componentType = endpointOf(source).component !== callFlowComponent(kind) ? callFlowComponent(kind) : undefined;
  const options = optionOf(source.options, 'transport') ? undefined : withTransport(source.options, kind);
  return { kind, source, change: componentType || options ? { componentType, options } : undefined, asks: false };
}

/** The Source every new Flow starts with, as it was created: replacing it loses nothing the user set up. */
function isStarterSource(source: IStep): boolean {
  return (
    source.componentType === STARTER_SOURCE.componentType && source.uri === STARTER_SOURCE.uri && source.options === STARTER_SOURCE.options
  );
}

/** The Sink every new Action and Sink Flow ends in, as it was created: replacing it loses nothing the user set up. */
function isStarterSink(sink: DesignStep): boolean {
  const starter = STARTER_FLOW.steps.find(step => step.kind === 'SINK')!;
  return sink.componentType === starter.componentType && sink.uri === starter.uri && sink.options === starter.options;
}

/** The options with the transport of the kind, in place of any other, and without the `dropped` ones. */
function withTransport(options: string | undefined, kind: CallFlowKind, dropped: string[] = []): string {
  const transport = `transport=${kind.toLowerCase()}`;
  const kept = (options ?? '').split('&').filter(option => option && !dropped.some(key => option.startsWith(`${key}=`)));
  return kept.some(option => option.startsWith('transport='))
    ? kept.map(option => (option.startsWith('transport=') ? transport : option)).join('&')
    : [transport, ...kept].join('&');
}

/** Why the same Channel would be drawn twice: this way out already hands over to the receiver. */
function alreadySends(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  draw: ChannelDraw,
  sender: IFlow,
  receiver: IFlow,
  routes: Map<number, string>,
): string | undefined {
  const channels = loadIntegrationGraph(sender.integrationId!, flows, handlers, [], routes).channels;
  const twice = channels.some(channel => channel.from === draw.from && channel.to === draw.to && channel.wayOutId === draw.wayOutId);
  return twice ? `${nameOf(sender)} already hands over to ${nameOf(receiver)} by this way out.` : undefined;
}

/** Why the Flow designer can't make this change to a Flow, starting with `what` can't be done. */
function notEditable(flow: IFlow, graph: FlowGraph, what: string): string | undefined {
  if (!opensOnCanvas(flow.editorType)) {
    return `${what}: ${nameOf(flow)} is not a Visual Flow, so it is changed in its own editor.`;
  }
  if (graph.readOnlyReason) {
    return `${what}: the Flow designer can't edit ${nameOf(flow)}. ${graph.readOnlyReason}`;
  }
  if (graph.repaired) {
    return `${what}: the Links of ${nameOf(flow)} don't form a complete Flow. Open it in the Flow editor and save it first.`;
  }
  return undefined;
}

/** The sender, read once, and the Step of the way out the Channel is drawn from. */
interface SendingFlow {
  flow: IFlow;
  graph: FlowGraph;
  end: DesignStep;
}

interface ReceivingFlow {
  flow: IFlow;
  graph: FlowGraph;
  receiving: Receiving;
}

/** Writes the Channel into the Flows that hold it, passing on a refusal of the Flow graph model. */
function drawn(flows: IFlow[], sending: SendingFlow, receiver: ReceivingFlow): ChannelEditResult {
  const { source, change } = receiver.receiving;
  const sent = callsBeforeResponse(sending.graph, sending.end) ? waitingCallBefore(sending, receiver) : handedOver(sending, receiver);
  if (typeof sent === 'string') {
    return refused(sent);
  }
  const nextId = temporaryIds(flows);
  const changed = new Map([[sending.flow, flowOf(sending.flow, sent, nextId)]]);
  if (change) {
    const received = changeSource(receiver.graph, source.id!, change);
    if (received.outcome === 'rejected') {
      return refused(`The Source of ${nameOf(receiver.flow)} can't take messages from Flows: ${received.reason}`);
    }
    changed.set(receiver.flow, flowOf(receiver.flow, received.graph, nextId));
  }
  return done(flows, changed);
}

/** The sender with a hand-over Sink at its way out; a string says why not. */
function handedOver({ flow, graph, end }: SendingFlow, receiver: ReceivingFlow): FlowGraph | string {
  const sent = addHandOver(graph, end, handOverSink(receiver.receiving, receiver.flow.id!));
  if (sent.outcome === 'rejected') {
    return `${nameOf(flow)} can't send to ${nameOf(receiver.flow)}: ${sent.reason}`;
  }
  if (answersRequest(graph, sent.graph, end)) {
    return `${nameOf(flow)} answers a request at this end, so it can't hand the message over there. Call ${nameOf(receiver.flow)} from a Step before the Response, in the Flow editor.`;
  }
  return sent.graph;
}

/**
 * Whether a Channel from this end calls the receiver before it: at a Response of a Handler Flow, which a hand-over
 * Sink there would leave without an answer.
 */
function callsBeforeResponse(graph: FlowGraph, end: DesignStep): boolean {
  return isResponse(graph, end) && graph.links.some(link => link.to === end.key);
}

/**
 * The sender with a Call Flow Action right before its Response that waits for the receiver's answer, so the Handler Flow
 * answers the request with it, as the Call Flow panel of the Flow editor writes one. On the canvas only Sync and Async
 * give an answer; a string says why not.
 */
function waitingCallBefore({ flow, graph, end }: SendingFlow, receiver: ReceivingFlow): FlowGraph | string {
  const { kind } = receiver.receiving;
  const [from, to] = [nameOf(flow), nameOf(receiver.flow)];
  if (kind !== 'Sync' && kind !== 'Async') {
    return `${from} answers a request at this end, so it waits for the answer of ${to} before its Response: on the canvas a Flow waits for an answer over Sync or Async only, and ${to} receives ${kind} messages.`;
  }
  const before = graph.steps.find(step => step.key === graph.links.find(link => link.to === end.key)!.from)!;
  if (isWaitingCall(before) && optionOf(before.options, 'targetFlowId') === String(receiver.flow.id)) {
    return `${from} already calls ${to} before this Response.`;
  }
  const { componentType, ...settings } = waitingCall(kind, receiver.flow.id!);
  const inserted = insertStep(graph, end.key, 'ACTION', componentType);
  const call = inserted.outcome === 'accepted' ? updateStep(inserted.graph, newSteps(graph, inserted.graph)[0].key, settings) : inserted;
  return call.outcome === 'accepted' ? call.graph : `${from} can't call ${to}: ${call.reason}`;
}

/** A Call Flow Action, which waits for the answer of the Flow it calls. */
function isWaitingCall(step: DesignStep): boolean {
  return step.kind === 'ACTION' && CALL_FLOW_COMPONENTS.includes(endpointOf(step).component);
}

/**
 * Whether the hand-over Sink the draw added or filled in ends a request of a Handler Flow, which only a Response may:
 * the Flow would become a Draft and stop starting, while drawing must never take away what a Flow does.
 */
function answersRequest(before: FlowGraph, after: FlowGraph, end: DesignStep): boolean {
  const handOver = newSteps(before, after).find(step => step.kind === 'SINK') ?? end;
  return problems(after).some(problem => problem.stepKey === handOver.key);
}

/**
 * How a Channel leaves a way out where a Handler Flow answers the request: `waits` at a Response, before which it calls
 * the receiver and waits for the answer, over Sync or Async only; `refused` elsewhere, as the hand-over would end the
 * request without an answer.
 */
export type RequestEnd = 'waits' | 'refused';

/**
 * Where this way out of a Handler Flow answers the request, how a Channel leaves it; undefined where it hands over as any
 * way out does. Tried with a Sync hand-over, the kind a Flow added after it receives; every kind ends a request alike.
 */
export function answersRequestAt(flow: IFlow, handler: IApiHandler | undefined, wayOutId: number): RequestEnd | undefined {
  if (!handler) {
    return undefined;
  }
  const graph = loadFlowGraph(flow, handler);
  const end = graph.steps.find(step => step.id === wayOutId);
  if (!end) {
    return undefined;
  }
  if (callsBeforeResponse(graph, end)) {
    return 'waits';
  }
  const sent = addHandOver(graph, end, { componentType: callFlowComponent('Sync') });
  return sent.outcome === 'accepted' && answersRequest(graph, sent.graph, end) ? 'refused' : undefined;
}

/**
 * Adds a hand-over Sink at a way out without taking anything away: after an Open end; on a new Branch of a fan-out;
 * in a Sink whose Component is still to be chosen; and a Sink that delivers somewhere becomes one Branch of a new
 * fan-out, the hand-over the other.
 */
function addHandOver(graph: FlowGraph, end: DesignStep, { componentType, ...settings }: HandOverSink): EditResult {
  const withSink = addSink(graph, end, componentType);
  if (withSink.outcome === 'rejected') {
    return withSink;
  }
  const sink = newSteps(graph, withSink.graph).find(step => step.kind === 'SINK') ?? end;
  return applyAll(withSink.graph, [g => changeComponent(g, sink.key, componentType), g => updateStep(g, sink.key, settings)]);
}

/** A Step's Component and the settings it gets, for a hand-over Sink or a receiving Source. */
export type HandOverSink = { componentType: string } & Partial<StepSettings>;

/** The Sink that hands over to the receiver in the form the runtime takes; on the Broker its Source listens on. */
function handOverSink({ kind, source }: Receiving, to: number): HandOverSink {
  const connectionId = source.connectionId;
  if (kind === 'Queue') {
    // A queue-async Source listens on the same queue, named after its Flow, so a queue Sink reaches both.
    return { componentType: 'queue', options: `targetQueueId=${to}&exchangePattern=InOnly`, connectionId };
  }
  if (kind === 'Topic') {
    return { componentType: 'activemq', uri: endpointOf(source).path, options: 'exchangePattern=InOnly', connectionId };
  }
  return callFlowTo(kind, to, 'InOnly');
}

/** The Call Flow Action that waits for the receiver's answer. */
function waitingCall(kind: CallFlowKind, to: number): HandOverSink {
  return callFlowTo(kind, to, 'InOut');
}

/** A Call Flow Step as the Call Flow panel writes it: an Action waits for the answer (InOut), a Sink hands over (InOnly). */
function callFlowTo(kind: CallFlowKind, to: number, pattern: 'InOnly' | 'InOut'): HandOverSink {
  return {
    componentType: callFlowComponent(kind),
    options: `transport=${kind.toLowerCase()}&targetFlowId=${to}&exchangePattern=${pattern}`,
  };
}

function addSink(graph: FlowGraph, end: DesignStep, componentType: string): EditResult {
  if (end.kind === 'ROUTER') {
    return addBranch(graph, end.key);
  }
  if (end.kind === 'SINK') {
    if (isStarterSink(end)) {
      // The starter Sink of a new Flow only logs until a Flow follows: cleared, it becomes the hand-over itself.
      return clearStep(graph, end.key);
    }
    // A Sink without a Component delivers nowhere yet, so it becomes the hand-over itself.
    return end.componentType || end.uri ? fanOutBefore(graph, end) : { outcome: 'accepted', graph };
  }
  return appendStep(graph, end.key, 'SINK', componentType);
}

/** Puts a fan-out in front of a Sink, with a second Branch that ends in a new Sink. */
function fanOutBefore(graph: FlowGraph, sink: DesignStep): EditResult {
  const inserted = insertStep(graph, sink.key, 'ROUTER', FAN_OUT_ROUTER);
  if (inserted.outcome === 'rejected') {
    return inserted;
  }
  return addBranch(inserted.graph, newSteps(graph, inserted.graph)[0].key);
}

/**
 * Deletes a Channel by taking the sender's hand-over away (story 29); the receiver keeps its Source. A Channel that
 * was drawn and not saved yet goes the same way. Other Flows that listen to the same Topic lose that hand-over too, so
 * then it needs a yes first. A Camel route Flow, read from the XML of its Routes in `routes`, is never rewritten: the
 * Channel it sends is refused with the Endpoint to remove from it.
 */
export function deleteChannel(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  channel: ChannelDelete,
  routes = new Map<number, string>(),
): ChannelEditResult {
  const sender = flows.find(flow => flow.id === channel.from);
  const receiver = flows.find(flow => flow.id === channel.to);
  if (!sender || !receiver) {
    return refused(`There is no Flow ${sender ? channel.to : channel.from}.`);
  }
  const [from, to] = [nameOf(sender), nameOf(receiver)];
  const notVisual = `The Channel from ${from} to ${to} can't be deleted: ${from} is not a Visual Flow, so it is changed in its own editor.`;
  if (isRouteFlow(sender)) {
    const send = routeSendTo(sender, receiver, channel, routes);
    return refused(send ? `Remove ${endpointElement(send.element, send.uri)} from ${from} in its editor.` : notVisual);
  }
  if (!opensOnCanvas(sender.editorType)) {
    return refused(notVisual);
  }
  const step = sender.steps?.find(s => s.id === channel.fromStepId);
  const fromStep = loadIntegrationGraph(sender.integrationId!, flows, handlers, [], routes).channels.filter(
    c => c.from === channel.from && c.fromStepId === channel.fromStepId,
  );
  const read = fromStep.find(c => c.to === channel.to);
  if (!step || !read) {
    return refused(`That Step of ${from} does not hand over to ${to}.`);
  }
  const graph = loadFlowGraph(sender, handlers[channel.from]);
  const held = graph.steps.find(s => s.id === step.id);
  const call = read.reply && !!held && removableCall(graph, held);
  if (read.reply && !call) {
    return refused(`${from} waits for the answer of ${to} and goes on with it, so that Step is deleted in the Flow editor.`);
  }
  if (!read.reply && step.stepType !== StepType.SINK) {
    return refused(`${from} hands over to ${to} from a Step in the middle of the Flow, so that Step is deleted in the Flow editor.`);
  }
  const what = `The Channel from ${from} to ${to} can't be deleted`;
  const refusal = notEditable(sender, graph, what);
  if (refusal) {
    return refused(refusal);
  }
  const key = held!.key;
  const removed = call ? deleteStep(graph, key) : removeHandOver(graph, key);
  if (removed.outcome === 'rejected') {
    return refused(`${what}: ${removed.reason}`);
  }
  // Only a Topic has other receivers from the same Step.
  const listeners = fromStep.filter(c => c !== read).map(c => flows.find(flow => flow.id === c.to)!);
  if (listeners.length && !channel.confirmed) {
    return topicDeleteQuestion(sender, read, listeners);
  }
  return done(flows, new Map([[sender, flowOf(sender, removed.graph, temporaryIds(flows))]]));
}

/**
 * A Call Flow Action between two Steps, such as the one drawing puts before a Response: deleting its Channel takes it
 * away, and the Step before it leads straight to the one after it again.
 */
function removableCall(graph: FlowGraph, step: DesignStep): boolean {
  const outbound = graph.links.filter(link => link.from === step.key);
  return isWaitingCall(step) && graph.links.some(link => link.to === step.key) && outbound.length === 1;
}

/** The Endpoint by which a Route Step of a Camel route Flow sends the Channel to the receiver, as the route has it. */
function routeSendTo(
  sender: IFlow,
  receiver: IFlow,
  { fromStepId, kind, sends = kind, reply }: ChannelDelete,
  routes: Map<number, string>,
): RouteHandOver | undefined {
  const reads = readRoutes([receiver], routes);
  return readRouteFlow(sender, routes).sends.find(
    send =>
      send.stepId === fromStepId &&
      (send.kind === 'Topic' ? listens(receiver, send.target, reads) : send.target === String(receiver.id)) &&
      (!sends || (send.kind === sends && (send.kind === 'Topic' || send.reply === reply))),
  );
}

function topicDeleteQuestion(sender: IFlow, read: Channel, listeners: IFlow[]): ChannelEditResult {
  const many = listeners.length > 1;
  return {
    outcome: 'question',
    question: `Deleting this Channel takes away the Step of ${nameOf(sender)} that sends to Topic ${read.topic}, so ${listed(listeners)}, which ${many ? 'listen' : 'listens'} to it too, ${many ? 'stop' : 'stops'} receiving those messages as well.`,
  };
}

/**
 * Takes a hand-over Sink away. After a Source or an Action it goes and leaves an Open end. On a fan-out its Branch
 * goes, and a fan-out left with one Branch goes too, so the Flow reads as before it fanned out; a fan-out of only this
 * Branch goes first, and the Sink is then taken away from where the fan-out stood. On any other Router the Branch,
 * with its Condition, is what the user set up: it stays, and its Sink is left to be chosen again.
 */
function removeHandOver(graph: FlowGraph, key: string): EditResult {
  const inbound = graph.links.find(link => link.to === key)!;
  const router = routerOf(graph, inbound);
  if (!router) {
    return deleteStep(graph, key);
  }
  if (routerKind(router) !== FAN_OUT_ROUTER) {
    return clearStep(graph, key);
  }
  const branches = graph.links.filter(link => link.from === router.key).length;
  if (branches === 1) {
    const withoutFanOut = deleteStep(graph, router.key);
    return withoutFanOut.outcome === 'accepted' ? removeHandOver(withoutFanOut.graph, key) : withoutFanOut;
  }
  const withoutBranch = deleteBranch(graph, key);
  return withoutBranch.outcome === 'accepted' && branches === 2 ? deleteStep(withoutBranch.graph, router.key) : withoutBranch;
}

/**
 * Deletes a Flow of the `integrationId` Integration from its canvas (story 58): it leaves `flows`, its own Steps go with
 * it, and each Channel into it goes as `deleteChannel` takes it away, without asking. A Topic sender keeps its Step
 * while other Flows listen to that Topic. Refused for a Flow of another Integration, an API's Handler Flow, and a Flow
 * with a Channel into it that can't be deleted, such as one a Camel route sends, read from the XML of its Routes in
 * `routes`. Whether the Flow runs is not known here, so the canvas checks that itself.
 */
export function deleteFlow(
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  integrationId: number,
  flowId: number,
  routes = new Map<number, string>(),
): ChannelEditResult {
  const deleted = flows.find(flow => flow.id === flowId);
  if (!deleted) {
    return refused(`There is no Flow ${flowId}.`);
  }
  const name = nameOf(deleted);
  if (deleted.integrationId !== integrationId) {
    return refused(`${name} belongs to another Integration, so it is deleted on that Integration's canvas.`);
  }
  const handler = handlers[flowId];
  if (handler) {
    return refused(
      `${name} handles ${handler.method} ${handler.fullPath} of the API ${handler.apiName}, so it goes when that Operation is deleted in the API Designer.`,
    );
  }
  let edited = flows;
  const into = loadIntegrationGraph(integrationId, flows, handlers, [], routes).channels.filter(c => c.to === flowId && c.from !== flowId);
  for (const channel of into) {
    if (otherListeners(edited, handlers, channel, routes)) {
      continue;
    }
    const result = deleteChannel(edited, handlers, { ...channel, confirmed: true }, routes);
    if (result.outcome === 'refused') {
      const sender = nameOf(edited.find(flow => flow.id === channel.from)!);
      return refused(`${name} can't be deleted while ${sender} sends to it. ${result.reason}`, result.endpoint);
    }
    if (result.outcome === 'done') {
      edited = result.flows;
    }
  }
  return { outcome: 'done', flows: edited.filter(flow => flow.id !== flowId) };
}

/** Whether other Flows receive from the Step that sends the Channel too, which only a Topic has. */
function otherListeners(flows: IFlow[], handlers: Record<number, IApiHandler>, channel: Channel, routes: Map<number, string>): boolean {
  const sender = flows.find(flow => flow.id === channel.from)!;
  return loadIntegrationGraph(sender.integrationId!, flows, handlers, [], routes).channels.some(
    c => c.from === channel.from && c.fromStepId === channel.fromStepId && c.to !== channel.to,
  );
}

/**
 * Changes the Channel kind a Flow receives (story 28). All Channels into one Flow share it (ADR 0006), so its Source
 * and the hand-over Step of every sender change together; while other Flows send to it, that needs a yes first. The
 * same Call Flow kind rewrites the ends the runtime would not take in that form, which is how such a Channel is
 * repaired. A Queue or Topic Channel goes over one of the `brokers`, the Connections `brokersOf` finds. A Camel route
 * Flow, read from the XML of its Routes in `routes`, is never rewritten: its own kind can't be changed here, and a
 * route that sends to the receiver keeps sending as it does, which the yes names.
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

/** The receiving Flow, its Source and the kind that Source takes in. */
interface ReceiverEnd {
  receiver: IFlow;
  source: IStep;
  kind: ChannelKind;
}

/**
 * Switches a receiver to, from or between Queue and Topic: its Source and every sender's hand-over to it become the
 * ends of the new kind, the Sinks as drawing writes them. A Queue or Topic Channel goes over a Connection to a Broker;
 * with several, the user picks one. A Topic is shared: while other Flows listen to the Topic a receiver leaves, its
 * senders keep sending there for them and only the Source changes; a receiver that joins a Topic gets what every Flow
 * sends there.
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
  // The other Flows that listen to the Topic it leaves; the senders stay there for them.
  const listeners = end.kind === 'Topic' ? listenersOf(flows, receiver, endpointOf(source).path, routes) : [];
  const staying = listeners.length > 0;
  const handOvers = (flow: IFlow): IStep[] => (staying ? [] : handOversInto(flow, end));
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
    ...leaveSentences(end, change, senders, listeners),
    ...(change.kind === 'Topic' ? joinSentences(flows, receiver, staying ? [] : senders, change.topic!, routes) : []),
    // While other Flows listen to the Topic, the routes keep sending there for them.
    ...(staying ? [] : routeSendersSentences(routeSenders)),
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

function routesKeptSentence(routed: IFlow[], receiver: string): string {
  return routed.length > 1
    ? `${listed(routed)} are Camel route Flows, which the canvas doesn't change, so they still send to ${receiver}.`
    : `${listed(routed)} is a Camel route Flow, which the canvas doesn't change, so it still sends to ${receiver}.`;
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

/** The options with the key set to the value in place of what it was. */
function withOption(options: string | undefined, key: string, value: number): string {
  return (options ?? '')
    .split('&')
    .map(option => (option.startsWith(`${key}=`) ? `${key}=${value}` : option))
    .join('&');
}

/** The Flows other than the receiver that listen to the Topic on this path, Camel route Flows too. */
function listenersOf(flows: IFlow[], receiver: IFlow, path: string, routes: Map<number, string>): IFlow[] {
  const reads = readRoutes(flows, routes);
  return flows.filter(flow => flow !== receiver && listens(flow, path, reads));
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

/** The Connection a Queue or Topic Channel goes over: the one picked, or the only one; undefined while there is a choice to make. */
function brokerFor(picked: number | undefined, brokers: IConnection[]): number | string | undefined {
  if (!brokers.length) {
    return NO_BROKER;
  }
  if (picked === undefined) {
    return brokers.length === 1 ? brokers[0].id : undefined;
  }
  return brokers.some(connection => connection.id === picked) ? picked : `Connection ${picked} is not a Connection to a Broker.`;
}

/** The Connection a choice of Broker starts on: the one the Source uses, else the Gateway's own. */
function startOfChoice(source: IStep, brokers: IConnection[]): number | undefined {
  const own = brokers.find(connection => connection.id === source.connectionId);
  return (own ?? brokers.find(connection => connection.name === GATEWAY_BROKER))?.id;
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

/** What the switch does to the senders: they move along to the new kind, or keep sending to a Topic others listen to. */
function leaveSentences({ receiver, source, kind }: ReceiverEnd, change: KindChange, senders: IFlow[], listeners: IFlow[]): string[] {
  const many = senders.length > 1;
  if (!senders.length) {
    return [];
  }
  if (listeners.length) {
    return [
      `${listed(senders)} ${many ? 'keep' : 'keeps'} sending to Topic ${topicName(source)} for ${listed(listeners)}, so ${nameOf(receiver)} no longer receives from ${many ? 'them' : 'it'}.`,
    ];
  }
  if (kind === 'Topic' && change.kind === 'Topic') {
    return [
      `${nameOf(receiver)} is the only Flow that listens to Topic ${topicName(source)}, so ${listed(senders)} ${many ? 'move' : 'moves'} to Topic ${change.topic} with it.`,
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

/** The Flows' names as a sentence lists them: `A`, `A and B`, `A, B and C`. */
function listed(flows: IFlow[]): string {
  const names = flows.map(nameOf);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

type Edit = (graph: FlowGraph) => EditResult;

const CLEARED: Partial<StepSettings> = {
  uri: undefined,
  connectionId: undefined,
  messageId: undefined,
  routeId: undefined,
  responseId: undefined,
};

function changeSource(graph: FlowGraph, sourceId: number, { componentType, options, replaced }: SourceChange): EditResult {
  const key = graph.steps.find(step => step.id === sourceId)!.key;
  const edits: Edit[] = [
    ...(componentType ? [(g: FlowGraph) => changeComponent(g, key, componentType)] : []),
    ...(options ? [(g: FlowGraph) => updateStep(g, key, replaced ? { ...CLEARED, options } : { options })] : []),
    // A name the user gave the old Source would describe what it no longer does.
    ...(replaced ? [(g: FlowGraph) => renameStep(g, key, '')] : []),
  ];
  return applyAll(graph, edits);
}

function applyAll(graph: FlowGraph, edits: Edit[]): EditResult {
  return edits.reduce<EditResult>((result, edit) => (result.outcome === 'accepted' ? edit(result.graph) : result), {
    outcome: 'accepted',
    graph,
  });
}

function newSteps(before: FlowGraph, after: FlowGraph): DesignStep[] {
  return after.steps.filter(step => !before.steps.some(old => old.key === step.key));
}

/** Ids below every Step id of every Flow, so a new Step's id is unique until the server gives it a real one. */
function temporaryIds(flows: IFlow[]): () => number {
  let last = Math.min(0, ...flows.flatMap(flow => (flow.steps ?? []).map(step => step.id ?? 0)));
  return () => --last;
}

/**
 * The Flow as `GET /api/flows` would return it with the graph's Steps and Links. The error handler, the one Step of a
 * Flow the designer edits that the graph does not hold, stays as it was.
 */
function flowOf(flow: IFlow, graph: FlowGraph, nextId: () => number): IFlow {
  const saved = stepsToSave(graph, flow.id!);
  const ids = new Map(saved.map(({ key, step }) => [key, step.id ?? nextId()]));
  const links = linksToSave(graph, flow.id!, ids);
  const steps = saved.map(({ key, step }) => ({ ...step, id: ids.get(key), links: links.filter(link => link.stepId === ids.get(key)) }));
  const kept = (flow.steps ?? []).filter(step => step.stepType === StepType.ERROR);
  return { ...flow, steps: [...steps, ...kept] };
}

/** What drawing or reversing a line to a System comes to: the placements with the change, or why not. */
export type SystemLineEditResult = { outcome: 'done'; placements: ISystemPlacement[] } | { outcome: 'refused'; reason: string };

/**
 * Adds a line between a System on the canvas and a Flow. A line only documents who sends to whom, so nothing is checked
 * against the Flow's Steps; the same line twice would only be drawn on top of itself, so that is refused.
 */
export function drawSystemLine(placements: ISystemPlacement[], line: SystemLine, flowName: string): SystemLineEditResult {
  const already = alreadyLined(placements, line, flowName);
  if (already) {
    return { outcome: 'refused', reason: already };
  }
  return {
    outcome: 'done',
    placements: withLines(placements, line.systemId, lines => [...lines, { flowId: line.flowId, direction: line.direction }]),
  };
}

/**
 * Turns a line around, unless the line the other way is there already: a System and a Flow have at most one each way.
 * A line that enriches already goes both ways, so it has no other way round.
 */
export function reverseSystemLine(placements: ISystemPlacement[], line: SystemLine, flowName: string): SystemLineEditResult {
  if (line.direction === 'ENRICH') {
    return { outcome: 'refused', reason: 'A line that enriches goes both ways.' };
  }
  const direction: LineDirection = line.direction === 'TO_FLOW' ? 'FROM_FLOW' : 'TO_FLOW';
  const already = alreadyLined(placements, { ...line, direction }, flowName);
  if (already) {
    return { outcome: 'refused', reason: already };
  }
  const reversed = withLines(placements, line.systemId, lines =>
    lines.map(other => (isLine(other, line) ? { flowId: line.flowId, direction } : other)),
  );
  return { outcome: 'done', placements: reversed };
}

export function deleteSystemLine(placements: ISystemPlacement[], line: SystemLine): ISystemPlacement[] {
  return withLines(placements, line.systemId, lines => lines.filter(other => !isLine(other, line)));
}

/**
 * The placement of a System put on the canvas. One taken off since the last save comes back as it was saved, with its id
 * and its lines to the Flows still drawn, so placing it again undoes taking it off. Any other starts without lines and
 * without a place, until the layout gives it one.
 */
export function systemToPlace(system: ISystem, saved: ISystemPlacement | undefined, drawnFlowIds: Set<number>): ISystemPlacement {
  const { name, description, url } = system;
  if (!saved) {
    return { systemId: system.id!, name, description, url, lines: [] };
  }
  return { ...saved, name, description, url, lines: saved.lines.filter(line => drawnFlowIds.has(line.flowId)) };
}

function alreadyLined(placements: ISystemPlacement[], line: SystemLine, flowName: string): string | undefined {
  const placement = placements.find(other => other.systemId === line.systemId);
  if (!placement?.lines.some(other => isLine(other, line))) {
    return undefined;
  }
  switch (line.direction) {
    case 'TO_FLOW':
      return `${placement.name} already sends to ${flowName}.`;
    case 'FROM_FLOW':
      return `${flowName} already sends to ${placement.name}.`;
    case 'ENRICH':
      return `${placement.name} already enriches ${flowName}.`;
  }
}

function isLine(saved: { flowId: number; direction: LineDirection }, line: SystemLine): boolean {
  return saved.flowId === line.flowId && saved.direction === line.direction;
}

function withLines(
  placements: ISystemPlacement[],
  systemId: number,
  change: (lines: ISystemPlacement['lines']) => ISystemPlacement['lines'],
): ISystemPlacement[] {
  return placements.map(placement => (placement.systemId === systemId ? { ...placement, lines: change(placement.lines) } : placement));
}
