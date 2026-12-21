import { HttpErrorResponse } from '@angular/common/http';
import { Signal, WritableSignal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { FCreateConnectionEvent, FMoveNodesEvent } from '@foblex/flow';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Observable, catchError, forkJoin, map, of, switchMap, tap, throwError } from 'rxjs';

import { IApiHandler } from 'app/entities/api/api.model';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { RuntimeStatus, runtimeStatusOf } from 'app/entities/flow/flow-status';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import {
  NodeView,
  SYSTEM_BY_ROLE,
  SystemLineView,
  SystemView,
  droppedSystemLine,
  touchesSystem,
  withPlace,
} from './integration-canvas-view';
import { ChannelDraw, SystemLineEditResult, deleteSystemLine, drawSystemLine, reverseSystemLine, systemToPlace } from './integration-edit';
import { IntegrationGraph, NodePosition, nameOf, systemSpotBeside } from './integration-graph';
import { IntegrationHistory } from './integration-history';
import { ChangedFlow, PlacementToSave, changedFlowsToSave, systemsToSave } from './integration-save';
import { opensAnEditor } from './integration.route';
import { IntegrationService } from './integration.service';
import { placeASystem } from './place-system-dialog.component';
import { isWebsite, openSystemDialog } from './system-dialog.component';
import { isTypingTarget } from 'app/shared/keyboard/keyboard';

export interface CanvasSystemsHost {
  readonly integrationService: IntegrationService;
  readonly flowService: FlowService;
  readonly schemas: ComponentSchemas;
  readonly modalService: NgbModal;
  readonly history: IntegrationHistory;

  readonly testMode: Signal<boolean>;
  readonly isAdmin: Signal<boolean>;
  readonly integration: WritableSignal<IIntegration | undefined>;
  readonly nameControl: FormControl<string>;
  readonly saving: Signal<boolean>;
  readonly storing: Signal<boolean>;
  readonly unsaved: Signal<boolean>;
  readonly lostOnReload: Signal<boolean>;
  readonly systemsChanged: Signal<boolean>;
  readonly deletedFlowIds: Signal<number[]>;
  readonly flows: WritableSignal<IFlow[]>;
  readonly savedFlows: WritableSignal<IFlow[]>;
  readonly handlers: Signal<Record<number, IApiHandler>>;
  readonly placements: WritableSignal<ISystemPlacement[]>;
  readonly savedPlacements: WritableSignal<ISystemPlacement[]>;
  readonly allSystems: WritableSignal<Map<number, ISystem>>;
  readonly moves: WritableSignal<Map<number, NodePosition>>;
  readonly pinned: WritableSignal<Map<number, NodePosition>>;
  readonly positions: Signal<Map<number, NodePosition>>;
  readonly systemPositions: Signal<Map<number, NodePosition>>;
  readonly graph: Signal<IntegrationGraph | undefined>;
  readonly nodes: Signal<NodeView[]>;
  readonly systems: Signal<SystemView[]>;
  readonly channels: Signal<{ key: string }[]>;
  readonly systemLines: Signal<SystemLineView[]>;
  readonly selected: Signal<NodeView | undefined>;
  readonly selectedLine: Signal<SystemLineView | undefined>;
  readonly selectedLineKey: WritableSignal<string | undefined>;
  readonly selectedSystemId: WritableSignal<number | undefined>;
  readonly statuses: Signal<Map<number, RuntimeStatus>>;
  readonly restartNeeded: WritableSignal<Set<number>>;
  readonly refusal: WritableSignal<{ reason: string; endpoint?: string } | undefined>;
  readonly saveError: WritableSignal<string | undefined>;

  recorded(edit: () => void): void;
  revealSystem(nodeId: string): void;
  drawChannelOf(draw: ChannelDraw): Promise<boolean>;
  load(): void;
  read(): Observable<void>;
  saveToLeave(): Promise<boolean>;
  closePanel(): void;
  selectChannel(key: string): void;
  selectLine(key: string): void;
  openEditor(node: NodeView): void;
  openTest(id: number): void;
  deleteSelectedFlow(): void;
  deleteSelectedChannel(): Promise<void>;
  undo(): void;
  redo(): void;
}

/** Opens the dialog for a new System, which is created at once, then placed on this canvas until Save. */
export async function openNewSystemOnCanvas(host: CanvasSystemsHost): Promise<void> {
  const system = await openSystemDialog(host.modalService);
  if (system) {
    host.allSystems.update(all => new Map(all).set(system.id!, system));
    placeSystemOnCanvas(host, system);
  }
}

/** Opens the dialog to place a System of the Gateway that is not on this canvas yet, or to create one instead. */
export async function openPlaceSystemOnCanvas(host: CanvasSystemsHost): Promise<void> {
  const choice = await placeASystem(
    host.modalService,
    host.placements().map(placement => placement.systemId),
  );
  if (choice === 'new') {
    await openNewSystemOnCanvas(host);
  } else if (choice) {
    host.allSystems.update(all => new Map(all).set(choice.id!, choice));
    placeSystemOnCanvas(host, choice);
  }
}

/**
 * Attaches a System to a Flow of this Integration by the Flow's role, until Save: a Source Flow's System sends to it, an
 * Action Flow asks its System, a Sink Flow sends to its System. The System is picked from the Gateway's, those on the
 * canvas included, or created; one not on the canvas yet is placed beside the Flow, where the line reads best.
 */
export async function attachSystemOnCanvas(host: CanvasSystemsHost, node: NodeView): Promise<void> {
  if (node.foreign || host.saving()) {
    return;
  }
  const { direction, side, label } = SYSTEM_BY_ROLE[node.role];
  const placedIds = host.placements().map(placement => placement.systemId);
  const choice = await placeASystem(host.modalService, placedIds, { title: `${label} to ${node.name}`, action: 'Add' });
  const system = choice === 'new' ? await openSystemDialog(host.modalService) : choice;
  const flowPosition = host.positions().get(node.id);
  if (!system || !flowPosition || host.saving()) {
    return;
  }
  host.allSystems.update(all => new Map(all).set(system.id!, system));
  // Placing the System and drawing its line are one step.
  host.recorded(() => {
    if (!host.placements().some(placement => placement.systemId === system.id)) {
      placeSystemOnCanvas(host, system, systemSpotBeside(flowPosition, side, host.positions(), host.systemPositions()));
    }
    applySystemLineEdit(host, drawSystemLine(host.placements(), { systemId: system.id!, flowId: node.id, direction }, node.name));
  });
  // Beside a Flow near the edge, the System lands out of sight; once drawn, it is brought into view.
  host.revealSystem(`system-${system.id}`);
}

/**
 * Places a System at `at` or, without it, where the layout puts one without lines, right of the Flows, and keeps
 * that spot for Save. One taken off since the last save comes back as it was saved, with its lines, and its place
 * unless `at` says otherwise.
 */
export function placeSystemOnCanvas(host: CanvasSystemsHost, system: ISystem, at?: NodePosition): void {
  const id = system.id!;
  const saved = host.savedPlacements().find(placement => placement.systemId === id);
  const drawn = new Set(host.graph()!.nodes.map(node => node.flow.id!));
  host.recorded(() => {
    host.placements.update(all => [...all, systemToPlace(system, saved, drawn)]);
    const spot = at ?? host.systemPositions().get(id)!;
    host.placements.update(all => all.map(placement => (placement.systemId === id ? { ...placement, ...spot } : placement)));
  });
  host.refusal.set(undefined);
}

/** A System's name, description and website are the same on every canvas, so Edit stores them at once, not with Save. */
export async function editSystemOnCanvas(host: CanvasSystemsHost, shown: SystemView): Promise<void> {
  const { id, name, description, url } = shown;
  const system = await openSystemDialog(host.modalService, { id, name, description, url });
  if (!system) {
    return;
  }
  const renamed = (all: ISystemPlacement[]): ISystemPlacement[] =>
    all.map(placement =>
      placement.systemId === system.id ? { ...placement, name: system.name, description: system.description, url: system.url } : placement,
    );
  host.savedPlacements.update(renamed);
  host.placements.update(renamed);
  host.history.map(state => ({ ...state, placements: renamed(state.placements) }));
  host.allSystems.update(all => new Map(all).set(system.id!, { ...all.get(system.id!), ...system }));
}

/** Takes a System off this canvas, with its lines, until Save; the System itself stays in the Gateway. */
export function removeSystemOnCanvas(host: CanvasSystemsHost, id: number): void {
  if (host.saving()) {
    return;
  }
  host.recorded(() => host.placements.update(all => all.filter(placement => placement.systemId !== id)));
  host.selectedSystemId.set(undefined);
  host.refusal.set(undefined);
}

/** A line to a System is only a note on the picture, so it goes without asking, until Save. */
export function deleteSelectedLineOnCanvas(host: CanvasSystemsHost): void {
  const shown = host.selectedLine();
  if (!shown || host.saving()) {
    return;
  }
  applySystemLineEdit(host, { outcome: 'done', placements: deleteSystemLine(host.placements(), shown.line) });
  host.selectedLineKey.set(undefined);
}

/** Turns the selected line around; its panel stays open on the reversed line. */
export function reverseSelectedLineOnCanvas(host: CanvasSystemsHost): void {
  const shown = host.selectedLine();
  if (!shown || host.saving()) {
    return;
  }
  const result = reverseSystemLine(host.placements(), shown.line, shown.flowName);
  applySystemLineEdit(host, result);
  if (result.outcome === 'done') {
    const { systemId, flowId } = shown.line;
    const reversed = host.systemLines().find(line => line.line.systemId === systemId && line.line.flowId === flowId);
    host.selectedLineKey.set(reversed?.key);
  }
}

/**
 * A new line changes where the layout puts a System that was never placed, but no node should move under the user,
 * so every System is kept where it is shown.
 */
export function applySystemLineEdit(host: CanvasSystemsHost, result: SystemLineEditResult): void {
  if (result.outcome === 'refused') {
    host.refusal.set({ reason: result.reason });
    return;
  }
  host.refusal.set(undefined);
  const shown = host.systemPositions();
  host.recorded(() => host.placements.set(result.placements.map(placement => ({ ...placement, ...shown.get(placement.systemId) }))));
}

/** Keeps where the user dropped Flows and Systems, in whole pixels; a drop where one already stands changes nothing. */
export function handleMoveNodesOnCanvas(host: CanvasSystemsHost, event: FMoveNodesEvent): void {
  // A drag can still end after a save began, which then drops every move as saved.
  if (host.saving()) {
    return;
  }
  const dropped = (shown: Map<number, NodePosition>, prefix: string): (readonly [number, NodePosition])[] =>
    event.nodes.flatMap(({ id, position }) => {
      if (!id.startsWith(prefix)) {
        return [];
      }
      const nodeId = Number(id.slice(prefix.length));
      const at = { x: Math.round(position.x), y: Math.round(position.y) };
      const before = shown.get(nodeId);
      return before && (before.x !== at.x || before.y !== at.y) ? [[nodeId, at] as const] : [];
    });
  const moved = dropped(host.positions(), 'flow-');
  const systems = new Map(dropped(host.systemPositions(), 'system-'));
  host.recorded(() => {
    if (moved.length) {
      host.moves.update(moves => new Map([...moves, ...moved]));
    }
    if (systems.size) {
      host.placements.update(all =>
        all.map(placement => (systems.has(placement.systemId) ? { ...placement, ...systems.get(placement.systemId) } : placement)),
      );
    }
  });
  if (moved.length || systems.size) {
    host.refusal.set(undefined);
  }
}

/**
 * Draws a Channel from the way out the user dragged from to the Flow it was dropped on, or a line when a System is at
 * either end. Foblex names the receiver by its connector, which it also picks for a drop anywhere on the Flow's card
 * or the System's node; a drop on nothing names none.
 */
export async function handleDrawConnection(host: CanvasSystemsHost, { sourceId, targetId }: FCreateConnectionEvent): Promise<void> {
  if (host.saving()) {
    return;
  }
  if (touchesSystem(sourceId, targetId)) {
    const line = droppedSystemLine(sourceId, targetId, host.nodes());
    const flow = line && host.nodes().find(node => node.id === line.flowId);
    if (line && flow) {
      applySystemLineEdit(host, drawSystemLine(host.placements(), line, flow.name));
    }
    return;
  }
  const from = host
    .nodes()
    .flatMap(node => node.connectors)
    .find(connector => connector.id === sourceId);
  const to = targetId?.startsWith('in-') ? Number(targetId.slice('in-'.length)) : undefined;
  if (from?.wayOutId === undefined || !from.drawable || to === undefined) {
    return;
  }
  await host.drawChannelOf({ from: from.flowId, wayOutId: from.wayOutId, to });
}

/**
 * Channel and System changes are dropped by reading everything again, so that asks first; moved Flows stay where they are.
 */
export async function refreshCanvas(host: CanvasSystemsHost): Promise<void> {
  // A Refresh would read a Flow that is still being stored as it was before, or miss one being created.
  if (host.storing()) {
    return;
  }
  if (host.lostOnReload()) {
    const deleted = host.deletedFlowIds().length > 0;
    const [title, message] = host.systemsChanged()
      ? [
          'Discard the unsaved changes?',
          `Refresh reads every Flow and System again, so ${deleted ? 'the Flows you deleted, ' : ''}the Channels you drew or deleted, the kinds you changed, the Systems you placed, moved or removed and the lines you drew, reversed or deleted since the last save are lost. Where you moved Flows to is kept.`,
        ]
      : deleted
        ? [
            'Discard the unsaved changes?',
            'Refresh reads every Flow again, so the Flows you deleted, the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to is kept.',
          ]
        : [
            'Discard the unsaved Channel changes?',
            'Refresh reads every Flow again, so the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to is kept.',
          ];
    const choice = await confirmChoice(host.modalService, title, message, [
      { value: 'stay', label: 'Keep editing', style: 'secondary' },
      { value: 'discard', label: 'Discard the changes', style: 'danger' },
    ]);
    if (choice !== 'discard') {
      return;
    }
  }
  host.load();
}

/**
 * Saves where every Flow of this Integration is shown, every Flow a Channel change touched and, once Systems were
 * placed, moved or removed or lines changed, every System on the canvas with its lines, in one request, so the picture
 * that comes back is the one the user sees. After a save that changed Flows or Systems everything is read again, still
 * as part of the save, so new Steps and placements get their real ids before the next edit.
 */
export function buildCanvasSaveRequest(host: CanvasSystemsHost): Observable<void> {
  const graph = host.graph()!;
  const shown = host.positions();
  const flows = graph.nodes.filter(node => !node.foreign).map(({ flow }) => ({ id: flow.id!, ...shown.get(flow.id!)! }));
  const changedFlows = changedFlowsToSave(host.savedFlows(), host.flows(), host.handlers(), host.schemas.pathRule);
  const systems = systemsToSave(host.savedPlacements(), host.placements(), host.systemPositions());
  const deletedFlows = host.deletedFlowIds();
  return stoppedToDelete(host, deletedFlows).pipe(
    switchMap(() =>
      host.integrationService.saveCanvas(graph.integrationId, flows, changedFlows, systems, deletedFlows).pipe(
        tap({
          next: () => applySavedCanvas(host, flows, changedFlows, systems),
          error(error: HttpErrorResponse) {
            const detail: unknown = error.error?.detail;
            host.saveError.set(`The changes could not be saved.${typeof detail === 'string' && detail ? ` ${detail}` : ''}`);
          },
        }),
      ),
    ),
    switchMap(() => (changedFlows.length || systems || deletedFlows.length ? host.read() : of(undefined))),
  );
}

/** Into the Integration as last read, which a canvas save just before may have read again. */
export function buildNameSaveRequest(host: CanvasSystemsHost): Observable<void> {
  const integration = host.integration()!;
  const name = host.nameControl.value.trim();
  return host.integrationService.update({ ...integration, name }).pipe(
    tap({
      next(response) {
        host.integration.set(response.body ?? { ...integration, name });
        host.saveError.set(undefined);
      },
      error(error: HttpErrorResponse) {
        const detail: unknown = error.error?.detail;
        host.saveError.set(`The name could not be saved.${typeof detail === 'string' && detail ? ` ${detail}` : ''}`);
      },
    }),
    map(() => undefined),
  );
}

function stoppedToDelete(host: CanvasSystemsHost, ids: number[]): Observable<unknown> {
  if (!ids.length) {
    return of(undefined);
  }
  const nameOfSaved = (id: number): string => nameOf(host.savedFlows().find(flow => flow.id === id)!);
  const refuse = (reason: string): Observable<never> => {
    host.saveError.set(reason);
    return throwError(() => new Error(reason));
  };
  return forkJoin(
    ids.map(id =>
      host.flowService.getFlowStatus(id).pipe(
        map(response => ({ id, status: runtimeStatusOf(response.body) })),
        catchError(() => refuse(`The status of Flow ${nameOfSaved(id)} could not be read, so nothing was saved. Try again.`)),
      ),
    ),
  ).pipe(
    switchMap(read => {
      const busy = read.find(({ status }) => status === 'active' || status === 'paused');
      const word = busy?.status === 'paused' ? 'paused' : 'running';
      return busy ? refuse(`Flow ${nameOfSaved(busy.id)} is ${word}. Stop it or undo the delete.`) : of(undefined);
    }),
  );
}

function applySavedCanvas(
  host: CanvasSystemsHost,
  places: { id: number; x: number; y: number }[],
  changedFlows: ChangedFlow[],
  systems?: PlacementToSave[],
): void {
  const placed = new Map(places.map(place => [place.id, place]));
  const flows = host.flows().map(flow => withPlace(flow, placed.get(flow.id!)));
  host.savedFlows.set(flows);
  host.flows.set(flows);
  // A pin may still hold where a Flow stood before it was moved, and would win over the place just saved.
  host.pinned.update(pinned => new Map([...pinned, ...places.map(({ id, x, y }): [number, NodePosition] => [id, { x, y }])]));
  host.moves.set(new Map());
  // What is saved can't be undone, and the read after a save gives new Steps their ids.
  host.history.clear();
  if (systems) {
    host.savedPlacements.set(host.placements());
  }
  host.saveError.set(undefined);
  const running = changedFlows.map(({ id }) => id).filter(id => ['active', 'paused'].includes(host.statuses().get(id) ?? ''));
  host.restartNeeded.update(ids => new Set([...ids, ...running]));
}

/**
 * Leaving with Flows moved, Channels changed or Systems or their lines changed but not saved asks first, as the editors
 * do. Opening a Flow's, API's or Mapper's editor from here saves first instead: the user only wants to edit it.
 */
export async function canDeactivateCanvas(host: CanvasSystemsHost, target?: string): Promise<boolean> {
  if (!host.unsaved()) {
    return true;
  }
  if (target !== undefined && opensAnEditor(target)) {
    return host.saveToLeave();
  }
  const choice = await confirmChoice(host.modalService, 'Unsaved changes', 'This Integration has changes that are not saved yet.', [
    { value: 'stay', label: 'Keep editing', style: 'secondary' },
    { value: 'leave', label: 'Leave without saving', style: 'danger' },
    { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
  ]);
  if (choice === 'save') {
    return host.saveToLeave();
  }
  return choice === 'leave';
}

export function handleDoubleClickOnCanvas(
  host: CanvasSystemsHost,
  firstClicked: number | undefined,
  firstClickedSystem: number | undefined,
): void {
  const node = host.nodes().find(shown => shown.id === firstClicked);
  if (node) {
    if (host.saving() || !host.isAdmin()) {
      return;
    }
    if (host.testMode()) {
      host.openTest(node.id);
    } else {
      host.openEditor(node);
    }
    return;
  }
  const url = host.systems().find(shown => shown.id === firstClickedSystem)?.url;
  if (url && isWebsite(url)) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function handleDeleteKeyOnCanvas(host: CanvasSystemsHost, event: Event): void {
  if (host.testMode()) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .modal, [role="dialog"]'))) {
    if (host.selectedLine()) {
      deleteSelectedLineOnCanvas(host);
    } else if (host.selected()) {
      host.deleteSelectedFlow();
    } else {
      void host.deleteSelectedChannel();
    }
  }
}

export function handleHistoryKeyOnCanvas(host: CanvasSystemsHost, event: Event): void {
  if (host.testMode()) {
    return;
  }
  if (!(event instanceof KeyboardEvent) || !(event.ctrlKey || event.metaKey) || event.altKey || isTypingTarget(event.target)) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') {
    return;
  }
  event.preventDefault();
  if (host.modalService.hasOpenModals()) {
    return;
  }
  if (key === 'z' && !event.shiftKey) {
    host.undo();
  } else {
    host.redo();
  }
}

export function computeRenameProblem(renaming: { id: number; name: string } | undefined, flows: IFlow[]): string | undefined {
  if (!renaming) {
    return undefined;
  }
  const name = renaming.name.trim();
  if (!name) {
    return 'Give the Flow a name.';
  }
  const taken = flows.some(other => other.id !== renaming.id && other.name?.trim().toLowerCase() === name.toLowerCase());
  return taken ? `There is a Flow named ${name} already.` : undefined;
}

export function computeDeletedFlowIds(saved: IFlow[], flows: IFlow[], shownId: number | undefined): number[] {
  if (flows === saved) {
    return [];
  }
  const kept = new Set(flows.map(flow => flow.id));
  return saved.filter(flow => flow.integrationId === shownId && !kept.has(flow.id)).map(flow => flow.id!);
}

export function selectConnectionById(host: CanvasSystemsHost, connectionIds: string[]): void {
  const id = connectionIds.length === 1 ? connectionIds[0] : '';
  const keyAfter = (prefix: string): string | undefined => (id.startsWith(prefix) ? id.slice(prefix.length) : undefined);
  const channel = keyAfter('channel-');
  const line = keyAfter('system-line-');
  if (channel !== undefined && host.channels().some(shown => shown.key === channel)) {
    host.selectChannel(channel);
  } else if (line !== undefined && host.systemLines().some(shown => shown.key === line)) {
    host.selectLine(line);
  }
}
