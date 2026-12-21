import { FlowRole } from 'app/shared/model/flow.model';
import { Channel, IntegrationGraph, NodePosition, SystemLine, forwardChannels, roleOf } from './integration-graph';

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

/**
 * How a Channel is drawn: straight to its receiver, or around the cards through two points in the gap under its
 * sender's row. The points are in canvas pixels, like the nodes' positions.
 */
export interface ChannelRoute {
  waypoints: NodePosition[];
  /** Where along the line its label sits, from 0 at the sender to 1 at the receiver. */
  labelAt: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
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
      const spanOverlap =
        Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) -
        Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
      return Math.abs(a[across] - c[across]) < SYSTEM_LINE_SPACING && spanOverlap > -SYSTEM_LINE_SPACING;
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
  const roles = new Map(graph.nodes.map(node => [node.flow.id!, roleOf(node, graph)]));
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
