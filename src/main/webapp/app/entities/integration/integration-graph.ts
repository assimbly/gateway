import { IApiHandler } from 'app/entities/api/api.model';
import { DesignStep, FlowGraph, defaultBranch, loadFlowGraph, routerKind, routerOf } from 'app/entities/flow/designer/flow-graph';
import { sourceStepOf } from 'app/entities/flow/flow-status';
import { FLOW_ROLES, FlowRole, IFlow } from 'app/shared/model/flow.model';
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

/**
 * How a line to a System is drawn: from the right side of the sending box to the left side of the receiving one, along
 * axis-aligned segments through `points`, which start and end at the middle of those sides, or of their halves for a
 * line with its reverse (see `systemLineHalf`). A line that enriches may also go from the bottom of its Flow to the top
 * of a System below it. Points are in canvas pixels.
 */
export interface SystemLineRoute {
  sourceSide: 'right' | 'bottom';
  targetSide: 'left' | 'top';
  points: NodePosition[];
}

/** Where a System attached to a Flow by the Flow's role goes: left of a Source, below an Action, right of a Sink. */
export type SystemSide = 'left' | 'below' | 'right';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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

/**
 * How a Channel is drawn: straight to its receiver, or around the cards through two points in the gap under its
 * sender's row. The points are in canvas pixels, like the nodes' positions.
 */
export interface ChannelRoute {
  waypoints: NodePosition[];
  /** Where along the line its label sits, from 0 at the sender to 1 at the receiver. */
  labelAt: number;
}

// The grid of the layout. Keep in step with `.integration-node` in integration-canvas.component.scss: the card is
// 220 by 96px; a column also fits the names of its ways out and a Channel's label, a row the room for Channels.
const CARD_WIDTH = 220;
const CARD_HEIGHT = 96;
export const LAYOUT_COLUMN_WIDTH = 400;
export const LAYOUT_ROW_HEIGHT = 160;

/** Flows without a Channel are laid out in rows of this many, closer together: nothing is drawn between them. */
const UNCONNECTED_PER_ROW = 4;
export const UNCONNECTED_COLUMN_WIDTH = CARD_WIDTH + 40;

// Keep in step with `.integration-system` in integration-canvas.component.scss.
const SYSTEM_WIDTH = 180;
const SYSTEM_HEIGHT = 56;
/** Systems the layout places are stacked this far apart. */
export const SYSTEM_ROW_HEIGHT = 100;

// How far from its Flow a System attached by the Flow's role goes: beside it, room for the line and its arrowhead past
// the + of the card; below it, room for the line without reaching far into the gap under the row. A spot closer than
// the margin to another box is taken.
const SYSTEM_BESIDE_GAP = 80;
const SYSTEM_BELOW_GAP = 40;
const SYSTEM_SPOT_MARGIN = 16;

/** The boxes of a Flow's card and a System's node, in canvas pixels; lines to Systems must not cross them. */
export const FLOW_CARD_SIZE = { width: CARD_WIDTH, height: CARD_HEIGHT };
export const SYSTEM_NODE_SIZE = { width: SYSTEM_WIDTH, height: SYSTEM_HEIGHT };

// How a line to a System goes around the boxes: it leaves and enters a side straight for one of these lengths, runs
// along a lane this far above or below the boxes in its way, and keeps this far clear of any box it passes.
const SYSTEM_LINE_STUBS = [24, 48, 96];
const SYSTEM_LINE_LANE_MARGIN = 20;
const SYSTEM_LINE_CLEARANCE = 8;
const SYSTEM_LINE_BEND_COST = 40;
// Two lines that run side by side closer than this, or a lane that ends where another begins, read as one line; such a
// route costs as much as a long detour.
const SYSTEM_LINE_SPACING = 16;
const SYSTEM_LINE_ALONGSIDE_COST = 1000;
/** Crossing another line reads fine, but a route that needs not is better. */
const SYSTEM_LINE_CROSSING_COST = 200;
/** Lanes are also tried this many spacings further out, so lines that go around the same boxes each get their own. */
const SYSTEM_LINE_EXTRA_LANES = 2;

// Where a Channel that goes around the cards runs: down right of its sender, past the names of the ways out, along a
// lane in the gap under the sender's row, and up or down left of its receiver. Lanes in one gap are far enough apart
// for their labels; each such Channel is shifted sideways a little more, so no two run on top of each other.
const DETOUR_OUT = 130;
const DETOUR_IN = 24;
const DETOUR_SHIFT = 6;
const DETOUR_SHIFTS = 20;
const LANE_MARGIN = 12;
const LANE_SPACING = 20;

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
 * The role a Flow plays in the Integration: the one stored on it, else the one its Channels suggest. A Handler Flow,
 * whose Source is its Operation, and a Flow nothing sends to are where a process starts, so a Source; so is a Flow
 * without any Channel. A Flow that sends to no other is a Sink, any other an Action.
 */
export function roleOf(node: FlowNode, graph: IntegrationGraph): { role: FlowRole; suggested: boolean } {
  const stored = node.flow.type;
  if (stored && FLOW_ROLES.includes(stored)) {
    return { role: stored, suggested: false };
  }
  const id = node.flow.id;
  const receives = graph.channels.some(channel => channel.to === id);
  const sends = graph.channels.some(channel => channel.from === id);
  return { role: node.handler || !receives ? 'source' : sends ? 'action' : 'sink', suggested: true };
}

/**
 * The Flows of this Integration outside the largest group of its Flows that are joined (ADR 0007): by a Channel in
 * either direction, or as Handler Flows of one API, which nothing can send to. A Channel to a Flow of another
 * Integration or through a Camel route Flow joins nothing, as a route belongs in no Integration but the Default one. On
 * a tie the group with the Flow drawn first is the whole. In the order of the nodes.
 */
export function looseFlows(graph: IntegrationGraph): FlowNode[] {
  const members = graph.nodes.filter(node => !node.foreign && !isRouteFlow(node.flow));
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
 * The Action and Sink Flows of this Integration that no other Flow of it sends to, so no message ever reaches them, as
 * after their Source was deleted. A Channel from a Flow of another Integration or from a Camel route Flow feeds
 * nothing, as for looseFlows. Only a stored or chosen role counts: the save sends no suggested one, so the server
 * wouldn't refuse it. A Handler Flow is a Source. In the order of the nodes. Mirrors unfedFlows in
 * IntegrationChannels.java, which refuses the save: keep the two in step.
 */
export function unfedFlows(graph: IntegrationGraph): FlowNode[] {
  const members = graph.nodes.filter(node => !node.foreign && !isRouteFlow(node.flow));
  const memberIds = new Set(members.map(node => node.flow.id));
  const fed = (node: FlowNode): boolean => graph.channels.some(({ from, to }) => to === node.flow.id && from !== to && memberIds.has(from));
  return members.filter(node => {
    const { role, suggested } = roleOf(node, graph);
    return !suggested && (role === 'action' || role === 'sink') && !fed(node);
  });
}

/** The Flows of this Integration that are Camel route Flows, which are Standalone Flows (ADR 0007). */
export function misplacedRouteFlows(graph: IntegrationGraph): FlowNode[] {
  return graph.nodes.filter(node => !node.foreign && isRouteFlow(node.flow));
}

/**
 * Where each System stands, by System id. A System the user placed stands where it was placed. The others go a column
 * beside the Flows, from the top down: on the left a System that only sends to them, on the right one that receives
 * from them or has no line yet.
 */
export function layoutSystems(graph: IntegrationGraph, flowPositions: Map<number, NodePosition>): Map<number, NodePosition> {
  const positions = new Map(graph.systems.flatMap(system => (system.position ? [[system.id, system.position] as const] : [])));
  const cards = [...flowPositions.values()];
  const left = cards.length ? Math.min(...cards.map(card => card.x)) - LAYOUT_COLUMN_WIDTH : 0;
  const right = cards.length ? Math.max(...cards.map(card => card.x)) + LAYOUT_COLUMN_WIDTH : 0;
  const top = cards.length ? Math.min(...cards.map(card => card.y)) : 0;
  const taken = (spot: NodePosition): boolean =>
    [...positions.values()].some(other => Math.abs(spot.x - other.x) < SYSTEM_WIDTH && Math.abs(spot.y - other.y) < SYSTEM_HEIGHT);
  for (const system of graph.systems.filter(other => !positions.has(other.id))) {
    const lines = graph.systemLines.filter(line => line.systemId === system.id);
    const onlySends = lines.length > 0 && lines.every(line => line.direction === 'TO_FLOW');
    const spot = { x: onlySends ? left : right, y: top };
    while (taken(spot)) {
      spot.y += SYSTEM_ROW_HEIGHT;
    }
    positions.set(system.id, spot);
  }
  return positions;
}

/**
 * Where a System attached to a Flow by the Flow's role goes: left of the Flow, below it or right of it, its middle in
 * line with the Flow's so the line can go straight. A spot that another Flow or System takes moves on, down for one
 * beside the Flow, right for one below it, until it is free.
 */
export function systemSpotBeside(
  flow: NodePosition,
  side: SystemSide,
  flowPositions: Map<number, NodePosition>,
  systemPositions: Map<number, NodePosition>,
): NodePosition {
  const boxes: Box[] = [
    ...[...flowPositions.values()].map(at => ({ ...at, ...FLOW_CARD_SIZE })),
    ...[...systemPositions.values()].map(at => ({ ...at, ...SYSTEM_NODE_SIZE })),
  ];
  const spots: Record<SystemSide, NodePosition> = {
    left: { x: flow.x - SYSTEM_BESIDE_GAP - SYSTEM_WIDTH, y: flow.y + (CARD_HEIGHT - SYSTEM_HEIGHT) / 2 },
    below: { x: flow.x + (CARD_WIDTH - SYSTEM_WIDTH) / 2, y: flow.y + CARD_HEIGHT + SYSTEM_BELOW_GAP },
    right: { x: flow.x + CARD_WIDTH + SYSTEM_BESIDE_GAP, y: flow.y + (CARD_HEIGHT - SYSTEM_HEIGHT) / 2 },
  };
  const spot = { ...spots[side] };
  const taken = (): boolean =>
    boxes.some(
      box =>
        spot.x - SYSTEM_SPOT_MARGIN < box.x + box.width &&
        box.x < spot.x + SYSTEM_WIDTH + SYSTEM_SPOT_MARGIN &&
        spot.y - SYSTEM_SPOT_MARGIN < box.y + box.height &&
        box.y < spot.y + SYSTEM_HEIGHT + SYSTEM_SPOT_MARGIN,
    );
  while (taken()) {
    if (side === 'below') {
      spot.x += SYSTEM_WIDTH + SYSTEM_SPOT_MARGIN;
    } else {
      spot.y += SYSTEM_ROW_HEIGHT;
    }
  }
  return spot;
}

/**
 * Which half of both its boxes a line ends on. A System and a Flow with a line each way would have both lines meet the
 * same side middles and run on top of each other, so the line into the Flow takes the top halves and the other the
 * bottom halves; a line that enriches takes the half the line into the Flow leaves, else the top. Undefined for a line
 * without another between the same two: it ends on the middle of a side.
 */
export function systemLineHalf(line: SystemLine, lines: SystemLine[]): 'top' | 'bottom' | undefined {
  const others = lines.filter(
    other => other.systemId === line.systemId && other.flowId === line.flowId && other.direction !== line.direction,
  );
  if (!others.length) {
    return undefined;
  }
  if (line.direction === 'ENRICH') {
    return others.some(other => other.direction === 'TO_FLOW') ? 'bottom' : 'top';
  }
  return line.direction === 'TO_FLOW' ? 'top' : 'bottom';
}

/**
 * How each line to a System is drawn, in the order of `graph.systemLines`. A line that passed over a box other than its
 * two ends would seem to join that box, so each line takes the shortest of a few axis-aligned routes that clear every
 * box: straight across, or out of the sender's right side, along a lane, and into the receiver's left side. Of those,
 * it avoids running alongside a line routed before it. A line that no such route clears, which only a crowded
 * placement can cause, takes the one that crosses the fewest boxes.
 */
export function routeSystemLines(
  graph: IntegrationGraph,
  flowPositions: Map<number, NodePosition>,
  systemPositions: Map<number, NodePosition>,
): SystemLineRoute[] {
  const flowBoxes = new Map(graph.nodes.map(({ flow }) => [flow.id!, { ...flowPositions.get(flow.id!)!, ...FLOW_CARD_SIZE }]));
  const systemBoxes = new Map(graph.systems.map(({ id }) => [id, { ...systemPositions.get(id)!, ...SYSTEM_NODE_SIZE }]));
  const boxes: Box[] = [...flowBoxes.values(), ...systemBoxes.values()];
  const routed: NodePosition[][] = [];
  return graph.systemLines.map(line => {
    const system = systemBoxes.get(line.systemId)!;
    const flow = flowBoxes.get(line.flowId)!;
    // A line that enriches goes from the Flow, which asks, to the System, as one from the Flow does.
    const [source, target] = line.direction === 'TO_FLOW' ? [system, flow] : [flow, system];
    const others = boxes.filter(box => box !== source && box !== target);
    const half = systemLineHalf(line, graph.systemLines);
    const ends = half ? ([halfOf(source, half), halfOf(target, half)] as const) : undefined;
    const downward = line.direction === 'ENRICH' && !half ? downwardCandidates(source, target) : [];
    const crossings = (route: SystemLineRoute): number =>
      others.filter(box => crosses(route.points, box, SYSTEM_LINE_CLEARANCE)).length +
      [source, target].filter(box => crosses(route.points, box, 0)).length;
    let best: { route: SystemLineRoute; crossed: number; cost: number } | undefined;
    for (const route of [...systemLineCandidates(source, target, others, ends), ...downward]) {
      const crossed = crossings(route);
      const cost =
        routeCost(route.points) +
        alongside(route.points, routed) * SYSTEM_LINE_ALONGSIDE_COST +
        linesCrossed(route.points, routed) * SYSTEM_LINE_CROSSING_COST;
      if (!best || crossed < best.crossed || (crossed === best.crossed && cost < best.cost)) {
        best = { route, crossed, cost };
      }
    }
    routed.push(best!.route.points);
    return best!.route;
  });
}

/** How often the route crosses another line at a right angle. */
function linesCrossed(points: NodePosition[], others: NodePosition[][]): number {
  const segments = (route: NodePosition[]): [NodePosition, NodePosition][] => route.slice(1).map((point, i) => [route[i], point]);
  const theirs = others.flatMap(segments);
  const between = (value: number, one: number, other: number): boolean => Math.min(one, other) < value && value < Math.max(one, other);
  return segments(points).reduce(
    (count, [a, b]) =>
      count +
      theirs.filter(([c, d]) =>
        a.y === b.y
          ? c.x === d.x && between(c.x, a.x, b.x) && between(a.y, c.y, d.y)
          : c.y === d.y && between(a.x, c.x, d.x) && between(c.y, a.y, b.y),
      ).length,
    0,
  );
}

/**
 * How many inner segments of the route run beside an inner segment of another line, closer than the spacing. The first
 * and last segments are left out: lines that meet at one side of a box share where they end.
 */
function alongside(points: NodePosition[], others: NodePosition[][]): number {
  const inner = (route: NodePosition[]): [NodePosition, NodePosition][] => route.slice(1, -2).map((point, i) => [point, route[i + 2]]);
  const theirs = others.flatMap(inner);
  return inner(points).filter(([a, b]) =>
    theirs.some(([c, d]) => {
      const horizontal = a.y === b.y;
      if (horizontal !== (c.y === d.y)) {
        return false;
      }
      const [along, across] = horizontal ? (['x', 'y'] as const) : (['y', 'x'] as const);
      const overlap =
        Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) -
        Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
      return Math.abs(a[across] - c[across]) < SYSTEM_LINE_SPACING && overlap > -SYSTEM_LINE_SPACING;
    }),
  ).length;
}

/**
 * Every route out of the right side of the sender, along a horizontal lane and into the left side of the receiver, that
 * never turns back. Like a Channel, a line leaves where the dots sit and arrives on the other side: an arrowhead on the
 * right side would hide under the dot and read as the line leaving there. It starts and ends on the sides of `ends`,
 * the halves of the boxes a line with its reverse takes.
 */
function systemLineCandidates(
  source: Box,
  target: Box,
  others: Box[],
  [sourceEnd, targetEnd]: readonly [Box, Box] = [source, target],
): SystemLineRoute[] {
  const routes: SystemLineRoute[] = [];
  const a = sidePoint(sourceEnd, 'right');
  const b = sidePoint(targetEnd, 'left');
  for (const stub of SYSTEM_LINE_STUBS) {
    const out = { x: a.x + stub, y: a.y };
    const into = { x: b.x - stub, y: b.y };
    for (const lane of laneHeights(a, b, out.x, into.x, [source, target, ...others])) {
      const points = simplified([a, out, { x: out.x, y: lane }, { x: into.x, y: lane }, into, b]);
      if (points) {
        routes.push({ sourceSide: 'right', targetSide: 'left', points });
      }
    }
  }
  return routes;
}

/**
 * For a line that enriches, every route out of the bottom of the Flow, along a horizontal lane and into the top of a
 * System below it: straight down when the System stands under the Flow, where it is attached. None to a System that
 * is not below the Flow.
 */
function downwardCandidates(source: Box, target: Box): SystemLineRoute[] {
  const a = { x: source.x + source.width / 2, y: source.y + source.height };
  const b = { x: target.x + target.width / 2, y: target.y };
  const lanes = [...SYSTEM_LINE_STUBS.flatMap(stub => [a.y + stub, b.y - stub]), (a.y + b.y) / 2].filter(lane => a.y < lane && lane < b.y);
  return [...new Set(lanes)].flatMap(lane => {
    const points = simplified([a, { x: a.x, y: lane }, { x: b.x, y: lane }, b]);
    return points ? [{ sourceSide: 'bottom' as const, targetSide: 'top' as const, points }] : [];
  });
}

/** Straight on from either end, halfway, and just above or below the boxes between the two legs, or all boxes. */
function laneHeights(a: NodePosition, b: NodePosition, fromX: number, toX: number, boxes: Box[]): number[] {
  const left = Math.min(fromX, toX);
  const right = Math.max(fromX, toX);
  const between = boxes.filter(box => box.x < right && box.x + box.width > left);
  const above = (some: Box[]): number => Math.min(...some.map(box => box.y)) - SYSTEM_LINE_LANE_MARGIN;
  const below = (some: Box[]): number => Math.max(...some.map(box => box.y + box.height)) + SYSTEM_LINE_LANE_MARGIN;
  const outward = (lane: number, step: number): number[] =>
    Array.from({ length: SYSTEM_LINE_EXTRA_LANES + 1 }, (_, i) => lane + i * step * SYSTEM_LINE_SPACING);
  const around = (some: Box[]): number[] => [...outward(above(some), -1), ...outward(below(some), 1)];
  return [a.y, b.y, (a.y + b.y) / 2, ...(between.length ? around(between) : []), ...around(boxes)];
}

function halfOf(box: Box, half: 'top' | 'bottom'): Box {
  return { ...box, y: half === 'top' ? box.y : box.y + box.height / 2, height: box.height / 2 };
}

function sidePoint(box: Box, side: 'left' | 'right'): NodePosition {
  return { x: side === 'right' ? box.x + box.width : box.x, y: box.y + box.height / 2 };
}

/** The route without repeated points and points in the middle of a straight run; undefined when it turns back on itself. */
function simplified(points: NodePosition[]): NodePosition[] | undefined {
  const distinctPoints = points.filter((point, i) => i === 0 || point.x !== points[i - 1].x || point.y !== points[i - 1].y);
  const route: NodePosition[] = [distinctPoints[0]];
  for (const point of distinctPoints.slice(1)) {
    const last = route[route.length - 1];
    const before = route[route.length - 2];
    const direction = { x: Math.sign(point.x - last.x), y: Math.sign(point.y - last.y) };
    if (before) {
      const previous = { x: Math.sign(last.x - before.x), y: Math.sign(last.y - before.y) };
      if (direction.x === -previous.x && direction.y === -previous.y) {
        return undefined;
      }
      if (direction.x === previous.x && direction.y === previous.y) {
        route.pop();
      }
    }
    route.push(point);
  }
  return route;
}

function routeCost(points: NodePosition[]): number {
  const length = points.slice(1).reduce((sum, point, i) => sum + Math.abs(point.x - points[i].x) + Math.abs(point.y - points[i].y), 0);
  return length + (points.length - 2) * SYSTEM_LINE_BEND_COST;
}

/** Whether a segment of the route runs inside the box grown by `margin`; touching its edge, where a line starts, is not crossing. */
function crosses(points: NodePosition[], box: Box, margin: number): boolean {
  const left = box.x - margin;
  const right = box.x + box.width + margin;
  const top = box.y - margin;
  const bottom = box.y + box.height + margin;
  return points.slice(1).some((point, i) => {
    const from = points[i];
    if (from.y === point.y) {
      return top < from.y && from.y < bottom && Math.max(Math.min(from.x, point.x), left) < Math.min(Math.max(from.x, point.x), right);
    }
    return left < from.x && from.x < right && Math.max(Math.min(from.y, point.y), top) < Math.min(Math.max(from.y, point.y), bottom);
  });
}

/**
 * Where each Flow stands. A Flow of this Integration the user placed stands where it was placed; the others are put
 * beside the Flows they exchange messages with. When nothing was placed yet, the whole picture is laid out on a grid.
 */
export function layoutIntegrationGraph(graph: IntegrationGraph): Map<number, NodePosition> {
  // The place of a Flow of another Integration belongs to its own Integration's canvas.
  const placed = new Map(
    graph.nodes.flatMap(({ flow, foreign }) =>
      !foreign && flow.coordinateX != null && flow.coordinateY != null
        ? [[flow.id!, { x: flow.coordinateX, y: flow.coordinateY }] as const]
        : [],
    ),
  );
  return placed.size ? besidePlaced(graph, placed) : gridLayout(graph);
}

/**
 * Puts a Flow without a place right of the positioned Flow that sends to it or left of the one it sends to, by the
 * first such Channel, a row lower while a card stands there; a chain of them grows outward. The Flows that are still
 * left go in rows under the picture.
 */
function besidePlaced(graph: IntegrationGraph, positions: Map<number, NodePosition>): Map<number, NodePosition> {
  const ids = graph.nodes.map(node => node.flow.id!);
  const taken = (spot: NodePosition): boolean => [...positions.values()].some(other => overlap(spot, other));
  let added = true;
  while (added) {
    added = false;
    for (const id of ids.filter(other => !positions.has(other))) {
      const channel = graph.channels.find(c => (c.to === id && positions.has(c.from)) || (c.from === id && positions.has(c.to)));
      if (channel) {
        const beside = channel.to === id ? positions.get(channel.from)! : positions.get(channel.to)!;
        const spot = { x: beside.x + (channel.to === id ? LAYOUT_COLUMN_WIDTH : -LAYOUT_COLUMN_WIDTH), y: beside.y };
        while (taken(spot)) {
          spot.y += LAYOUT_ROW_HEIGHT;
        }
        positions.set(id, spot);
        added = true;
      }
    }
  }
  const shown = [...positions.values()];
  const left = Math.min(...shown.map(position => position.x));
  const top = Math.max(...shown.map(position => position.y)) + 2 * LAYOUT_ROW_HEIGHT;
  ids
    .filter(id => !positions.has(id))
    .forEach((id, i) =>
      positions.set(id, {
        x: left + (i % UNCONNECTED_PER_ROW) * UNCONNECTED_COLUMN_WIDTH,
        y: top + Math.floor(i / UNCONNECTED_PER_ROW) * LAYOUT_ROW_HEIGHT,
      }),
    );
  return positions;
}

/** Whether two cards at these positions cover each other, wholly or in part. */
function overlap(a: NodePosition, b: NodePosition): boolean {
  return Math.abs(a.x - b.x) < CARD_WIDTH && Math.abs(a.y - b.y) < CARD_HEIGHT;
}

/**
 * Where a Flow added on the canvas goes: a column after or before the Flow it is added from, at its height, as the
 * layout puts a receiver or sender. Otherwise a Source goes in front, where the process starts: in the column of the
 * Source Flows shown (`added.sources`), else a column left of the left-most Flow; any other Flow goes right of the
 * right-most Flow. At `centre` when no Flow is drawn yet. A row lower while a card stands there.
 */
export function newFlowPosition(
  taken: NodePosition[],
  beside?: { of: NodePosition; side: 'after' | 'before' },
  centre: NodePosition = { x: 0, y: 0 },
  added?: { role: FlowRole; sources: NodePosition[] },
): NodePosition {
  let spot: NodePosition;
  if (beside) {
    spot = { x: beside.of.x + (beside.side === 'after' ? LAYOUT_COLUMN_WIDTH : -LAYOUT_COLUMN_WIDTH), y: beside.of.y };
  } else if (added?.role === 'source' && added.sources.length) {
    const x = Math.min(...added.sources.map(source => source.x));
    spot = { x, y: Math.min(...added.sources.filter(source => source.x === x).map(source => source.y)) };
  } else if (added?.role === 'source' && taken.length) {
    const leftMost = taken.reduce((left, other) => (other.x < left.x ? other : left));
    spot = { x: leftMost.x - LAYOUT_COLUMN_WIDTH, y: leftMost.y };
  } else if (taken.length) {
    const rightMost = taken.reduce((right, other) => (other.x > right.x ? other : right));
    spot = { x: rightMost.x + LAYOUT_COLUMN_WIDTH, y: rightMost.y };
  } else {
    spot = { ...centre };
  }
  while (taken.some(other => overlap(spot, other))) {
    spot = { ...spot, y: spot.y + LAYOUT_ROW_HEIGHT };
  }
  return spot;
}

/**
 * Where the Flows go that make room for a Flow put in front of `first`: it and every Flow of this Integration it sends
 * to, directly or further on, one column right. A Flow of another Integration keeps its place, which belongs to its own
 * canvas, and what it sends to is not followed; a loop is followed once.
 */
export function shiftedDownstream(graph: IntegrationGraph, first: number, positions: Map<number, NodePosition>): Map<number, NodePosition> {
  const foreign = new Set(graph.nodes.filter(node => node.foreign).map(node => node.flow.id!));
  const shifted = new Map<number, NodePosition>();
  const next = [first];
  while (next.length) {
    const id = next.pop()!;
    const at = positions.get(id);
    if (shifted.has(id) || foreign.has(id) || !at) {
      continue;
    }
    shifted.set(id, { x: at.x + LAYOUT_COLUMN_WIDTH, y: at.y });
    next.push(...graph.channels.filter(channel => channel.from === id).map(channel => channel.to));
  }
  return shifted;
}

/**
 * Lays the Flows out from left to right: a Flow sits one column right of the Flows that send to it, Flows in one
 * column are stacked in node order, and Flows without a Channel go in rows below them. A Source Flow stands in the
 * first column and a Sink Flow in the last, so the picture reads from where messages come in to where they leave.
 */
function gridLayout(graph: IntegrationGraph): Map<number, NodePosition> {
  const ids = graph.nodes.map(node => node.flow.id!);
  const forward = forwardChannels(ids, graph.channels);
  const roles = new Map(graph.nodes.map(node => [node.flow.id!, roleOf(node, graph).role]));
  const columns = new Map<number, number>();
  const columnOf = (id: number): number => {
    if (!columns.has(id)) {
      const after = forward.filter(channel => channel.to === id).map(channel => columnOf(channel.from) + 1);
      columns.set(id, roles.get(id) === 'source' ? 0 : Math.max(0, ...after));
    }
    return columns.get(id)!;
  };
  const at = (column: number, row: number, columnWidth = LAYOUT_COLUMN_WIDTH): NodePosition => ({
    x: column * columnWidth,
    y: row * LAYOUT_ROW_HEIGHT,
  });

  const positions = new Map<number, NodePosition>();
  const rowsUsed = new Map<number, number>();
  const connected = ids.filter(id => graph.channels.some(channel => channel.from === id || channel.to === id));
  const last = Math.max(0, ...connected.map(columnOf));
  for (const id of connected) {
    const column = roles.get(id) === 'sink' ? last : columnOf(id);
    const row = rowsUsed.get(column) ?? 0;
    rowsUsed.set(column, row + 1);
    positions.set(id, at(column, row));
  }
  // An empty row in between, so the unconnected Flows don't read as part of the first columns.
  const firstRow = rowsUsed.size ? Math.max(...rowsUsed.values()) + 1 : 0;
  ids
    .filter(id => !connected.includes(id))
    .forEach((id, i) =>
      positions.set(id, at(i % UNCONNECTED_PER_ROW, firstRow + Math.floor(i / UNCONNECTED_PER_ROW), UNCONNECTED_COLUMN_WIDTH)),
    );
  return positions;
}

/**
 * How each Channel is drawn, in the order of `graph.channels`. A Channel to a Flow that stands to the right of its
 * sender, with room for the arrowhead and no other card in between, goes straight there; one that goes back, stays in
 * its column, passes a card or returns to its sender would cross cards or lie on another Channel, so it goes around.
 */
export function routeChannels(graph: IntegrationGraph, positions: Map<number, NodePosition>): ChannelRoute[] {
  const lanesUsed = new Map<number, number>();
  let detours = 0;
  return graph.channels.map(channel => {
    const from = positions.get(channel.from)!;
    const to = positions.get(channel.to)!;
    if (to.x - (from.x + CARD_WIDTH) >= 2 * DETOUR_IN && !cardBetween(graph, positions, channel)) {
      return { waypoints: [], labelAt: 0.5 };
    }
    // By band rather than by exact height, so two senders a few pixels apart don't share a lane.
    const band = Math.round(from.y / LAYOUT_ROW_HEIGHT);
    const lane = lanesUsed.get(band) ?? 0;
    lanesUsed.set(band, lane + 1);
    const shift = (detours++ % DETOUR_SHIFTS) * DETOUR_SHIFT;
    const laneY = from.y + CARD_HEIGHT + LANE_MARGIN + lane * LANE_SPACING;
    const down = { x: from.x + CARD_WIDTH + DETOUR_OUT - shift, y: laneY };
    const up = { x: to.x - DETOUR_IN - shift, y: laneY };
    return { waypoints: [down, up], labelAt: middleOfLane(from, down, up, to) };
  });
}

/** Whether another card stands in the box from the sender's right side to the receiver's left side, over both heights. */
function cardBetween(graph: IntegrationGraph, positions: Map<number, NodePosition>, channel: Channel): boolean {
  const from = positions.get(channel.from)!;
  const to = positions.get(channel.to)!;
  const left = from.x + CARD_WIDTH;
  const top = Math.min(from.y, to.y);
  const bottom = Math.max(from.y, to.y) + CARD_HEIGHT;
  return graph.nodes.some(({ flow }) => {
    const card = positions.get(flow.id!)!;
    return (
      flow.id !== channel.from &&
      flow.id !== channel.to &&
      card.x < to.x &&
      card.x + CARD_WIDTH > left &&
      card.y < bottom &&
      card.y + CARD_HEIGHT > top
    );
  });
}

/** Where the middle of the lane lies along the whole line, taking the sender's way out as the middle of its side. */
function middleOfLane(from: NodePosition, down: NodePosition, up: NodePosition, to: NodePosition): number {
  const before = down.x - (from.x + CARD_WIDTH) + Math.abs(down.y - (from.y + CARD_HEIGHT / 2));
  const lane = Math.abs(down.x - up.x);
  const after = Math.abs(to.y + CARD_HEIGHT / 2 - up.y) + (to.x - up.x);
  return (before + lane / 2) / (before + lane + after);
}

/**
 * Every Channel except those that close a circle, found by walking the Channels from the Flows nothing sends to. A
 * Channel back to a Flow on the way there closes a circle; leaving it out keeps a loop from pushing Flows ever further
 * right.
 */
function forwardChannels(ids: number[], channels: Channel[]): Channel[] {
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

/** Why a Camel route Flow can't be moved into an Integration other than the Default Integration (ADR 0007). */
export const ROUTE_FLOW_STANDALONE = 'A Camel route Flow is a Standalone Flow: it can only be in the Default Integration.';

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
