import { HttpErrorResponse } from '@angular/common/http';
import { Signal, WritableSignal } from '@angular/core';
import { Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { catchError, finalize, firstValueFrom, of, switchMap } from 'rxjs';

import { createEmptyMapping, generateDataSonnet } from '@assimbly/mapper-core';

import { IApiHandler } from 'app/entities/api/api.model';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { FlowAction, RuntimeStatus } from 'app/entities/flow/flow-status';
import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { MapperService } from 'app/entities/mapper/mapper.service';
import { StepService } from 'app/entities/step/step.service';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement } from 'app/shared/model/integration.model';
import { chooseBroker } from './broker-choice-dialog.component';
import { ChannelView, NodeView, mapperStepWithoutMapper } from './integration-canvas-view';
import { withoutKey } from './integration-canvas-runtime';
import { ChannelEditResult, KindChange, SwitchableKind, changeKind, deleteChannel, deleteFlow, topicsInUse } from './integration-edit';
import { NodePosition, nameOf } from './integration-graph';
import { IntegrationHistory } from './integration-history';
import { askTopicName } from './topic-name-dialog.component';

export interface CanvasActionsHost {
  readonly flowService: FlowService;
  readonly mapperService: MapperService;
  readonly stepService: StepService;
  readonly modalService: NgbModal;
  readonly router: Router;
  readonly history: IntegrationHistory;

  readonly shownId: Signal<number | undefined>;
  readonly saving: Signal<boolean>;
  readonly storing: Signal<boolean>;
  readonly unsaved: Signal<boolean>;
  readonly flows: WritableSignal<IFlow[]>;
  readonly savedFlows: WritableSignal<IFlow[]>;
  readonly handlers: Signal<Record<number, IApiHandler>>;
  readonly routes: Signal<Map<number, string>>;
  readonly brokers: Signal<IConnection[]>;
  readonly placements: WritableSignal<ISystemPlacement[]>;
  readonly positions: Signal<Map<number, NodePosition>>;
  readonly systemPositions: Signal<Map<number, NodePosition>>;
  readonly pinned: WritableSignal<Map<number, NodePosition>>;
  readonly moves: WritableSignal<Map<number, NodePosition>>;
  readonly statuses: Signal<Map<number, RuntimeStatus>>;
  readonly acting: Signal<Map<number, FlowAction>>;
  readonly restartNeeded: WritableSignal<Set<number>>;
  readonly nodes: Signal<NodeView[]>;
  readonly selected: Signal<NodeView | undefined>;
  readonly selectedChannel: Signal<ChannelView | undefined>;
  readonly selectedChannelKey: WritableSignal<string | undefined>;
  readonly renaming: WritableSignal<{ id: number; name: string } | undefined>;
  readonly renameProblem: Signal<string | undefined>;
  readonly storingName: WritableSignal<boolean>;
  readonly editingNotes: WritableSignal<{ id: number; notes: string } | undefined>;
  readonly storingNotes: WritableSignal<boolean>;
  readonly storingMapper: WritableSignal<boolean>;
  readonly refusal: WritableSignal<{ reason: string; endpoint?: string } | undefined>;

  edited(result: ChannelEditResult): void;
  recorded(edit: () => void): void;
  closePanel(): void;
  requestFailed(integrationId: number | undefined, reason: string): void;
  saveToLeave(): Promise<boolean>;
}

/**
 * Deleting a Flow as the domain rule has it, and only while this page has seen the Flow stopped: a running one would
 * live on in the runtime without its design. Save reads the status again before it deletes.
 */
export function checkFlowDelete(host: CanvasActionsHost, id: number): ChannelEditResult {
  const result = deleteFlow(host.flows(), host.handlers(), host.shownId()!, id, host.routes());
  if (result.outcome !== 'done') {
    return result;
  }
  const name = nameOf(host.flows().find(flow => flow.id === id)!);
  // An action on the Flow that runs meanwhile sets the status once it answers.
  const status = host.acting().has(id) ? undefined : host.statuses().get(id);
  if (status === undefined) {
    return { outcome: 'refused', reason: `The status of ${name} is not known yet, so it can't be deleted. Try again in a moment.` };
  }
  if (status === 'active' || status === 'paused') {
    return { outcome: 'refused', reason: `${name} is ${status === 'paused' ? 'paused' : 'running'}. Stop it first, then delete it.` };
  }
  return result;
}

/**
 * Takes the selected Flow off the canvas with the Channels into it and its lines to Systems, until Save, as one undo
 * step; the Systems stay placed. Every other card and System stays where it is shown.
 */
export function deleteSelectedFlowOnCanvas(host: CanvasActionsHost): void {
  const shown = host.selected();
  if (!shown || host.storing()) {
    return;
  }
  const result = checkFlowDelete(host, shown.id);
  if (result.outcome !== 'done') {
    host.edited(result);
    return;
  }
  const { id } = shown;
  const lined = host.placements().some(placement => placement.lines.some(line => line.flowId === id));
  // As for a deleted line, Systems are kept where they are shown, as fewer lines change where the layout puts them.
  const systemsShown = host.systemPositions();
  host.refusal.set(undefined);
  host.recorded(() => {
    host.pinned.set(host.positions());
    host.flows.set(result.flows);
    host.moves.update(moves => withoutKey(moves, id));
    if (lined) {
      host.placements.update(all =>
        all.map(placement => ({
          ...placement,
          ...systemsShown.get(placement.systemId),
          lines: placement.lines.filter(line => line.flowId !== id),
        })),
      );
    }
  });
  host.closePanel();
}

/**
 * Nothing is stored until Save and a Refresh discards it, so this asks only when other Flows that listen to the same
 * Topic stop receiving from the sender too.
 */
export async function deleteSelectedChannelOnCanvas(host: CanvasActionsHost): Promise<void> {
  const shown = host.selectedChannel();
  if (!shown || host.saving()) {
    return;
  }
  host.refusal.set(undefined);
  let result = deleteChannel(host.flows(), host.handlers(), shown.channel, host.routes());
  if (result.outcome === 'question') {
    const choice = await confirmChoice(host.modalService, 'Delete this Channel?', result.question, [
      { value: 'cancel', label: 'Cancel', style: 'secondary' },
      { value: 'delete', label: 'Delete the Channel', style: 'danger' },
    ]);
    if (choice !== 'delete') {
      return;
    }
    result = deleteChannel(host.flows(), host.handlers(), { ...shown.channel, confirmed: true }, host.routes());
  }
  host.edited(result);
  if (result.outcome === 'done') {
    host.selectedChannelKey.set(undefined);
  }
}

/**
 * Changes the Channel kind a Flow receives; while another Flow sends to it, only after a yes. Switching to Topic first
 * asks for the Topic's name, and to Queue or Topic with several Connections to a Broker also which one.
 */
export async function chooseKindOnCanvas(host: CanvasActionsHost, node: NodeView, kind: SwitchableKind): Promise<void> {
  if (node.receives?.kind === kind || host.saving()) {
    return;
  }
  if (kind !== 'Topic') {
    await changeKindTo(host, { flow: node.id, kind });
    return;
  }
  const topic = await askTopicName(host.modalService, 'Listen to a Topic', '', topicsInUse(host.flows(), host.routes()));
  if (topic !== undefined) {
    await changeKindTo(host, { flow: node.id, kind, topic });
  }
}

/** Gives the Topic a Flow listens to another name; its sender moves along while no other Flow listens to it. */
export async function renameTopicOnCanvas(host: CanvasActionsHost, node: NodeView): Promise<void> {
  if (host.saving()) {
    return;
  }
  const topic = await askTopicName(
    host.modalService,
    'Rename the Topic',
    node.receives?.topic ?? '',
    topicsInUse(host.flows(), host.routes()),
  );
  if (topic !== undefined) {
    await changeKindTo(host, { flow: node.id, kind: 'Topic', topic }, true);
  }
}

async function changeKindTo(host: CanvasActionsHost, change: KindChange, rename = false): Promise<void> {
  host.refusal.set(undefined);
  const result = changeKind(host.flows(), host.handlers(), change, host.brokers(), host.routes());
  if (result.outcome !== 'question') {
    host.edited(result);
    return;
  }
  const answer = await askKind(host, result, change.kind, rename);
  if (answer) {
    host.edited(changeKind(host.flows(), host.handlers(), { ...change, ...answer, confirmed: true }, host.brokers(), host.routes()));
  }
}

async function askKind(
  host: CanvasActionsHost,
  { question, brokers }: Extract<ChannelEditResult, { outcome: 'question' }>,
  kind: SwitchableKind,
  rename: boolean,
): Promise<Partial<KindChange> | undefined> {
  if (brokers) {
    const connectionId = await chooseBroker(host.modalService, question, brokers.connections, brokers.preselected, kind);
    return connectionId === undefined ? undefined : { connectionId };
  }
  const choice = await confirmChoice(host.modalService, rename ? 'Rename the Topic?' : 'Change the Channel kind?', question, [
    { value: 'cancel', label: 'Cancel', style: 'secondary' },
    { value: 'change', label: rename ? 'Rename' : `Change to ${kind}`, style: 'primary' },
  ]);
  return choice === 'change' ? {} : undefined;
}

/**
 * Stores the new name at once, not with Save: like a System's name it is the same on every canvas. The Flow is read
 * fresh and only its name changes, so the Channel changes and moves on this canvas stay unsaved and unsent.
 */
export function renameFlowOnCanvas(host: CanvasActionsHost): void {
  const renaming = host.renaming();
  if (!renaming || host.renameProblem() || host.storing()) {
    return;
  }
  const { id } = renaming;
  const name = renaming.name.trim();
  if (name === host.savedFlows().find(flow => flow.id === id)?.name) {
    host.renaming.set(undefined);
    return;
  }
  const integrationId = host.shownId();
  host.storingName.set(true);
  host.refusal.set(undefined);
  host.flowService
    .find(id)
    .pipe(
      switchMap(response => host.flowService.update({ ...response.body, name })),
      finalize(() => host.storingName.set(false)),
    )
    .subscribe({
      next: response => applyRenamedFlow(host, id, response.body?.name ?? name),
      error(error: HttpErrorResponse) {
        const detail: unknown = error.error?.detail;
        host.requestFailed(integrationId, typeof detail === 'string' && detail ? detail : `The Flow could not be renamed to ${name}.`);
      },
    });
}

function applyRenamedFlow(host: CanvasActionsHost, id: number, name: string): void {
  const saved = host.savedFlows();
  const before = saved.find(flow => flow.id === id);
  const after = { ...before, name };
  const withName = (flow: IFlow): IFlow => (flow === before ? after : flow.id === id ? { ...flow, name } : flow);
  const renamedSaved = saved.map(withName);
  const rename = (flows: IFlow[]): IFlow[] => (flows === saved ? renamedSaved : flows.map(withName));
  host.pinned.set(host.positions());
  host.savedFlows.set(renamedSaved);
  host.flows.set(rename(host.flows()));
  // The name is stored already, so no undo brings back the old one.
  host.history.map(state => ({ ...state, flows: rename(state.flows) }));
  host.renaming.set(undefined);
  if (['active', 'paused'].includes(host.statuses().get(id) ?? '')) {
    host.restartNeeded.update(ids => new Set([...ids, id]));
  }
}

/**
 * Stores the notes at once, not with Save, as a rename does: the Flow is read fresh and only its notes change, so the
 * changes on this canvas stay unsaved and unsent. A running Flow needs no restart, as the runtime doesn't use them.
 */
export function storeNotesOnCanvas(host: CanvasActionsHost): void {
  const editing = host.editingNotes();
  if (!editing || host.storing()) {
    return;
  }
  const { id, notes } = editing;
  if (notes === (host.savedFlows().find(flow => flow.id === id)?.notes ?? '')) {
    host.editingNotes.set(undefined);
    return;
  }
  const name = host.nodes().find(node => node.id === id)?.name ?? `Flow ${id}`;
  const integrationId = host.shownId();
  host.storingNotes.set(true);
  host.refusal.set(undefined);
  host.flowService
    .find(id)
    .pipe(
      switchMap(response => host.flowService.update({ ...response.body, notes })),
      finalize(() => host.storingNotes.set(false)),
    )
    .subscribe({
      next: response => applyStoredNotes(host, id, response.body?.notes ?? notes),
      error: (error: HttpErrorResponse) => host.requestFailed(integrationId, reasonOf(error, `The notes of ${name} could not be saved.`)),
    });
}

function applyStoredNotes(host: CanvasActionsHost, id: number, notes: string): void {
  const saved = host.savedFlows();
  const before = saved.find(flow => flow.id === id);
  const after = { ...before, notes };
  const withNotes = (flow: IFlow): IFlow => (flow === before ? after : flow.id === id ? { ...flow, notes } : flow);
  const notedSaved = saved.map(withNotes);
  const note = (flows: IFlow[]): IFlow[] => (flows === saved ? notedSaved : flows.map(withNotes));
  host.savedFlows.set(notedSaved);
  host.flows.set(note(host.flows()));
  host.history.map(state => ({ ...state, flows: note(state.flows) }));
  host.editingNotes.set(undefined);
}

/**
 * Creates a Mapper for a Mapper Flow whose Mapper Step has none, attaches it as the Step's editor does and opens it.
 * The Step is read fresh and stored at once, as a rename is. The canvas is saved first, as before opening any
 * editor, and not after: its Save sends its own copy of a changed Flow's Steps, which lacks the Mapper.
 */
export async function createMapperOnCanvas(host: CanvasActionsHost, node: NodeView): Promise<void> {
  if (node.foreign || host.storing()) {
    return;
  }
  // A failed save says why itself, as the Save button's does.
  if (host.unsaved() && !(await host.saveToLeave())) {
    return;
  }
  const integrationId = host.shownId();
  host.storingMapper.set(true);
  host.refusal.set(undefined);
  try {
    const created = await createNewMapper(host, `${node.name} Mapper`, integrationId);
    if (created && (await attachMapper(host, node, created, integrationId)) && host.shownId() === integrationId) {
      void host.router.navigate(['/mappers', created.id], { queryParams: { flow: node.id } });
    }
  } finally {
    host.storingMapper.set(false);
  }
}

async function createNewMapper(
  host: CanvasActionsHost,
  base: string,
  integrationId: number | undefined,
): Promise<IDataMapping | undefined> {
  const mappers = await firstValueFrom(host.mapperService.query().pipe(catchError(() => of<IDataMapping[]>([]))));
  const taken = new Set(mappers.map(mapper => mapper.name.trim().toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base} ${n}`;
  }
  const mapping = createEmptyMapping();
  try {
    return await firstValueFrom(
      host.mapperService.create({
        name,
        description: null,
        sourceMimeType: mapping.source.mimeType,
        targetMimeType: mapping.target.mimeType,
        mode: mapping.mode,
        mappingIr: JSON.stringify(mapping),
        compiledScript: generateDataSonnet(mapping),
        integrationId: integrationId ?? null,
      }),
    );
  } catch (error) {
    host.requestFailed(integrationId, reasonOf(error, `The Mapper ${name} could not be created.`));
    return undefined;
  }
}

async function attachMapper(
  host: CanvasActionsHost,
  node: NodeView,
  mapper: IDataMapping,
  integrationId: number | undefined,
): Promise<boolean> {
  const uri = mapper.name;
  const options = `mapperId=${mapper.id}`;
  try {
    const fresh = (await firstValueFrom(host.flowService.find(node.id))).body ?? {};
    const target = mapperStepWithoutMapper(fresh.steps);
    if (!target) {
      throw new Error(`${node.name} has no Mapper Step without a Mapper.`);
    }
    // Through the Steps, not the Flow: a saved Flow keeps its stored Steps and ignores the ones it is sent
    await firstValueFrom(host.stepService.updateMultiple([{ ...target, uri, options }]));
    applyAttachedMapper(host, node.id, target.id, uri, options);
    return true;
  } catch (error) {
    const reason = reasonOf(error, `The Mapper ${mapper.name} could not be attached to ${node.name}.`);
    const deleted = await firstValueFrom(host.mapperService.delete(mapper.id!)).then(
      () => true,
      () => false,
    );
    host.requestFailed(
      integrationId,
      deleted ? reason : `The Mapper ${mapper.name} was created but not attached to ${node.name}. ${reason}`,
    );
    return false;
  }
}

function applyAttachedMapper(host: CanvasActionsHost, id: number, stepId: number | undefined, uri: string, options: string): void {
  const saved = host.savedFlows();
  const before = saved.find(flow => flow.id === id);
  const attach = (flow: IFlow): IFlow => ({
    ...flow,
    steps: flow.steps?.map(step => (step.id === stepId ? { ...step, uri, options } : step)),
  });
  const after = before && attach(before);
  const withMapper = (flow: IFlow): IFlow => (flow === before ? after! : flow.id === id ? attach(flow) : flow);
  const attachedSaved = saved.map(withMapper);
  const attachIn = (flows: IFlow[]): IFlow[] => (flows === saved ? attachedSaved : flows.map(withMapper));
  host.savedFlows.set(attachedSaved);
  host.flows.set(attachIn(host.flows()));
  host.history.map(state => ({ ...state, flows: attachIn(state.flows) }));
}

/** The server's reason for a refusal, or the reason a step before the request gave, else the fallback. */
export function reasonOf(error: unknown, fallback: string): string {
  const detail: unknown = error instanceof HttpErrorResponse ? error.error?.detail : error instanceof Error ? error.message : undefined;
  return typeof detail === 'string' && detail ? detail : fallback;
}
