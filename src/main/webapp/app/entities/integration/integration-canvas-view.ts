import { Params } from '@angular/router';
import { IconName } from '@fortawesome/fontawesome-svg-core';

import { IApiHandler } from 'app/entities/api/api.model';
import { editorParam, hasModes } from 'app/entities/flow/designer/flow-graph';
import { IFlowStats } from 'app/entities/flow/flow.service';
import { FlowStatsSection, flowStatsSections, formatCount, formatTimestamp } from 'app/entities/flow/flow-stats';
import { flowTypeIcon, flowTypeLabel, sourceStepOf } from 'app/entities/flow/flow-status';
import { parseMapperIdOption } from 'app/entities/flow/editor/mapper-step-editor.component';
import { FlowRole, IFlow } from 'app/shared/model/flow.model';
import { LineDirection } from 'app/shared/model/integration.model';
import { IStep } from 'app/shared/model/step.model';
import {
  Channel,
  ChannelKind,
  ChannelRoute,
  FlowNode,
  IntegrationGraph,
  NodePosition,
  SystemLine,
  SystemLineRoute,
  SystemSide,
  TOPIC_PREFIX,
  isRouteFlow,
  looseFlows,
  misplacedRouteFlows,
  nameOf,
  systemLineHalf,
  receivingKind,
  roleOf,
  topicName,
  unfedFlows,
} from './integration-graph';
import { RequestEnd, answersRequestAt } from './integration-edit';
import { RouteRead } from './integration-route';
import { isWebsite } from './system-dialog.component';

/** What the Integration canvas shows of a Flow; pure functions of the graph, so the component only holds state. */
export interface NodeView {
  id: number;
  name: string;
  type: string;
  /** The icon of the Flow's editor type, shown before `type`. */
  typeIcon: IconName;
  role: FlowRole;
  /** The Flow has no stored role, so `role` is the one its Channels suggest. */
  roleSuggested: boolean;
  /** The Flow's notes, trimmed; unset when it has none. */
  notes?: string;
  /** The notes as the card's tooltip shows them, cut so a long text never covers the canvas. */
  notesTooltip?: string;
  draft: boolean;
  /** Set when the card is marked Not connected (ADR 0007): why, as its title. Never in the Default Integration. */
  notConnected?: string;
  foreign: boolean;
  /** The name of the Integration a Flow of another Integration belongs to. */
  integrationName?: string;
  handler?: IApiHandler;
  /** Opens the Flow's editor, which leads back to this canvas, also for a Flow of another Integration. */
  editorQuery: Params;
  /** The Mappers the Flow's Steps use, each once, in Step order. */
  mapperIds: string[];
  /** A Mapper Flow, whose work is in its Mapper, so the panel leads there first. */
  mapperFlow: boolean;
  /** A Mapper Flow with a Mapper Step that has no Mapper yet, which the panel creates one for. */
  needsMapper: boolean;
  position: NodePosition;
  /** The connectors the Flow's Channels leave from, spread over the right side of the node. */
  connectors: ConnectorView[];
  /**
   * The Channel kind the Flow takes in, with its label as on a Channel and, for a Topic, the Topic's name; unset when it
   * takes no messages from Flows.
   */
  receives?: { kind: ChannelKind; label: string; topic?: string };
  /**
   * Set on a Camel route Flow, which sets the kind it receives in its own editor: the kind's label and the uri of the
   * `<from>` it receives by; `receives` is unset when no `<from>` takes messages from Flows.
   */
  route?: { receives?: { label: string; uri: string } };
}

/**
 * A way out of a Flow, which a Channel can be drawn from, or a Step in the middle of the Flow that calls another Flow
 * and waits for the answer, which nothing can be drawn from.
 */
export interface ConnectorView {
  id: string;
  flowId: number;
  /** Unset on the connector of a Step in the middle of the Flow. */
  wayOutId?: number;
  /**
   * A Channel can be drawn from it: a way out. Drawing from a Camel route Flow's is refused with the Endpoint to add to
   * the route, so it is drawable too.
   */
  drawable: boolean;
  /**
   * Set where a Handler Flow answers the request at this way out: a Channel drawn from its Response calls the receiver
   * before it and waits for the answer (`waits`); drawing from anywhere else there is refused.
   */
  answersRequest?: RequestEnd;
  name?: string;
  title: string;
  top: number;
}

export interface ChannelView {
  key: string;
  from: string;
  to: string;
  label: string;
  reply: boolean;
  problem?: string;
  /** The Endpoint a Camel route needs for the Channel to deliver, with the problem. */
  endpoint?: string;
  inLoop: boolean;
  /** The points a Channel that goes around the cards passes through; none for one that goes straight. */
  waypoints: NodePosition[];
  labelAt: number;
  /** The Channel as the model reads it, which deleting it takes. */
  channel: Channel;
  fromName: string;
  toName: string;
  /** The sender is a Camel route Flow, so the canvas can't delete the Channel. */
  fromRoute: boolean;
  /** The receiver is a Camel route Flow, which sets the kind in its own editor. */
  toRoute: boolean;
}

/** What the Integration canvas shows of a System placed on it. */
export interface SystemView {
  id: number;
  name: string;
  description?: string;
  /** Its website, only when an http or https url: the canvas opens nothing else. */
  url?: string;
  position: NodePosition;
  /** The connector its lines end on, which covers the whole node, so a line meets the middle of the side its route uses. */
  connectorId: string;
  /** The dot a line to a Flow is drawn from. */
  outConnectorId: string;
  /** Where a line drawn from a Flow's way out is dropped; Foblex also picks it for a drop anywhere on the node. */
  inConnectorId: string;
}

/** A line between a System and a Flow, from the one that sends to the one that receives, or from the Flow that asks. */
export interface SystemLineView {
  key: string;
  from: string;
  to: string;
  /** Who sends to whom, such as "SAP sends to Order intake", or "SAP enriches Order check"; the line's accessible name. */
  label: string;
  /** The Flow asks the System and carries on with its answer, so the line has an arrowhead at both ends. */
  enrich: boolean;
  sourceSide: SystemLineRoute['sourceSide'];
  targetSide: SystemLineRoute['targetSide'];
  /** Every bend of the line, so Foblex draws the route the model chose around the boxes. */
  waypoints: NodePosition[];
  /** The line as the model reads it, which reversing or deleting it takes. */
  line: SystemLine;
  flowName: string;
}

export interface Warning {
  kind: 'loop' | 'problem' | 'not-connected' | 'route-flow' | 'no-sender';
  text: string;
  /** The Endpoint a Camel route needs, on a problem that the route has to fix. */
  endpoint?: string;
}

export function nodeViews(
  graph: IntegrationGraph,
  positions: Map<number, NodePosition>,
  drafts: Set<number>,
  integrationNames: Map<number, string>,
  standalone = false,
): NodeView[] {
  const loose = standalone ? [] : looseFlows(graph);
  const misplaced = standalone ? [] : misplacedRouteFlows(graph);
  return graph.nodes.map(node => {
    const { flow, foreign, handler } = node;
    const { role, suggested } = roleOf(node, graph);
    const notes = flow.notes?.trim() || undefined;
    return {
      id: flow.id!,
      name: flow.name || `Flow ${flow.id}`,
      type: flowTypeLabel(flow.editorType),
      typeIcon: flowTypeIcon(flow.editorType),
      role,
      roleSuggested: suggested,
      notes,
      notesTooltip: notes && cutNotes(notes),
      draft: drafts.has(flow.id!),
      ...(loose.includes(node) ? { notConnected: 'This Flow is not joined to the other Flows of this Integration.' } : {}),
      ...(misplaced.includes(node) ? { notConnected: 'A Camel route Flow is a Standalone Flow. Move it to the Default Integration.' } : {}),
      foreign,
      integrationName: foreign ? integrationNames.get(flow.integrationId!) || 'another Integration' : undefined,
      handler,
      editorQuery: { mode: 'edit', editor: editorParam(flow.editorType), id: flow.id, returnTo: `/integrations/${graph.integrationId}` },
      mapperIds: [
        ...new Set(
          (flow.steps ?? []).filter(step => step.componentType?.toLowerCase() === 'mapper').map(step => parseMapperIdOption(step.options)),
        ),
      ].filter(id => id),
      mapperFlow: flow.editorType === 'mapper',
      needsMapper: flow.editorType === 'mapper' && !!mapperStepWithoutMapper(flow.steps),
      position: positions.get(flow.id!)!,
      connectors: connectorsOf(node, graph.channels),
      receives: receivesOf(node),
      ...(node.route ? { route: routeView(node.route) } : {}),
    };
  });
}

/**
 * Opens a Flow's editor from the canvas's Test: in Test mode where the editor has one, and back to the tab of Test it
 * was opened from, the Tester or the Stats. A Flow of another Integration opens in Test mode too, and leads back to this
 * canvas.
 */
export function testModeQuery(editorQuery: Params, tab?: 'stats'): Params {
  return {
    ...editorQuery,
    ...(hasModes(editorQuery['editor']) ? { view: 'test' } : {}),
    returnTo: `${editorQuery['returnTo']}?view=test${tab ? `&tab=${tab}` : ''}`,
  };
}

/** A Flow's stats as the Stats view read them: null when the runtime answered without any, 'unread' when the read failed. */
export type FlowStatsRead = IFlowStats | null | 'unread';

/** A Flow in the sidebar of Test's Stats tab, which a click selects to show all its stats. */
export interface StatsRow {
  id: number;
  name: string;
  /** The messages of a started Flow, with the times only when there are any; unset until its stats are read. */
  counts?: { completed: string; failed: string; pending: string; lastCompleted?: string; lastFailed?: string };
  /** Why the row has no counts once its stats are read: the Flow isn't running, or its stats could not be read. */
  note?: string;
}

/** A row per Flow of this Integration, by name; the Flows of other Integrations are in their own Integration's Stats view. */
export function statsRows(nodes: NodeView[], stats: Map<number, FlowStatsRead>): StatsRow[] {
  return nodes
    .filter(node => !node.foreign)
    .map(node => ({ id: node.id, name: node.name, ...statsOf(stats.get(node.id)) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** As in a Flows row, a Flow has no stats to show unless the runtime says it is started. */
function statsOf(read: FlowStatsRead | undefined): Pick<StatsRow, 'counts' | 'note'> {
  if (read === undefined) {
    return {};
  }
  if (read === 'unread') {
    return { note: 'Stats could not be read' };
  }
  if (read?.status?.toLowerCase() !== 'started') {
    return { note: 'Not running' };
  }
  const time = (value: unknown): string | undefined => {
    const shown = formatTimestamp(value);
    return shown === '—' ? undefined : shown;
  };
  return {
    counts: {
      completed: formatCount(read.transactionsCompleted),
      failed: formatCount(read.transactionsFailed),
      pending: formatCount(read.transactionsPending),
      lastCompleted: time(read.lastCompleted),
      lastFailed: time(read.lastFailed),
    },
  };
}

/** The stats of the Flow selected on Test's Stats tab, for `jhi-flow-stats-sections`. */
export interface FlowStatsPanel {
  loading: boolean;
  empty: boolean;
  /** Why there are no stats, once they are read. */
  emptyMessage: string;
  sections: FlowStatsSection[];
}

/** As in the stats popover of the Flows list: the stats of a started Flow, else why there are none. */
export function flowStatsPanel(read: FlowStatsRead | undefined): FlowStatsPanel {
  if (read === undefined) {
    return { loading: true, empty: false, emptyMessage: '', sections: [] };
  }
  if (read === 'unread') {
    return { loading: false, empty: true, emptyMessage: 'The stats could not be read.', sections: [] };
  }
  if (read?.status?.toLowerCase() !== 'started') {
    return { loading: false, empty: true, emptyMessage: "There are no stats while the Flow isn't running.", sections: [] };
  }
  return { loading: false, empty: false, emptyMessage: '', sections: flowStatsSections(read) };
}

export const NOTES_TOOLTIP_LENGTH = 500;

/** Notes cut after `NOTES_TOOLTIP_LENGTH` characters, with "…" to say there is more; the side panel shows them all. */
export function cutNotes(notes: string): string {
  return notes.length > NOTES_TOOLTIP_LENGTH ? `${notes.slice(0, NOTES_TOOLTIP_LENGTH).trimEnd()}…` : notes;
}

/** The first Mapper Step that has no Mapper attached, as its editor attaches one: by `mapperId` in its options. */
export function mapperStepWithoutMapper(steps: IStep[] | null | undefined): IStep | undefined {
  return steps?.find(step => step.componentType?.toLowerCase() === 'mapper' && !parseMapperIdOption(step.options));
}

/** Read as changing the kind reads it: a Handler Flow receives from its Operation, whatever its Source says. */
function receivesOf({ flow, handler }: FlowNode): NodeView['receives'] {
  const source = sourceStepOf(flow.steps);
  const kind = handler ? undefined : receivingKind(source);
  if (!kind) {
    return undefined;
  }
  if (kind !== 'Topic') {
    return { kind, label: kind };
  }
  const topic = topicName(source!);
  return { kind, label: `Topic: ${topic}`, topic };
}

function routeView({ receives }: RouteRead): NonNullable<NodeView['route']> {
  if (!receives) {
    return {};
  }
  const label = receives.kind === 'Topic' ? `Topic: ${receives.target.slice(TOPIC_PREFIX.length)}` : receives.kind;
  return { receives: { label, uri: receives.uri } };
}

/**
 * One connector per way out, after one per Step in the middle of the Flow that a Channel leaves from. A Camel route
 * Flow's Channels are read from its Routes, so its one way out shows where they leave; a Channel drawn from it is
 * refused with the Endpoint to add to the route.
 */
function connectorsOf({ flow, handler, waysOut }: FlowNode, channels: Channel[]): ConnectorView[] {
  const flowId = flow.id!;
  const route = isRouteFlow(flow);
  const calls = new Set(channels.filter(c => c.from === flowId && c.wayOutId === undefined).map(c => c.fromStepId));
  const connectors = [
    ...[...calls].map(stepId => ({
      id: callConnectorId(stepId),
      flowId,
      drawable: false,
      title: 'A Step of this Flow calls another Flow here',
    })),
    ...waysOut.map(({ id, name }) => ({
      id: wayOutConnectorId(id),
      flowId,
      wayOutId: id,
      drawable: true,
      answersRequest: answersRequestAt(flow, handler, id),
      name,
      title: route
        ? 'The Channels of this Camel route leave here. Change where it sends to in its editor.'
        : `${name ? `Way out ${name}: drag` : 'Drag'} to another Flow to draw a Channel`,
    })),
  ];
  return connectors.map((connector, i) => ({ ...connector, top: ((i + 1) * 100) / (connectors.length + 1) }));
}

// Step ids are unique over every Flow, also the temporary ones of a drawn Channel, so they name the connectors.
const wayOutConnectorId = (wayOutId: number): string => `way-${wayOutId}`;
const callConnectorId = (stepId: number): string => `call-${stepId}`;

export function channelView(channel: Channel, graph: IntegrationGraph, route: ChannelRoute): ChannelView {
  const flowOf = (id: number): IFlow => graph.nodes.find(node => node.flow.id === id)!.flow;
  const flowNamed = (id: number): string => nameOf(flowOf(id));
  const fromRoute = isRouteFlow(flowOf(channel.from));
  return {
    key: channelKey(channel, fromRoute),
    from: channel.wayOutId === undefined ? callConnectorId(channel.fromStepId) : wayOutConnectorId(channel.wayOutId),
    to: `in-${channel.to}`,
    label: channel.kind === 'Topic' ? `Topic: ${channel.topic}` : channel.kind,
    reply: channel.reply,
    problem: channel.problem,
    endpoint: channel.endpoint,
    inLoop: graph.loops.some(loop => loop.channels.includes(channel)),
    ...route,
    channel,
    fromName: flowNamed(channel.from),
    toName: flowNamed(channel.to),
    fromRoute,
    toRoute: isRouteFlow(flowOf(channel.to)),
  };
}

/**
 * Names a Channel on the canvas, where Foblex takes no name twice. A Visual Step sends to a Flow once, so its key stays
 * the same when the kind changes; a Route Step can send to one Flow in several ways, so there the way is part of it.
 */
function channelKey({ fromStepId, to, kind, sends, reply }: Channel, fromRoute: boolean): string {
  const key = `${fromStepId}-${to}`;
  return fromRoute ? `${key}-${sends ?? kind}${reply ? '-reply' : ''}` : key;
}

// A Flow's lines to Systems end on a connector of their own, never a way out: nothing about them is in the Flow's Steps.
// A line with its reverse ends on the connector over the top or bottom half of the node instead, as the route assumes.
const systemConnectorId = (systemId: number): string => `system-lines-${systemId}`;
export const flowLinesConnectorId = (flowId: number): string => `flow-lines-${flowId}`;
const SYSTEM_OUT = 'system-out-';
const SYSTEM_IN = 'system-in-';
const FLOW_IN = 'in-';

/**
 * The line a drag between a System and a Flow draws: from a System's dot to the Flow it was dropped on, or from a Flow's
 * way out to a System. Undefined for a drag that has no System at either end, which draws a Channel, and for one
 * dropped on another System or on nothing, which draws nothing.
 */
export function droppedSystemLine(sourceId: string, targetId: string | undefined, nodes: NodeView[]): SystemLine | undefined {
  const idAfter = (id: string | undefined, prefix: string): number | undefined =>
    id?.startsWith(prefix) ? Number(id.slice(prefix.length)) : undefined;
  const fromSystem = idAfter(sourceId, SYSTEM_OUT);
  const toFlow = idAfter(targetId, FLOW_IN);
  if (fromSystem !== undefined) {
    return toFlow === undefined ? undefined : { systemId: fromSystem, flowId: toFlow, direction: 'TO_FLOW' };
  }
  const toSystem = idAfter(targetId, SYSTEM_IN);
  const fromFlow = nodes.flatMap(node => node.connectors).find(connector => connector.id === sourceId && connector.wayOutId !== undefined);
  return toSystem === undefined || !fromFlow ? undefined : { systemId: toSystem, flowId: fromFlow.flowId, direction: 'FROM_FLOW' };
}

/** Whether a drag started on a System's dot or was dropped on a System, so it is about a line, never a Channel. */
export function touchesSystem(sourceId: string, targetId: string | undefined): boolean {
  return sourceId.startsWith(SYSTEM_OUT) || !!targetId?.startsWith(SYSTEM_IN);
}

/**
 * How a Flow's role attaches a System to it: a Source Flow takes messages in from its System, an Action Flow asks its
 * System and carries on with the answer, a Sink Flow delivers to its System. The System goes where the line reads
 * best: before the Flow, under it, or after it.
 */
export const SYSTEM_BY_ROLE: Record<FlowRole, { direction: LineDirection; side: SystemSide; label: string }> = {
  source: { direction: 'TO_FLOW', side: 'left', label: 'Add a source System' },
  action: { direction: 'ENRICH', side: 'below', label: 'Add an enrich System' },
  sink: { direction: 'FROM_FLOW', side: 'right', label: 'Add a destination System' },
};

export function systemViews(graph: IntegrationGraph, positions: Map<number, NodePosition>): SystemView[] {
  return graph.systems.map(({ id, name, description, url }) => ({
    id,
    name,
    description,
    url: url && isWebsite(url) ? url : undefined,
    position: positions.get(id)!,
    connectorId: systemConnectorId(id),
    outConnectorId: `${SYSTEM_OUT}${id}`,
    inConnectorId: `${SYSTEM_IN}${id}`,
  }));
}

export function systemLineViews(graph: IntegrationGraph, routes: SystemLineRoute[]): SystemLineView[] {
  return graph.systemLines.map((line, i) => systemLineView(line, graph, routes[i]));
}

function systemLineView(line: SystemLine, graph: IntegrationGraph, route: SystemLineRoute): SystemLineView {
  const { systemId, flowId, direction } = line;
  const half = systemLineHalf(line, graph.systemLines);
  const suffix = half ? `-${half}` : '';
  const system = { id: systemConnectorId(systemId) + suffix, name: graph.systems.find(s => s.id === systemId)!.name };
  const flow = { id: flowLinesConnectorId(flowId) + suffix, name: nameOf(graph.nodes.find(node => node.flow.id === flowId)!.flow) };
  const [from, to] = direction === 'TO_FLOW' ? [system, flow] : [flow, system];
  const enrich = direction === 'ENRICH';
  return {
    key: `${systemId}-${flowId}-${direction}`,
    from: from.id,
    to: to.id,
    label: enrich ? `${system.name} enriches ${flow.name}` : `${from.name} sends to ${to.name}`,
    enrich,
    sourceSide: route.sourceSide,
    targetSide: route.targetSide,
    waypoints: route.points.slice(1, -1),
    line,
    flowName: flow.name,
  };
}

/**
 * A line per loop of Sync Channels, naming its Flows, and one per Channel that will not deliver. Outside the Default
 * Integration also a line naming the Flows that are not joined to the others, one naming the Camel route Flows, and one
 * naming the Action and Sink Flows that no Flow sends to.
 */
export function warningsOf(graph: IntegrationGraph, standalone = false): Warning[] {
  const nameOf = (id: number): string => {
    const flow = graph.nodes.find(node => node.flow.id === id)!.flow;
    return flow.name || `Flow ${id}`;
  };
  const loops = graph.loops.map(loop => {
    const names = loop.flowIds.map(nameOf);
    const loopOf =
      names.length === 1
        ? `Loop of Sync Channels: ${names[0]} calls itself.`
        : `Loop of Sync Channels between ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`;
    return { kind: 'loop' as const, text: `${loopOf} A message that enters it never leaves.` };
  });
  const problems = graph.channels.flatMap(({ problem, endpoint }) =>
    problem ? [{ kind: 'problem' as const, text: problem, ...(endpoint ? { endpoint } : {}) }] : [],
  );
  const warnings: Warning[] = [...loops, ...problems];
  if (standalone) {
    return warnings;
  }
  const namesOf = (nodes: FlowNode[]): string => nodes.map(node => nameOf(node.flow.id!)).join(', ');
  const itOrThem = (nodes: FlowNode[]): string => (nodes.length === 1 ? 'it' : 'them');
  const loose = looseFlows(graph);
  if (loose.length) {
    const text = `Not connected: ${namesOf(loose)}. Draw a Channel to the other Flows, or move ${itOrThem(loose)} to the Default Integration.`;
    warnings.push({ kind: 'not-connected', text });
  }
  const misplaced = misplacedRouteFlows(graph);
  if (misplaced.length) {
    const text = `Camel route Flows are standalone: ${namesOf(misplaced)}. Move ${itOrThem(misplaced)} to the Default Integration.`;
    warnings.push({ kind: 'route-flow', text });
  }
  const unfed = unfedFlows(graph);
  if (unfed.length) {
    const it = itOrThem(unfed);
    warnings.push({
      kind: 'no-sender',
      text: `Nothing sends to: ${namesOf(unfed)}. Add a Source Flow before ${it}, or draw a Channel to ${it}.`,
    });
  }
  return warnings;
}

/**
 * Why the canvas won't save: an Integration is one whole, so Flows not joined to the others and Camel route Flows, which
 * are Standalone Flows, refuse the save (ADR 0007); so do Action and Sink Flows that no Flow sends to, as no message
 * would reach them. Unset in the Default Integration and once the picture is whole.
 */
export function saveRefusal(graph: IntegrationGraph, standalone = false): string | undefined {
  if (standalone) {
    return undefined;
  }
  const listOf = (nodes: FlowNode[]): string => {
    const names = nodes.map(node => nameOf(node.flow));
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  };
  const sentences: string[] = [];
  const loose = looseFlows(graph);
  if (loose.length) {
    const [is, it] = loose.length === 1 ? ['is', 'it'] : ['are', 'them'];
    sentences.push(
      `${listOf(loose)} ${is} not connected to the other Flows of this Integration. Draw a Channel to ${it}, or move ${it} to the Default Integration.`,
    );
  }
  const misplaced = misplacedRouteFlows(graph);
  if (misplaced.length) {
    const [what, it] =
      misplaced.length === 1
        ? ['is a Camel route Flow, which is a Standalone Flow', 'it']
        : ['are Camel route Flows, which are Standalone Flows', 'them'];
    sentences.push(`${listOf(misplaced)} ${what}. Move ${it} to the Default Integration.`);
  }
  const unfed = unfedFlows(graph);
  if (unfed.length) {
    const it = unfed.length === 1 ? 'it' : 'them';
    sentences.push(
      `Nothing sends to ${listOf(unfed)}: an Action or Sink Flow needs a Flow before it. Add a Source Flow before ${it}, or draw a Channel to ${it}.`,
    );
  }
  return sentences.length ? `Not saved: ${sentences.join(' ')}` : undefined;
}

export function withPlace(flow: IFlow, place: NodePosition | undefined): IFlow {
  return place ? { ...flow, coordinateX: place.x, coordinateY: place.y } : flow;
}

export function withRole(flow: IFlow, role: FlowRole | undefined): IFlow {
  return role ? { ...flow, type: role } : flow;
}
