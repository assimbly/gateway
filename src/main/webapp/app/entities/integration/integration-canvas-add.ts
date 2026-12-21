import { HttpErrorResponse } from '@angular/common/http';
import { Signal, WritableSignal } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, catchError, firstValueFrom, of } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler, basePathOf } from 'app/entities/api/api.model';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { sourceStepOf } from 'app/entities/flow/flow-status';
import { ReceivingChannel, roleFlow } from 'app/entities/flow/templates/role-flow';
import { IConnection } from 'app/shared/model/connection.model';
import { FLOW_ROLES, IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { AddFlowChoice, AddFlowSetup, addAFlow } from './add-flow-dialog.component';
import { chooseBroker } from './broker-choice-dialog.component';
import { ChannelView, NodeView } from './integration-canvas-view';
import {
  ChannelDraw,
  ChannelEditResult,
  KindChange,
  changeKind,
  drawChannel,
  movableSenders,
  moveChannelsInto,
  topicsInUse,
} from './integration-edit';
import { IntegrationGraph, NodePosition, nameOf, newFlowPosition, shiftedDownstream } from './integration-graph';
import { CanvasState, IntegrationHistory } from './integration-history';
import { IntegrationService } from './integration.service';

/** Where a + on a Flow's card adds a Flow: after one of its ways out, to receive from it, or before it, to send to it. */
export type AddedFrom = { side: 'after'; node: NodeView; wayOutId: number } | { side: 'before'; node: NodeView };

/**
 * An Action added from a + where Flows already exchange messages: it goes in front of `receiver`, and the senders hand
 * over to it instead; after a way out, only the hand-over by `stepIds` does.
 */
interface AddedInsert {
  receiver: NodeView;
  stepIds?: number[];
  /** What the new Flow receives: the kind of the receiver. Unset when no Channel can move, so the Flow is added as before. */
  receiving?: ReceivingChannel;
  /** Why Channels into the receiver stay where they are. */
  kept?: string;
}

/** The kind change a Flow added before a receiver needs; `first` when the receiver has a kind to change before the Channel is drawn. */
interface AddedKindChange {
  change: KindChange;
  first: boolean;
}

export interface CanvasAddHost {
  readonly integrationService: IntegrationService;
  readonly apiService: ApiService;
  readonly modalService: NgbModal;
  readonly history: IntegrationHistory;

  readonly shownId: Signal<number | undefined>;
  readonly integration: Signal<IIntegration | undefined>;
  readonly saving: Signal<boolean>;
  readonly adding: WritableSignal<boolean>;
  readonly unsaved: Signal<boolean>;
  readonly flows: WritableSignal<IFlow[]>;
  readonly savedFlows: WritableSignal<IFlow[]>;
  readonly handlers: WritableSignal<Record<number, IApiHandler>>;
  readonly brokers: Signal<IConnection[]>;
  readonly routes: Signal<Map<number, string>>;
  readonly positions: Signal<Map<number, NodePosition>>;
  readonly pinned: WritableSignal<Map<number, NodePosition>>;
  readonly moves: WritableSignal<Map<number, NodePosition>>;
  readonly graph: Signal<IntegrationGraph | undefined>;
  readonly nodes: Signal<NodeView[]>;
  readonly channels: Signal<ChannelView[]>;
  readonly refusal: WritableSignal<{ reason: string; endpoint?: string } | undefined>;

  canvasState(): CanvasState;
  edited(result: ChannelEditResult): void;
  select(id: number): void;
  fitUnlessMoved(): void;
  saveRequest(): Observable<void>;
  readStatuses(): void;
  requestFailed(integrationId: number | undefined, reason: string): void;
  visibleCentre(): NodePosition | undefined;
}

/**
 * Asks for a new Flow and creates it at once: Visual and Mapper Flows and APIs are made here. A Flow added from a + is
 * joined to that Flow by a Channel drawn as a dragged one is; an API is not, as its Handler Flow answers each request
 * with its Response. Its card is selected. On a canvas without unsaved changes the join is saved as well, as Save
 * would, so adding a Flow needs no Save of its own; changes made before were not the user's to save by adding a Flow,
 * so then the join waits for Save with them.
 */
export async function addFlowOnCanvas(host: CanvasAddHost, from?: AddedFrom): Promise<void> {
  const id = host.shownId();
  if (id === undefined || host.saving() || host.adding()) {
    return;
  }
  const savesJoin = !!from && !host.unsaved();
  const choice = await addAFlow(host.modalService, addFlowSetup(host, id, from));
  if (!choice) {
    return;
  }
  const change = from?.side === 'before' ? kindChangeFor(from.node, choice.channel) : undefined;
  // Tried before the Flow is created, so a kind the receiver can't take creates nothing.
  const tried = change?.first ? changeKind(host.flows(), host.handlers(), change.change, host.brokers(), host.routes()) : undefined;
  if (tried?.outcome === 'refused') {
    host.edited(tried);
    return;
  }
  const insert = from && insertFor(host, from, choice);
  const created = await createFlow(host, id, choice, from, insert);
  // Once another Integration was opened, no Channel may be drawn on its canvas; the Flow is created all the same.
  if (!created || host.shownId() !== id) {
    return;
  }
  if (choice.editorType === 'api') {
    // Its Handler Flow can't be deleted on the canvas, so no undo may take it away either.
    addCreated(host, created, false);
  } else {
    // The new Flow, a kind switched and a Channel drawn for it are one step. An undone add is a deleted Flow, until Save;
    // a join saved with the add, as on a clean canvas, can't be undone: the Flow is deleted from its panel then.
    host.history.begin(host.canvasState());
    try {
      addCreated(host, created, true);
      if (from) {
        await joinAdded(host, created, from, change, insert);
      }
    } finally {
      host.history.end(host.canvasState());
    }
  }
  // Selected before the save, so its panel opens at once; the read after the save keeps the selection.
  host.select(created.id!);
  host.fitUnlessMoved();
  if (savesJoin && host.unsaved()) {
    // A failed save says why, as Save does. A note on Channels that stayed is about the add, so it outlives the read.
    const note = host.refusal();
    await firstValueFrom(host.saveRequest()).then(
      () => host.refusal.set(note),
      () => undefined,
    );
  }
}

/** Draws a Channel, after a yes where it needs one, or shows why it can't be drawn; whether it was drawn. */
export async function drawChannelOnCanvas(host: CanvasAddHost, draw: ChannelDraw): Promise<boolean> {
  host.refusal.set(undefined);
  const drawn = (given: ChannelDraw): ChannelEditResult => drawChannel(host.flows(), host.handlers(), given, host.routes(), host.brokers());
  let result = outsideThisIntegration(host, draw) ?? drawn(draw);
  if (result.outcome === 'question') {
    const answer = await askDraw(host, result);
    if (!answer) {
      return false;
    }
    result = drawn({ ...draw, ...answer, confirmed: true });
  }
  host.edited(result);
  return result.outcome === 'done';
}

function addFlowSetup(host: CanvasAddHost, id: number, from?: AddedFrom): AddFlowSetup {
  // A new Flow's name starts with the Integration's, except in the Default Integration, whose Flows are not part of a process.
  const integration = host.integration();
  const integrationName = integration?.standalone ? undefined : integration?.name?.trim();
  const base = {
    takenNames: host.flows().map(flow => flow.name ?? ''),
    brokers: host.brokers(),
    topics: topicsInUse(host.flows(), host.routes()),
    integrationId: id,
    integrationName: integrationName ? integrationName : undefined,
  };
  if (!from) {
    return { ...base, roles: [...FLOW_ROLES] };
  }
  if (from.side === 'after') {
    const after: AddFlowSetup = { ...base, roles: ['action', 'sink'], askKind: true };
    const reason = `${from.node.name} waits for the answer of the new Flow before its Response, which a Channel gives over Sync or Async only.`;
    const asked: AddFlowSetup = waitsAt(from) ? { ...after, kinds: ['Sync', 'Async'], kindsReason: reason } : after;
    const sole = handedOverTo(host, from);
    if (!sole?.receiving) {
      return asked;
    }
    // The way out's hand-over moves to the new Flow as it is, so the new Flow receives what the Flow there receives.
    const { kind } = sole.receiving;
    const fixed = `${from.node.name} already sends ${kind} messages to ${sole.receiver.name} from here: an Action goes in between them, and a Sink receives them as well, in the same kind.`;
    return { ...asked, fixedKind: { kind, reason: fixed } };
  }
  const { node } = from;
  const receives = node.receives;
  const before: AddFlowSetup = { ...base, roles: ['source', 'action'], askKind: true };
  // Every Channel into a Flow has the kind it receives, so with senders the new one has it too.
  if (receives && host.channels().some(shown => shown.channel.to === node.id)) {
    const reason = `Every Channel into ${node.name} is ${receives.kind}: the receiving Flow sets the kind.`;
    return { ...before, fixedKind: { kind: receives.kind, reason } };
  }
  const source = sourceStepOf(host.flows().find(flow => flow.id === node.id)?.steps);
  return { ...before, kind: receives?.kind ?? 'Sync', topic: receives?.topic, connectionId: source?.connectionId ?? undefined };
}

/**
 * The kind change the receiver of a Flow added before it needs for the kind chosen; none when it stays. A receiver
 * whose Source takes nothing from Flows gets a Sync one from the Channel, so it changes kind after that.
 */
function kindChangeFor(node: NodeView, channel: ReceivingChannel | undefined): AddedKindChange | undefined {
  if (!channel) {
    return undefined;
  }
  const current = node.receives;
  const stays = current
    ? current.kind === channel.kind && (channel.kind !== 'Topic' || current.topic === channel.topic)
    : channel.kind === 'Sync';
  if (stays) {
    return undefined;
  }
  const broker = channel.kind === 'Queue' || channel.kind === 'Topic' ? { connectionId: channel.connectionId } : {};
  const topic = channel.kind === 'Topic' ? { topic: channel.topic } : {};
  return { change: { flow: node.id, kind: channel.kind, ...broker, ...topic }, first: !!current };
}

function waitsAt(from: Extract<AddedFrom, { side: 'after' }>): boolean {
  return from.node.connectors.some(connector => connector.wayOutId === from.wayOutId && connector.answersRequest === 'waits');
}

/**
 * The Flow a way out hands over to, when it hands over to one only, with the Step that does, and what a Flow put in
 * between receives: none when that kind can't be had there.
 */
function handedOverTo(
  host: CanvasAddHost,
  from: Extract<AddedFrom, { side: 'after' }>,
): { receiver: NodeView; stepIds: number[]; receiving?: ReceivingChannel } | undefined {
  const leaving = (host.graph()?.channels ?? []).filter(channel => channel.from === from.node.id && channel.wayOutId === from.wayOutId);
  const receiver = leaving.length === 1 ? host.nodes().find(node => node.id === leaving[0].to) : undefined;
  if (!receiver) {
    return undefined;
  }
  const receiving = receivingLike(host, receiver);
  const fits = !waitsAt(from) || receiving?.kind === 'Sync' || receiving?.kind === 'Async';
  return { receiver, stepIds: [leaving[0].fromStepId], receiving: fits ? receiving : undefined };
}

/** What a Flow put in front of this one receives: its kind, on its Broker for Queue. None for a Topic, whose senders can't move. */
function receivingLike(host: CanvasAddHost, node: NodeView): ReceivingChannel | undefined {
  const kind = node.receives?.kind;
  if (kind === 'Sync' || kind === 'Async') {
    return { kind };
  }
  const connectionId = sourceStepOf(host.flows().find(flow => flow.id === node.id)?.steps)?.connectionId;
  return kind === 'Queue' && connectionId != null ? { kind, connectionId } : undefined;
}

/**
 * How an Action added from a + goes in between, read before it is created: before a Flow, every sender hands over to
 * it instead; after a way out that hands over to one Flow, that hand-over does. Undefined when nothing sends there.
 */
function insertFor(host: CanvasAddHost, from: AddedFrom, { role, editorType }: AddFlowChoice): AddedInsert | undefined {
  if (role !== 'action' || editorType === 'api') {
    return undefined;
  }
  const target: AddedInsert | undefined =
    from.side === 'before' ? { receiver: from.node, receiving: receivingLike(host, from.node) } : handedOverTo(host, from);
  if (!target) {
    return undefined;
  }
  const move = { from: target.receiver.id, stepIds: target.stepIds };
  const { senders, kept } = movableSenders(host.flows(), host.handlers(), move, host.routes());
  if (!senders.length && !kept) {
    return undefined;
  }
  return { ...target, receiving: senders.length ? target.receiving : undefined, kept };
}

/**
 * Creates the Flow with the Steps of its role where it goes, or an API as the Handler Flow of its POST / Operation; a
 * refusal is shown as a Channel's is.
 */
async function createFlow(
  host: CanvasAddHost,
  id: number,
  { name, role, editorType, channel }: AddFlowChoice,
  from?: AddedFrom,
  insert?: AddedInsert,
): Promise<IFlow | undefined> {
  const shown = host.positions();
  const beside = from && { of: shown.get(from.node.id)!, side: from.side };
  const sources = host
    .nodes()
    .filter(node => node.role === 'source' && !node.foreign)
    .map(node => node.position);
  // Put in between, it stands where the receiver stood, which makes room; a Flow of another Integration keeps its place.
  const between = insert?.receiving && !insert.receiver.foreign ? shown.get(insert.receiver.id) : undefined;
  const position = between ?? newFlowPosition([...shown.values()], beside, host.visibleCentre(), { role, sources });
  // A Flow added after another receives from it, in the kind fixed when that way out sends already; one added before
  // has no sender yet, so it receives Sync, unless it is put in between.
  const after = from?.side === 'after' ? (channel ?? handedOverTo(host, from)?.receiving) : undefined;
  const receiving = insert?.receiving ?? after;
  host.refusal.set(undefined);
  host.adding.set(true);
  try {
    if (editorType === 'api') {
      return await createApi(host, id, name, position);
    }
    return await firstValueFrom(host.integrationService.createFlow(id, roleFlow({ name, role, editorType, receiving, position })));
  } catch (error) {
    const detail: unknown = error instanceof HttpErrorResponse ? error.error?.detail : undefined;
    const fallback = `The ${editorType === 'api' ? 'API' : 'Flow'} ${name} could not be created.`;
    host.requestFailed(id, typeof detail === 'string' && detail ? detail : fallback);
    return undefined;
  } finally {
    // Not kept while a question about its Channel is open: nothing is being stored then, and its dialog keeps Save out of reach.
    host.adding.set(false);
  }
}

/** The Handlers are read again, so the new card shows its Operation and opens the API Designer, as after a load. */
async function createApi(host: CanvasAddHost, id: number, name: string, position: NodePosition): Promise<IFlow> {
  const created = await firstValueFrom(host.integrationService.createApi(id, { name, basePath: basePathOf(name), ...position }));
  host.handlers.set(await firstValueFrom(host.apiService.handlers().pipe(catchError(() => of(host.handlers())))));
  return created;
}

/**
 * The created Flow is saved, so it joins the saved Flows as well as the shown ones, and the unsaved changes elsewhere
 * stay unsaved; nothing is read again. No other card moves under the user. An `undoable` Flow is left out of the
 * states before it, so undoing them takes it away again as a deleted Flow would be; otherwise it joins them too.
 */
function addCreated(host: CanvasAddHost, created: IFlow, undoable: boolean): void {
  if (host.flows().some(flow => flow.id === created.id)) {
    return;
  }
  const saved = host.savedFlows();
  const withCreated = [...saved, created];
  const add = (flows: IFlow[]): IFlow[] => (flows === saved ? withCreated : [...flows, created]);
  host.pinned.set(host.positions());
  host.savedFlows.set(withCreated);
  host.flows.set(add(host.flows()));
  if (!undoable) {
    host.history.map(state => ({ ...state, flows: add(state.flows) }));
  }
  host.readStatuses();
}

/** Joins a Flow added from a +, put in between where Channels can move to it; says why any Channel stays. */
async function joinAdded(
  host: CanvasAddHost,
  created: IFlow,
  from: AddedFrom,
  change: AddedKindChange | undefined,
  insert: AddedInsert | undefined,
): Promise<void> {
  if (insert?.receiving) {
    await insertAdded(host, created, from, insert);
  } else if (await drawAdded(host, created, from, change)) {
    noteKept(host, created, from, insert?.kept);
  }
}

/**
 * Puts the new Flow in between: the receiver and the Flows after it move a column right to make room, the new Flow
 * sends on to the receiver, and only then do the senders hand over to it instead. So a Channel to the receiver that
 * is not drawn after all moves no sender to a Flow that passes nothing on.
 */
async function insertAdded(host: CanvasAddHost, created: IFlow, from: AddedFrom, { receiver, stepIds }: AddedInsert): Promise<void> {
  const graph = host.graph();
  if (!graph) {
    return;
  }
  const shifted = receiver.foreign ? new Map<number, NodePosition>() : shiftedDownstream(graph, receiver.id, host.positions());
  host.moves.update(moves => new Map([...moves, ...shifted]));
  const wayOut = graph.nodes.find(node => node.flow.id === created.id)?.waysOut[0];
  if (!wayOut || !(await drawChannelOnCanvas(host, { from: created.id!, wayOutId: wayOut.id, to: receiver.id }))) {
    return;
  }
  const moved = moveChannelsInto(host.flows(), host.handlers(), { from: receiver.id, to: created.id!, stepIds }, host.routes());
  if (moved.moved.length) {
    host.edited({ outcome: 'done', flows: moved.flows });
  }
  noteKept(host, created, from, moved.kept);
}

/** Shown as a refusal is, though the Flow was added: the user expected those Channels to move to it as well. */
function noteKept(host: CanvasAddHost, created: IFlow, from: AddedFrom, kept: string | undefined): void {
  if (kept) {
    host.refusal.set({ reason: `${nameOf(created)} was added ${from.side} ${from.node.name}. ${kept}` });
  }
}

/**
 * Joins a Flow added from a + by the Channel a drag would draw: after, from the way out to the new Flow; before, from
 * the new Flow to the receiver, whose kind is switched to the one chosen with the Broker and Topic given in the dialog.
 * A receiver switched for a Channel that is not drawn after all gets its own kind back. Whether it was drawn.
 */
async function drawAdded(host: CanvasAddHost, created: IFlow, from: AddedFrom, change: AddedKindChange | undefined): Promise<boolean> {
  if (from.side === 'after') {
    return drawChannelOnCanvas(host, { from: from.node.id, wayOutId: from.wayOutId, to: created.id! });
  }
  const wayOut = host.graph()?.nodes.find(node => node.flow.id === created.id)?.waysOut[0];
  if (!wayOut) {
    return false;
  }
  const switchKind = (): void =>
    host.edited(changeKind(host.flows(), host.handlers(), { ...change!.change, confirmed: true }, host.brokers(), host.routes()));
  const before = host.flows();
  if (change?.first) {
    switchKind();
  }
  const switched = host.flows();
  const drawn = await drawChannelOnCanvas(host, { from: created.id!, wayOutId: wayOut.id, to: from.node.id });
  if (drawn && change && !change.first) {
    switchKind();
  } else if (!drawn && host.flows() === switched) {
    host.flows.set(before);
  }
  return drawn;
}

/** What the user answered to the question of a draw; undefined when they said no. With Connections, they pick one. */
async function askDraw(
  host: CanvasAddHost,
  { question, brokers }: Extract<ChannelEditResult, { outcome: 'question' }>,
): Promise<Partial<ChannelDraw> | undefined> {
  if (brokers) {
    const labels = { title: 'Draw this Channel?', confirm: 'Draw the Channel' };
    const connectionId = await chooseBroker(host.modalService, question, brokers.connections, brokers.preselected, 'Queue', labels);
    return connectionId === undefined ? undefined : { connectionId };
  }
  const choice = await confirmChoice(host.modalService, 'Draw this Channel?', question, [
    { value: 'cancel', label: 'Cancel', style: 'secondary' },
    { value: 'draw', label: 'Draw the Channel', style: 'danger' },
  ]);
  return choice === 'draw' ? {} : undefined;
}

/** This canvas only shows the Channels that touch a Flow of its Integration, so one between two others would not show. */
function outsideThisIntegration(host: CanvasAddHost, { from, to }: ChannelDraw): ChannelEditResult | undefined {
  const foreign = (id: number): boolean => !!host.graph()?.nodes.find(node => node.flow.id === id)?.foreign;
  const reason =
    'Both Flows belong to other Integrations, so this canvas would not show the Channel. Draw it on the canvas of an Integration either Flow belongs to.';
  return foreign(from) && foreign(to) ? { outcome: 'refused', reason } : undefined;
}
