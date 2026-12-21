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
import { IStep, StepType } from 'app/shared/model/step.model';
import {
  Channel,
  ChannelKind,
  FAN_OUT_ROUTER,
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

export type CallFlowKind = Extract<ChannelKind, 'Sync' | 'Async'>;

/** The kinds a receiver is switched to: every Channel kind. A Topic also needs its name. */
export type SwitchableKind = ChannelKind;

/** Why Queue and Topic can't be chosen: no Connection exists that a queue or activemq Step can use. */
export const NO_BROKER = 'Queue and Topic need a Connection to a Broker. Add one under Connections.';

/** The Connection the Gateway makes to its own Broker at first start (GatewayConventions.BROKER_CONNECTION). */
const GATEWAY_BROKER = 'Gateway broker';

/** The Connections a Queue or Topic Channel can go over: those to a Broker of type ActiveMQ or Artemis. */
export function brokersOf<T extends IConnection>(connections: T[]): T[] {
  return connections.filter(connection => ['activemq', 'artemis'].includes(connection.type?.toLowerCase() ?? ''));
}

/** How the receiver's Source has to change; a field left out stays as it is. */
export interface SourceChange {
  componentType?: string;
  options?: string;
  /** The Source took no messages from Flows: it becomes a Call Flow Source without any other setting. */
  replaced?: boolean;
}

/** How the receiver takes the Channel in. */
export interface Receiving {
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
export function callFlowComponent(kind: CallFlowKind): string {
  return kind === 'Async' ? 'flowlink-async' : 'flowlink';
}

export const CALL_FLOW_COMPONENTS = ['flowlink', 'flowlink-async'];
export const QUEUE_COMPONENTS = ['queue', 'queue-async'];

export function refused(reason: string, endpoint?: string): ChannelEditResult {
  return endpoint ? { outcome: 'refused', reason, endpoint } : { outcome: 'refused', reason };
}

export function done(flows: IFlow[], changed: Map<IFlow, IFlow>): ChannelEditResult {
  return {
    outcome: 'done',
    flows: flows.map(flow => changed.get(flow) ?? flow),
  };
}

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
export function receivingEnd(receiver: IFlow, handler: IApiHandler | undefined): Receiving | string {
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
export function withTransport(options: string | undefined, kind: CallFlowKind, dropped: string[] = []): string {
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
export function notEditable(flow: IFlow, graph: FlowGraph, what: string): string | undefined {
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
export function handOverSink({ kind, source }: Receiving, to: number): HandOverSink {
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
    return end.componentType || end.uri
      ? {
          outcome: 'rejected',
          reason: 'This end already delivers to a Sink. Open the Flow editor to add a Router or branch before sending to another Flow.',
        }
      : { outcome: 'accepted', graph };
  }
  return appendStep(graph, end.key, 'SINK', componentType);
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

/** The Flows other than the receiver that listen to the Topic on this path, Camel route Flows too. */
export function listenersOf(flows: IFlow[], receiver: IFlow, path: string, routes: Map<number, string>): IFlow[] {
  const reads = readRoutes(flows, routes);
  return flows.filter(flow => flow !== receiver && listens(flow, path, reads));
}

/** The Connection a Queue or Topic Channel goes over: the one picked, or the only one; undefined while there is a choice to make. */
export function brokerFor(picked: number | undefined, brokers: IConnection[]): number | string | undefined {
  if (!brokers.length) {
    return NO_BROKER;
  }
  if (picked === undefined) {
    return brokers.length === 1 ? brokers[0].id : undefined;
  }
  return brokers.some(connection => connection.id === picked) ? picked : `Connection ${picked} is not a Connection to a Broker.`;
}

/** The Connection a choice of Broker starts on: the one the Source uses, else the Gateway's own. */
export function startOfChoice(source: IStep, brokers: IConnection[]): number | undefined {
  const own = brokers.find(connection => connection.id === source.connectionId);
  return (own ?? brokers.find(connection => connection.name === GATEWAY_BROKER))?.id;
}

/** The Flows' names as a sentence lists them: `A`, `A and B`, `A, B and C`. */
export function listed(flows: IFlow[]): string {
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

export function applyAll(graph: FlowGraph, edits: Edit[]): EditResult {
  return edits.reduce<EditResult>((result, edit) => (result.outcome === 'accepted' ? edit(result.graph) : result), {
    outcome: 'accepted',
    graph,
  });
}

function newSteps(before: FlowGraph, after: FlowGraph): DesignStep[] {
  return after.steps.filter(step => !before.steps.some(old => old.key === step.key));
}

/** Ids below every Step id of every Flow, so a new Step's id is unique until the server gives it a real one. */
export function temporaryIds(flows: IFlow[]): () => number {
  let last = Math.min(0, ...flows.flatMap(flow => (flow.steps ?? []).map(step => step.id ?? 0)));
  return () => --last;
}

/**
 * The Flow as `GET /api/flows` would return it with the graph's Steps and Links. The error handler, the one Step of a
 * Flow the designer edits that the graph does not hold, stays as it was.
 */
export function flowOf(flow: IFlow, graph: FlowGraph, nextId: () => number): IFlow {
  const saved = stepsToSave(graph, flow.id!);
  const ids = new Map(saved.map(({ key, step }) => [key, step.id ?? nextId()]));
  const links = linksToSave(graph, flow.id!, ids);
  const steps = saved.map(({ key, step }) => ({ ...step, id: ids.get(key), links: links.filter(link => link.stepId === ids.get(key)) }));
  const kept = (flow.steps ?? []).filter(step => step.stepType === StepType.ERROR);
  return { ...flow, steps: [...steps, ...kept] };
}

export {
  CHANNEL_KIND_HINTS,
  TOPIC_NAME_RULE,
  changeKind,
  movableSenders,
  moveChannelsInto,
  receiverSource,
  topicsInUse,
  validTopicName,
} from './integration-channel-kind';
export type { ChannelMove, ChannelMoveResult, KindChange } from './integration-channel-kind';
export { deleteSystemLine, drawSystemLine, reverseSystemLine, systemToPlace } from './integration-system-edit';
export type { SystemLineEditResult } from './integration-system-edit';
