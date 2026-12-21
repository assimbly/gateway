import { IApiHandler } from 'app/entities/api/api.model';
import { DesignStep, FlowGraph, defaultBranch, loadFlowGraph, routerKind, routerOf } from 'app/entities/flow/designer/flow-graph';
import { sourceStepOf } from 'app/entities/flow/flow-status';
import { FlowRole, IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement, LineDirection } from 'app/shared/model/integration.model';
import { IStep, StepType } from 'app/shared/model/step.model';
import { RouteRead, endpointElement, handOverUri, readRouteFlow } from './integration-route';

/** How a Channel carries a message. The receiving Flow's Source sets it (ADR 0006). */
export type ChannelKind = 'Sync' | 'Async' | 'Queue' | 'Topic';

/** The kind of Router that hands every message to all its Branches: a fan-out. */
export const FAN_OUT_ROUTER = 'link';

/**
 * An end of a Flow that a Channel can be drawn from: an Open end, a Sink, or a fan-out, which holds every end
 * downstream of it, however many receivers it has.
 */
export interface WayOut {
  /** The Step that stands for the way out: the end itself, or the link Router of a fan-out. */
  id: number;
  /** The Branch it is on, when the Flow has several ways out. */
  name?: string;
}

/** A Flow as a node of an Integration's picture. */
export interface FlowNode {
  flow: IFlow;
  /** The Flow belongs to another Integration and exchanges messages with a Flow of this one. */
  foreign: boolean;
  /** Set when the Flow is a Handler Flow. */
  handler?: IApiHandler;
  /** Every way out of the Flow, also of one that sends nothing yet. */
  waysOut: WayOut[];
  /** Set on a Camel route Flow: what its Routes receive from Flows and send to them. */
  route?: RouteRead;
}

/** A hand-over from one Flow to another, read from the sending Step and the receiving Flow's Source. */
export interface Channel {
  /** The id of the sending Flow. */
  from: number;
  /** The id of the receiving Flow. */
  to: number;
  kind: ChannelKind;
  /**
   * The kind a Camel route sends in, when its receiver doesn't take that in: one Route Step can send to the same Flow
   * in several kinds, which this tells apart.
   */
  sends?: ChannelKind;
  /** The sender waits for the answer and carries on with it: a Call Flow or queue Action. */
  reply: boolean;
  /** The Step that hands the message over; every Channel from one Step leaves by the same way out. */
  fromStepId: number;
  /** The way out the Channel leaves by; none when a Step in the middle of the Flow sends it, waiting for the answer. */
  wayOutId?: number;
  /** The name of that way out, when the sending Flow has several. */
  wayOut?: string;
  /** The topic's name, on a Topic Channel. */
  topic?: string;
  /** Why messages on this Channel will not arrive. */
  problem?: string;
  /**
   * With a problem that a Camel route has to fix, as the canvas never rewrites one: the Endpoint to put in it, such as
   * `<to uri="sync:12"/>` in the sending route or `<from uri="sync:12"/>` in the receiving one.
   */
  endpoint?: string;
}

/** Flows that call each other in a circle with Sync Channels only, so a message never finishes. */
export interface SyncLoop {
  flowIds: number[];
  channels: Channel[];
}

/** A System placed on the Integration's canvas: an application outside Assimbly, at the edge of the picture. */
export interface SystemNode {
  /** The System's id; a System is placed once per Integration, so it also names the node. */
  id: number;
  /** Unset for a System placed since the last save. */
  placementId?: number;
  name: string;
  description?: string;
  url?: string;
  /** Where the user placed it; unset until then, and the layout puts it beside the Flows. */
  position?: NodePosition;
}

/** A line between a System and a Flow. It only documents who sends to whom: nothing checks it against the Flow's Steps. */
export interface SystemLine {
  systemId: number;
  flowId: number;
  /**
   * TO_FLOW: the System sends to the Flow; FROM_FLOW: the Flow sends to the System; ENRICH: the Flow asks the System and
   * carries on with its answer.
   */
  direction: LineDirection;
}

export interface IntegrationGraph {
  integrationId: number;
  nodes: FlowNode[];
  channels: Channel[];
  loops: SyncLoop[];
  systems: SystemNode[];
  systemLines: SystemLine[];
}

/** Where a node sits on the Integration canvas, in pixels from the top left. */
export interface NodePosition {
  x: number;
  y: number;
}

/** How a Step hands messages over: the kind, and the receiving Flow's id or, for a Topic, the topic path. */
interface HandOver {
  kind: ChannelKind;
  target: string;
}

/** A hand-over a Flow sends on: the Step that makes it, and whether the sender waits for the answer. */
interface Sending {
  stepId: number;
  handOver: HandOver;
  reply: boolean;
}

/** What each Camel route Flow receives and sends, read from its Routes, by Flow id; Visual Flows are not in it. */
type RouteReads = Map<number, RouteRead>;

export function readRoutes(flows: IFlow[], routes: Map<number, string>): RouteReads {
  return new Map(flows.filter(isRouteFlow).map(flow => [flow.id!, readRouteFlow(flow, routes)]));
}

export const TOPIC_PREFIX = 'topic:';

/**
 * The picture of one Integration: its Flows, the Flows of other Integrations they exchange messages with, and the
 * Channels between them, all read from the Flows' Steps as `GET /api/flows` returns them and, for a Camel route Flow,
 * from the XML of its Routes in `routes`, by Route id, as `GET /api/routes` returns them; and the Systems placed on its
 * canvas with their lines to those Flows, as `GET /api/integrations/{id}/systems` returns them.
 */
export function loadIntegrationGraph(
  integrationId: number,
  flows: IFlow[],
  handlers: Record<number, IApiHandler>,
  placements: ISystemPlacement[] = [],
  routes = new Map<number, string>(),
): IntegrationGraph {
  const reads = readRoutes(flows, routes);
  const own = flows.filter(flow => flow.integrationId === integrationId);
  const isOwn = (id: number): boolean => own.some(flow => flow.id === id);
  // A Channel between two Flows of other Integrations is not part of this picture.
  const touching = flows.flatMap(sender => channelsFrom(sender, flows, reads)).filter(channel => isOwn(channel.from) || isOwn(channel.to));
  const foreign = flows.filter(flow => !own.includes(flow) && touching.some(channel => channel.from === flow.id || channel.to === flow.id));

  const shown = [...own, ...foreign];
  const ends = new Map(
    shown.map(flow => [flow.id!, isRouteFlow(flow) ? routeWayOut(flow) : waysOutByEnd(loadFlowGraph(flow, handlers[flow.id!]))]),
  );
  const nodes = shown.map(flow => ({
    flow,
    foreign: !own.includes(flow),
    handler: handlers[flow.id!],
    waysOut: distinct([...ends.get(flow.id!)!.values()]),
    ...(reads.has(flow.id!) ? { route: reads.get(flow.id!) } : {}),
  }));
  const order = (id: number): number => nodes.findIndex(node => node.flow.id === id);
  const channels = touching
    .sort((a, b) => order(a.from) - order(b.from))
    .map(channel => withWayOut(channel, ends.get(channel.from)!.get(channel.fromStepId)));
  return { integrationId, nodes, channels, loops: syncLoops(nodes, channels), ...systemsOf(placements, nodes) };
}

/** A line to a Flow this canvas doesn't draw, such as one moved to another Integration since, has nothing to end on. */
function systemsOf(placements: ISystemPlacement[], nodes: FlowNode[]): Pick<IntegrationGraph, 'systems' | 'systemLines'> {
  const drawn = new Set(nodes.map(node => node.flow.id));
  return {
    systems: placements.map(({ id, systemId, name, description, url, x, y }) => ({
      id: systemId,
      placementId: id,
      name,
      description: description || undefined,
      url: url || undefined,
      position: x != null && y != null ? { x, y } : undefined,
    })),
    systemLines: placements.flatMap(({ systemId, lines }) =>
      (lines ?? []).filter(line => drawn.has(line.flowId)).map(({ flowId, direction }) => ({ systemId, flowId, direction })),
    ),
  };
}

/**
 * The visual role a Flow plays in the Integration, derived purely from its Channels: a Handler Flow or a Flow nothing
 * sends to is a Source (entry), a Flow that sends to no other is a Sink (exit), and any other is an Action.
 */
export function roleOf(node: FlowNode, graph: IntegrationGraph): FlowRole {
  const id = node.flow.id;
  const receives = graph.channels.some(channel => channel.to === id);
  const sends = graph.channels.some(channel => channel.from === id);
  return node.handler || !receives ? 'source' : sends ? 'action' : 'sink';
}

/**
 * The Flows of this Integration outside the largest group of its Flows that are joined: by a Channel in either
 * direction, or as Handler Flows of one API, which nothing can send to. A Channel to a Flow of another Integration
 * joins nothing. On a tie the group with the Flow drawn first is the whole. In the order of the nodes.
 */
export function looseFlows(graph: IntegrationGraph): FlowNode[] {
  const members = graph.nodes.filter(node => !node.foreign);
  const joined = (a: FlowNode, b: FlowNode): boolean =>
    (!!a.handler && a.handler.apiId === b.handler?.apiId) ||
    graph.channels.some(({ from, to }) => (from === a.flow.id && to === b.flow.id) || (from === b.flow.id && to === a.flow.id));
  const groups: FlowNode[][] = [];
  for (const node of members) {
    if (groups.some(group => group.includes(node))) {
      continue;
    }
    const group = [node];
    for (let i = 0; i < group.length; i++) {
      group.push(...members.filter(other => !group.includes(other) && joined(group[i], other)));
    }
    groups.push(group);
  }
  // Each group starts at its earliest Flow and a later one wins only when larger, so a tie goes to the earliest Flow.
  const whole = groups.reduce<FlowNode[]>((largest, group) => (group.length > largest.length ? group : largest), []);
  return members.filter(node => !whole.includes(node));
}

/**
 * Every Channel except those that close a circle, found by walking the Channels from the Flows nothing sends to. A
 * Channel back to a Flow on the way there closes a circle; leaving it out keeps a loop from pushing Flows ever further
 * right.
 */
export function forwardChannels(ids: number[], channels: Channel[]): Channel[] {
  const closing = new Set<Channel>();
  const onTheWay = new Set<number>();
  const visited = new Set<number>();
  const visit = (id: number): void => {
    visited.add(id);
    onTheWay.add(id);
    for (const channel of channels.filter(c => c.from === id)) {
      if (onTheWay.has(channel.to)) {
        closing.add(channel);
      } else if (!visited.has(channel.to)) {
        visit(channel.to);
      }
    }
    onTheWay.delete(id);
  };
  const starts = ids.filter(id => !channels.some(channel => channel.to === id && channel.from !== id));
  for (const id of [...starts, ...ids]) {
    if (!visited.has(id)) {
      visit(id);
    }
  }
  return channels.filter(channel => !closing.has(channel));
}

/**
 * The ids of these Flows in the order to start them: every receiver before its senders, and otherwise as they are given.
 * Stop goes the other way. A Channel from or to any other Flow doesn't count. `routes` is as for `loadIntegrationGraph`.
 */
export function startOrder(flows: IFlow[], routes = new Map<number, string>()): number[] {
  const ids = flows.map(flow => flow.id!);
  const reads = readRoutes(flows, routes);
  const forward = forwardChannels(
    ids,
    flows.flatMap(sender => channelsFrom(sender, flows, reads)),
  );
  const ordered = new Set<number>();
  const add = (id: number): void => {
    if (!ordered.has(id)) {
      ids.filter(to => forward.some(channel => channel.from === id && channel.to === to)).forEach(add);
      ordered.add(id);
    }
  };
  ids.forEach(add);
  return [...ordered];
}

export function isRouteFlow(flow: IFlow): boolean {
  return flow.editorType === 'route';
}

/**
 * A Camel route Flow has one way out, its first Route Step, and every Channel it sends leaves by it: where its Routes
 * send to is changed in its own editor, never by drawing.
 */
function routeWayOut(flow: IFlow): Map<number, WayOut> {
  const routeSteps = (flow.steps ?? []).filter(step => step.stepType === StepType.ROUTE && step.id !== undefined);
  return new Map(routeSteps.map(step => [step.id!, { id: routeSteps[0].id! }]));
}

/** The Channels a Flow sends on, in the order of its Steps, or of its Routes for a Camel route Flow. */
function channelsFrom(sender: IFlow, flows: IFlow[], reads: RouteReads): Channel[] {
  return sendingsOf(sender, reads).flatMap(sending => {
    const { handOver } = sending;
    const receivers =
      handOver.kind === 'Topic'
        ? flows.filter(flow => flow.id !== sender.id && listens(flow, handOver.target, reads))
        : flows.filter(flow => String(flow.id) === handOver.target);
    return receivers.map(receiver => channel(sender, sending, receiver, reads));
  });
}

/**
 * A Visual Call Flow or queue Action waits for the answer; a route only with `exchangePattern=InOut`, and never for that
 * of a Topic. Branches of a route that send the same way to the same Flow are one sending, so one Channel.
 */
function sendingsOf(sender: IFlow, reads: RouteReads): Sending[] {
  const read = reads.get(sender.id!);
  if (read) {
    const sendings = read.sends.map(({ stepId, kind, target, reply }) => ({
      stepId,
      handOver: { kind, target },
      reply: reply && kind !== 'Topic',
    }));
    return [...new Map(sendings.map(s => [`${s.stepId} ${s.handOver.kind} ${s.handOver.target} ${s.reply}`, s])).values()];
  }
  return (sender.steps ?? []).flatMap(step => {
    const handOver = handOverOf(step);
    return handOver ? [{ stepId: step.id!, handOver, reply: step.stepType === StepType.ACTION }] : [];
  });
}

/** Whether a Flow listens on the Topic: by its Source, or by a `<from>` of its Routes. */
export function listens(flow: IFlow, topicPath: string, reads: RouteReads): boolean {
  const read = reads.get(flow.id!);
  return read ? read.receives?.kind === 'Topic' && read.receives.target === topicPath : listensOn(flow, topicPath);
}

function handOverOf(step: IStep): HandOver | undefined {
  if (step.stepType !== StepType.ACTION && step.stepType !== StepType.SINK) {
    return undefined;
  }
  const { component, path } = endpointOf(step);
  if (component === 'activemq' && path.startsWith(TOPIC_PREFIX)) {
    return { kind: 'Topic', target: path };
  }
  const queue = component === 'queue' || component === 'queue-async';
  const kind = queue ? 'Queue' : flowlinkKind(component, step.options);
  const target = optionOf(step.options, queue ? 'targetQueueId' : 'targetFlowId');
  return kind && target ? { kind, target } : undefined;
}

export function listensOn(flow: IFlow, topicPath: string): boolean {
  const source = sourceStepOf(flow.steps);
  return !!source && endpointOf(source).component === 'activemq' && endpointOf(source).path === topicPath;
}

/** The name of the Topic a Step listens or sends to: what its path has after `topic:`. */
export function topicName(step: IStep): string {
  return endpointOf(step).path.slice(TOPIC_PREFIX.length).trim();
}

/** A Camel route Flow has no Source: it takes in the kind its Routes receive. */
function channel(sender: IFlow, { stepId, handOver, reply }: Sending, receiver: IFlow, reads: RouteReads): Channel {
  const base = { from: sender.id!, to: receiver.id!, fromStepId: stepId, reply: false };
  if (handOver.kind === 'Topic') {
    return { ...base, kind: 'Topic', topic: handOver.target.slice(TOPIC_PREFIX.length) };
  }
  const read = reads.get(receiver.id!);
  const source = read ? undefined : sourceStepOf(receiver.steps);
  const receives = read ? read.receives?.kind : receivingKind(source);
  if (receives === handOver.kind) {
    return { ...base, reply, kind: receives };
  }
  const problem = mismatch(sender, handOver.kind, receiver, receives, source);
  const fromRoute = reads.has(sender.id!);
  const endpoint = routeEndpoint(fromRoute, handOver.kind, receiver, receives, read, source);
  return {
    ...base,
    reply,
    kind: receives ?? handOver.kind,
    ...(fromRoute ? { sends: handOver.kind } : {}),
    problem,
    ...(endpoint ? { endpoint } : {}),
  };
}

/**
 * The Endpoint that makes a Camel route match the Channel: in a route that sends, the `<to>` of the kind its receiver
 * takes in; else, in a route that receives, the `<from>` of the kind its sender sends. Undefined when neither Flow is a
 * route, and when a route sends to a Flow that takes in no messages from Flows.
 */
function routeEndpoint(
  fromRoute: boolean,
  sends: ChannelKind,
  receiver: IFlow,
  receives: ChannelKind | undefined,
  read: RouteRead | undefined,
  source: IStep | undefined,
): string | undefined {
  const topic = read ? read.receives?.target.slice(TOPIC_PREFIX.length) : source && topicName(source);
  if (fromRoute && receives) {
    return receives !== 'Topic' || topic ? endpointElement('to', handOverUri(receives, receiver.id!, topic)) : undefined;
  }
  return read ? endpointElement('from', handOverUri(sends, receiver.id!)) : undefined;
}

/** The kind of Channel a Flow's Source takes in; undefined when it doesn't receive from Flows. */
export function receivingKind(source: IStep | undefined): ChannelKind | undefined {
  if (!source) {
    return undefined;
  }
  const { component, path } = endpointOf(source);
  if (component === 'queue' || component === 'queue-async') {
    return 'Queue';
  }
  if (component === 'activemq' && path.startsWith(TOPIC_PREFIX)) {
    return 'Topic';
  }
  return flowlinkKind(component, source.options);
}

/** A Call Flow is Sync or Async by its transport option; without one, `flowlink-async` is Async and `flowlink` Sync. */
function flowlinkKind(component: string, options: string | undefined): ChannelKind | undefined {
  if (component !== 'flowlink' && component !== 'flowlink-async') {
    return undefined;
  }
  const transport = optionOf(options, 'transport') || (component === 'flowlink-async' ? 'async' : 'sync');
  return transport === 'sync' ? 'Sync' : transport === 'async' ? 'Async' : undefined;
}

function mismatch(
  sender: IFlow,
  sends: ChannelKind,
  receiver: IFlow,
  receives: ChannelKind | undefined,
  source: IStep | undefined,
): string {
  const sending = `${nameOf(sender)} sends ${sends} messages, but ${nameOf(receiver)}`;
  if (receives) {
    return `${sending} receives ${receives} messages.`;
  }
  const component = source && endpointOf(source).component;
  return component ? `${sending} receives from ${component}, not from Flows.` : `${sending} has no Source that receives from Flows.`;
}

export function nameOf(flow: IFlow): string {
  return flow.name || `Flow ${flow.id}`;
}

/** A Step's component, read as the Call Flow editor reads it, and its path; imported Steps may keep both in the uri. */
export function endpointOf(step: IStep): { component: string; path: string } {
  const component = (step.componentType || step.uri || '').toLowerCase().split(':')[0];
  const uri = (step.uri ?? '').trim();
  return { component, path: step.componentType ? uri : uri.slice(uri.indexOf(':') + 1) };
}

export function optionOf(options: string | undefined, key: string): string | undefined {
  return (options ?? '')
    .split('&')
    .find(option => option.startsWith(`${key}=`))
    ?.slice(key.length + 1)
    .trim();
}

/** A Channel from an end of its Flow leaves by that end's way out; one from a Step in the middle leaves by none. */
function withWayOut(channel: Channel, wayOut: WayOut | undefined): Channel {
  if (!wayOut) {
    return channel;
  }
  return wayOut.name ? { ...channel, wayOutId: wayOut.id, wayOut: wayOut.name } : { ...channel, wayOutId: wayOut.id };
}

/** Every way out of a Flow, in the order of the Steps that end it. */
export function waysOutOf(graph: FlowGraph): WayOut[] {
  return distinct([...waysOutByEnd(graph).values()]);
}

function distinct(waysOut: WayOut[]): WayOut[] {
  return [...new Map(waysOut.map(wayOut => [wayOut.id, wayOut])).values()];
}

/**
 * The way out each end of a Flow leaves by, by the end's Step id. An end under a fan-out leaves by it; only a Flow
 * with several ways out names them, after the Branch each is on.
 */
function waysOutByEnd(graph: FlowGraph): Map<number, WayOut> {
  const ends = graph.steps.filter(step => !graph.links.some(link => link.from === step.key));
  const byEnd = new Map(
    ends.flatMap(end => {
      const step = outermostFanOut(graph, end.key) ?? end;
      return end.id !== undefined && step.id !== undefined ? [[end.id, step] as const] : [];
    }),
  );
  const named = new Set(byEnd.values()).size > 1;
  return new Map(
    [...byEnd].map(([endId, step]) => {
      const name = named ? branchOf(graph, step.key) : undefined;
      return [endId, name ? { id: step.id!, name } : { id: step.id! }];
    }),
  );
}

/** The link Router furthest upstream of a Step: every end downstream of it gets the message, so they are one way out. */
function outermostFanOut(graph: FlowGraph, key: string): DesignStep | undefined {
  let fanOut: DesignStep | undefined;
  let link = graph.links.find(l => l.to === key);
  while (link) {
    const router = routerOf(graph, link);
    if (router && routerKind(router) === FAN_OUT_ROUTER) {
      fanOut = router;
    }
    const from = link.from;
    link = graph.links.find(l => l.to === from);
  }
  return fanOut;
}

/**
 * The nearest Branch upstream of a Step, named as the Flow canvas names it: its rule, or `default` for the Default
 * branch. The canvas shows no name on a Branch of a Recipient list Router, so those are numbered. A Branch of a link
 * Router is never asked for: the fan-out is one way out.
 */
function branchOf(graph: FlowGraph, key: string): string | undefined {
  let link = graph.links.find(l => l.to === key);
  while (link) {
    const router = routerOf(graph, link);
    if (router) {
      const position = graph.links.filter(l => l.from === router.key).indexOf(link) + 1;
      return link === defaultBranch(graph, router) ? 'default' : link.rule || `Branch ${position}`;
    }
    const from = link.from;
    link = graph.links.find(l => l.to === from);
  }
  return undefined;
}

/**
 * Every group of Flows that call each other in a circle with Sync Channels; loops that share a Flow are one group.
 * A Channel with a problem carries no messages, so it closes no loop.
 */
function syncLoops(nodes: FlowNode[], channels: Channel[]): SyncLoop[] {
  const sync = channels.filter(channel => channel.kind === 'Sync' && !channel.problem);
  const reachable = (from: number): Set<number> => {
    const seen = new Set<number>();
    const visit = (id: number): void => {
      for (const channel of sync) {
        if (channel.from === id && !seen.has(channel.to)) {
          seen.add(channel.to);
          visit(channel.to);
        }
      }
    };
    visit(from);
    return seen;
  };

  const ids = nodes.map(node => node.flow.id!);
  const reach = new Map(ids.map(id => [id, reachable(id)]));
  const loops: SyncLoop[] = [];
  for (const id of ids.filter(flowId => reach.get(flowId)!.has(flowId))) {
    if (!loops.some(loop => loop.flowIds.includes(id))) {
      const flowIds = ids.filter(other => reach.get(id)!.has(other) && reach.get(other)!.has(id));
      loops.push({ flowIds, channels: sync.filter(channel => flowIds.includes(channel.from) && flowIds.includes(channel.to)) });
    }
  }
  return loops;
}

export {
  FLOW_CARD_SIZE,
  LAYOUT_COLUMN_WIDTH,
  LAYOUT_ROW_HEIGHT,
  SYSTEM_NODE_SIZE,
  SYSTEM_ROW_HEIGHT,
  UNCONNECTED_COLUMN_WIDTH,
  layoutIntegrationGraph,
  layoutSystems,
  newFlowPosition,
  routeChannels,
  routeSystemLines,
  shiftedDownstream,
  systemLineHalf,
  systemSpotBeside,
} from './integration-layout';
export type { ChannelRoute, SystemLineRoute, SystemSide } from './integration-layout';
