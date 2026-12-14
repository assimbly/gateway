import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  NgZone,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  EFMarkerType,
  FCanvasComponent,
  FCreateConnectionEvent,
  FFlowComponent,
  FFlowModule,
  FMoveNodesEvent,
  FSelectionChangeEvent,
  FZoomDirective,
} from '@foblex/flow';
import { NgbDropdownModule, NgbModal, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';
import {
  Observable,
  Subscription,
  catchError,
  filter,
  finalize,
  firstValueFrom,
  forkJoin,
  interval,
  map,
  merge,
  of,
  switchMap,
  tap,
} from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { ConnectionService } from 'app/entities/connection/connection.service';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { NewFlowDialogComponent } from 'app/entities/flow/new-flow-dialog.component';
import {
  FlowFailure,
  FlowStatusView,
  RuntimeStatus,
  failureOfError,
  flowEventOf,
  flowFailureOf,
  flowStatusView,
  polledStatus,
  runtimeStatusOf,
} from 'app/entities/flow/flow-status';
import { isDraft, loadFlowGraph, opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { RouteService } from 'app/entities/route/route.service';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import { IRoute } from 'app/shared/model/route.model';
import { StatusControls } from 'app/shared/table';
import { IntegrationService } from './integration.service';
import { IntegrationFlowsService } from './integration-flows.service';
import { MoveFlowHereDialogComponent } from './move-flow-here-dialog.component';
import { placeASystem } from './place-system-dialog.component';
import { openSystemDialog } from './system-dialog.component';
import {
  NodePosition,
  layoutIntegrationGraph,
  layoutSystems,
  loadIntegrationGraph,
  routeChannels,
  routeSystemLines,
} from './integration-graph';
import {
  ChannelDraw,
  ChannelEditResult,
  KindChange,
  NO_BROKER,
  SwitchableKind,
  SystemLineEditResult,
  brokersOf,
  changeKind,
  deleteChannel,
  deleteSystemLine,
  drawChannel,
  drawSystemLine,
  reverseSystemLine,
  systemToPlace,
  topicsInUse,
} from './integration-edit';
import { chooseBroker } from './broker-choice-dialog.component';
import { askTopicName } from './topic-name-dialog.component';
import { ChangedFlow, PlacementToSave, changedFlowsToSave, systemsChanged, systemsToSave } from './integration-save';
import {
  NodeView,
  SystemView,
  channelView,
  droppedSystemLine,
  flowLinesConnectorId,
  nodeViews,
  systemLineViews,
  systemViews,
  touchesSystem,
  warningsOf,
  withPlace,
} from './integration-canvas-view';

/** Every Flow of the Gateway at once, as the Flows list reads them: a Channel may lead to a Flow of any Integration. */
const ALL_FLOWS = 1000;
const POLL_INTERVAL = 10000;

/** Space in pixels kept around the picture when it is fitted into view. */
const FIT_PADDING = 40;

/** How far in pixels the pointer may move between press and release for it to still be a click on a Flow, not a pan. */
const CLICK_SLACK = 4;

/** How long in milliseconds a Copy button says Copied. */
const COPIED_FOR = 2000;

type PanelAction = 'start' | 'resume' | 'stop';

/** The panel's Flow status while an action on the Flow runs. */
const DOING: Record<PanelAction, string> = { start: 'Starting…', resume: 'Resuming…', stop: 'Stopping…' };

/**
 * Integrations → one Integration: its Flows as nodes and the Channels between them. The user drags the Flows of this
 * Integration where they belong, draws Channels from a way out of one Flow to another, and saves both at once.
 */
@Component({
  selector: 'jhi-integration-canvas',
  templateUrl: './integration-canvas.component.html',
  styleUrl: './integration-canvas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, FontAwesomeModule, FFlowModule, NgbDropdownModule, NgbTooltip, StatusControls],
  host: {
    '(document:keydown.escape)': 'closePanel()',
    '(document:keydown.delete)': 'onDeleteKey($event)',
    '(document:keydown.backspace)': 'onDeleteKey($event)',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class IntegrationCanvasComponent implements OnInit, OnChanges, OnDestroy {
  private readonly integrationService = inject(IntegrationService);
  private readonly flowService = inject(FlowService);
  private readonly flowsService = inject(IntegrationFlowsService);
  private readonly apiService = inject(ApiService);
  private readonly connectionService = inject(ConnectionService);
  private readonly routeService = inject(RouteService);
  private readonly router = inject(Router);
  private readonly modalService = inject(NgbModal);
  private readonly zone = inject(NgZone);

  /** The Integration's id, from the route. */
  readonly id = input<string>();

  readonly integration = signal<IIntegration | undefined>(undefined);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly notFound = signal(false);
  /** The Flow status of each drawn Flow, by Flow id; a Flow is missing until its status has arrived. */
  readonly statuses = signal<Map<number, RuntimeStatus>>(new Map());
  /** The action running on a Flow from its side panel, by Flow id, until its answer arrives. */
  readonly acting = signal<Map<number, PanelAction>>(new Map());
  /** Why the last action on a Flow failed, by Flow id; it stays until the next action on that Flow. */
  readonly failures = signal<Map<number, FlowFailure>>(new Map());
  /** Flows a save changed while they ran, until this page sees them stopped; a reload forgets them. */
  readonly restartNeeded = signal<Set<number>>(new Set());
  readonly restartTitle = 'This Flow changed while it was running. Stop and start it to apply the change.';
  readonly switchableKinds: SwitchableKind[] = ['Sync', 'Async', 'Queue', 'Topic'];
  readonly doing = DOING;

  /** The Connections a Queue or Topic Channel can go over, read with the Flows. */
  private readonly brokers = signal<IConnection[]>([]);
  /** Why Queue and Topic can't be chosen; unset while the Gateway has a Broker to use. */
  readonly noBroker = computed(() => (this.brokers().length ? undefined : NO_BROKER));

  private readonly integrationNames = signal<Map<number, string>>(new Map());
  /** Every Integration of the Gateway, for a new Flow to go to. */
  private integrations: IIntegration[] = [];

  /** The id of the Integration read last; unset until it has been read. */
  private readonly shownId = signal<number | undefined>(undefined);
  private readonly handlers = signal<Record<number, IApiHandler>>({});
  /** The XML of every Route of the Gateway by Route id, where the canvas reads a Camel route Flow's Channels from. */
  private readonly routes = signal<Map<number, string>>(new Map());
  /** Every Flow of the Gateway as it was read or saved last. */
  private readonly savedFlows = signal<IFlow[]>([]);
  /** The same Flows with the Channel changes since: each Flow a change touched is a new object. */
  private readonly flows = signal<IFlow[]>([]);
  readonly flowsChanged = computed(() => this.flows() !== this.savedFlows());
  /** The Systems on this Integration's canvas as they were read or saved last. */
  private readonly savedPlacements = signal<ISystemPlacement[]>([]);
  /** The same with the Systems placed, moved and taken off since; what the canvas draws. */
  private readonly placements = signal<ISystemPlacement[]>([]);
  readonly systemsChanged = computed(() => systemsChanged(this.savedPlacements(), this.placements()));
  /** Every System of the Gateway by id, read with the Flows, for the other Integrations a System is on. */
  private readonly allSystems = signal<Map<number, ISystem>>(new Map());

  /** Where the user moved Flows of this Integration to since the last save, by Flow id. */
  private readonly moves = signal<Map<number, NodePosition>>(new Map());
  readonly unsaved = computed(() => this.moves().size > 0 || this.flowsChanged() || this.systemsChanged());
  /** Changes that reading everything again would lose; moved Flows survive it. */
  readonly lostOnReload = computed(() => this.flowsChanged() || this.systemsChanged());
  readonly saving = signal(false);
  readonly saveError = signal<string | undefined>(undefined);
  /**
   * Why the last Channel change was refused, with the Endpoint to put in a Camel route when the route has to change
   * instead; it goes with the next edit or a Refresh.
   */
  readonly refusal = signal<{ reason: string; endpoint?: string } | undefined>(undefined);
  /** The Endpoint whose Copy button was clicked last, for a moment, so the button can say it was copied. */
  readonly copied = signal<string | undefined>(undefined);

  readonly graph = computed(() => {
    const id = this.shownId();
    return id === undefined ? undefined : loadIntegrationGraph(id, this.flows(), this.handlers(), this.placements(), this.routes());
  });
  private readonly drafts = computed(
    () =>
      new Set(
        (this.graph()?.nodes ?? [])
          .filter(node => opensOnCanvas(node.flow.editorType) && isDraft(loadFlowGraph(node.flow, node.handler)))
          .map(node => node.flow.id!),
      ),
  );
  private readonly layout = computed(() => {
    const graph = this.graph();
    return graph ? layoutIntegrationGraph(graph) : new Map<number, NodePosition>();
  });
  /**
   * Where every Flow stood when a Channel was last changed. A changed Channel changes the layout of Flows that were
   * never placed, but no card should move under the user; a Refresh lets the layout place them again.
   */
  private readonly pinned = signal<Map<number, NodePosition>>(new Map());
  /** Where each Flow is shown: where the user moved it, else where it stood when a Channel was changed, else where the layout puts it. */
  private readonly positions = computed(() => new Map([...this.layout(), ...this.pinned(), ...this.moves()]));
  readonly nodes = computed(() => {
    const graph = this.graph();
    return graph ? nodeViews(graph, this.positions(), this.drafts(), this.integrationNames()) : [];
  });
  readonly channels = computed(() => {
    const graph = this.graph();
    if (!graph) {
      return [];
    }
    const routes = routeChannels(graph, this.positions());
    return graph.channels.map((channel, i) => channelView(channel, graph, routes[i]));
  });
  private readonly systemPositions = computed(() => {
    const graph = this.graph();
    return graph ? layoutSystems(graph, this.positions()) : new Map<number, NodePosition>();
  });
  readonly systems = computed(() => {
    const graph = this.graph();
    return graph ? systemViews(graph, this.systemPositions()) : [];
  });
  readonly systemLines = computed(() => {
    const graph = this.graph();
    return graph ? systemLineViews(graph, routeSystemLines(graph, this.positions(), this.systemPositions())) : [];
  });
  readonly flowLinesConnectorId = flowLinesConnectorId;
  /** The connectors lines to Systems end on: the whole node, and its top and bottom half for a line with its reverse. */
  readonly lineHalves = ['', '-top', '-bottom'];
  readonly warnings = computed(() => {
    const graph = this.graph();
    return graph ? warningsOf(graph) : [];
  });

  /** The Flow whose side panel is open. Its panel closes by itself when a Refresh no longer draws it. */
  readonly selectedId = signal<number | undefined>(undefined);
  readonly selected = computed(() => this.nodes().find(node => node.id === this.selectedId()));
  /** The Channel whose side panel is open, by its key; it closes by itself when the Channel is no longer drawn. */
  readonly selectedChannelKey = signal<string | undefined>(undefined);
  readonly selectedChannel = computed(() => this.channels().find(channel => channel.key === this.selectedChannelKey()));
  /** The System whose side panel is open, by its id; it closes by itself when the System is no longer drawn. */
  readonly selectedSystemId = signal<number | undefined>(undefined);
  readonly selectedSystem = computed(() => this.systems().find(system => system.id === this.selectedSystemId()));
  /** The line to a System whose side panel is open, by its key; it closes by itself when the line is no longer drawn. */
  readonly selectedLineKey = signal<string | undefined>(undefined);
  readonly selectedLine = computed(() => this.systemLines().find(line => line.key === this.selectedLineKey()));
  /** Why the selected line can't be reversed; unset while it can. */
  readonly reverseRefusal = computed(() => {
    const shown = this.selectedLine();
    const result = shown && reverseSystemLine(this.placements(), shown.line, shown.flowName);
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  /** Why the selected Channel can't be deleted: a Camel route sends it, which the canvas never rewrites. */
  readonly deleteRefusal = computed(() => {
    const shown = this.selectedChannel();
    const result = shown?.fromRoute ? deleteChannel(this.flows(), this.handlers(), shown.channel, this.routes()) : undefined;
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  /** The other Integrations whose canvas the selected System is on, by name. */
  readonly alsoOn = computed(() =>
    (this.allSystems().get(this.selectedSystemId()!)?.integrations ?? []).filter(other => other.id !== this.shownId()),
  );

  readonly endMarker = EFMarkerType.END_ALL_STATES;

  @ViewChild(FFlowComponent) private flow?: FFlowComponent;
  @ViewChild(FCanvasComponent) private canvas?: FCanvasComponent;
  @ViewChild(FZoomDirective) private zoom?: FZoomDirective;
  @ViewChild('area') private area?: ElementRef<HTMLElement>;

  private readonly injector = inject(Injector);
  /** Where the pointer was pressed on a Flow, to tell a click from a pan that started on it. */
  private pressedAt?: { x: number; y: number };
  /**
   * The Flow the first click of a double click selected. The panel that click opens can move what lies under the
   * pointer, so the second click may land on the panel or the background, which then gets the double click.
   */
  private firstClicked?: number;
  private loads?: Subscription;
  private statusReads?: Subscription;
  private polls?: Subscription;
  private fitted = false;

  ngOnInit(): void {
    this.load();
    // Like the Flows list: not while the browser tab is hidden, as each Flow is a request.
    this.polls = interval(POLL_INTERVAL)
      .pipe(filter(() => !document.hidden))
      .subscribe(() => this.readStatuses());
  }

  /** The router keeps this page when an "Also on" link opens another Integration's canvas, so that one is read anew. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['id'] && !changes['id'].firstChange) {
      this.closePanel();
      this.moves.set(new Map());
      // Shows "Loading" meanwhile, so the new picture is drawn, and fitted into view, from scratch.
      this.shownId.set(undefined);
      this.integration.set(undefined);
      this.fitted = false;
      this.load();
    }
  }

  ngOnDestroy(): void {
    this.loads?.unsubscribe();
    this.statusReads?.unsubscribe();
    this.polls?.unsubscribe();
  }

  load(): void {
    this.loads?.unsubscribe();
    this.loads = this.read().subscribe(() => this.pinned.set(new Map()));
  }

  /** Channel and System changes are dropped by reading everything again, so that asks first; moved Flows stay where they are. */
  async refresh(): Promise<void> {
    if (this.lostOnReload()) {
      const [title, message] = this.systemsChanged()
        ? [
            'Discard the unsaved changes?',
            'Refresh reads every Flow and System again, so the Channels you drew or deleted, the kinds you changed, the Systems you placed, moved or removed and the lines you drew, reversed or deleted since the last save are lost. Where you moved Flows to is kept.',
          ]
        : [
            'Discard the unsaved Channel changes?',
            'Refresh reads every Flow again, so the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to is kept.',
          ];
      const choice = await confirmChoice(this.modalService, title, message, [
        { value: 'stay', label: 'Keep editing', style: 'secondary' },
        { value: 'discard', label: 'Discard the changes', style: 'danger' },
      ]);
      if (choice !== 'discard') {
        return;
      }
    }
    this.load();
  }

  /**
   * Reads the Integration, every Flow of the Gateway and the Handler Flows' Operations, then the Flow statuses. Emits
   * once, also when reading failed, which the canvas then says.
   */
  private read(): Observable<void> {
    const id = Number(this.id());
    this.loading.set(true);
    this.loadFailed.set(false);
    this.notFound.set(false);
    return forkJoin({
      integration: this.integrationService.find(id),
      integrations: this.integrationService.query(),
      flows: this.flowService.query({ page: 0, size: ALL_FLOWS, sort: ['name,asc'] }),
      handlers: this.apiService.handlers().pipe(catchError(() => of<Record<number, IApiHandler>>({}))),
      // Without them the canvas still works; only Queue and Topic can't be chosen.
      connections: this.connectionService.getAllConnections().pipe(
        map(response => response.body ?? []),
        catchError(() => of<IConnection[]>([])),
      ),
      // Without them the canvas still works, without Systems.
      systems: this.integrationService.findSystems(id).pipe(catchError(() => of<ISystemPlacement[]>([]))),
      // Without them a System's panel only lacks the other Integrations it is on.
      allSystems: this.integrationService.querySystems().pipe(catchError(() => of<ISystem[]>([]))),
      // Without them the canvas still works, only without the Channels of Camel route Flows.
      routes: this.routeService.query().pipe(
        map(response => response.body ?? []),
        catchError(() => of<IRoute[]>([])),
      ),
    }).pipe(
      map(({ integration, integrations, flows, handlers, connections, systems, allSystems, routes }) => {
        this.brokers.set(brokersOf(connections));
        this.routes.set(
          new Map(routes.flatMap(route => (route.id != null && route.content ? [[route.id, String(route.content)] as const] : []))),
        );
        this.savedPlacements.set(systems);
        this.placements.set(systems);
        this.allSystems.set(new Map(allSystems.map(system => [system.id!, system])));
        this.show(id, integration, integrations.body ?? [], flows, handlers);
      }),
      catchError((error: HttpErrorResponse) => {
        this.loading.set(false);
        (error.status === 404 ? this.notFound : this.loadFailed).set(true);
        return of(undefined);
      }),
    );
  }

  private show(
    id: number,
    integration: HttpResponse<IIntegration>,
    integrations: IIntegration[],
    flows: HttpResponse<IFlow[]>,
    handlers: Record<number, IApiHandler>,
  ): void {
    this.integration.set(integration.body ?? undefined);
    this.integrations = integrations;
    this.integrationNames.set(new Map(integrations.map(other => [other.id!, other.name ?? ''])));
    this.handlers.set(handlers);
    this.savedFlows.set(flows.body ?? []);
    this.flows.set(this.savedFlows());
    this.shownId.set(id);
    this.refusal.set(undefined);
    const nodes = this.graph()!.nodes;
    // Unsaved moves survive a Refresh, except of a Flow that is no longer a Flow of this Integration.
    this.moves.update(moves => new Map([...moves].filter(([flowId]) => nodes.some(n => !n.foreign && n.flow.id === flowId))));
    this.loading.set(false);
    this.readStatuses();
  }

  /** The Flow status of every drawn Flow, a request per Flow; each is shown as it arrives. */
  private readStatuses(): void {
    const ids = this.graph()?.nodes.map(node => node.flow.id!) ?? [];
    this.statusReads?.unsubscribe();
    this.statusReads = merge(
      ...ids.map(id =>
        this.flowService.getFlowStatus(id).pipe(
          map(response => response.body),
          // A read that fails counts as Stopped.
          catchError(() => of(null)),
          map(reported => ({ id, reported })),
        ),
      ),
    ).subscribe(({ id, reported }) => {
      // An action on the Flow that runs meanwhile sets the status with its own answer.
      if (this.acting().has(id)) {
        return;
      }
      // As in a Flows row, an Error stays while the runtime only says the Flow isn't running.
      const shown = this.statuses().get(id);
      const status = shown ? polledStatus(shown, reported) : (reported ?? '');
      if (status !== null) {
        this.setStatus(id, runtimeStatusOf(status));
      }
    });
  }

  /** A Flow seen stopped runs whatever was saved last once it starts again, so it no longer needs a restart. */
  private setStatus(id: number, status: RuntimeStatus): void {
    this.statuses.update(all => new Map(all).set(id, status));
    if (status === 'inactive' || status === 'inactiveError') {
      this.restartNeeded.update(ids => new Set([...ids].filter(other => other !== id)));
    }
  }

  /** Starts, resumes or stops one Flow with the calls a Flows row makes; its answer sets the Flow status at once. */
  act(id: number, action: PanelAction): void {
    this.acting.update(all => new Map(all).set(id, action));
    this.failures.update(all => without(all, id));
    // Not cancelled when the page is left: the Flow should still start or stop.
    this.flowsService
      .actOnFlow(action, id)
      .pipe(
        map(response => ({ failure: flowFailureOf(response.body), event: flowEventOf(response.body) })),
        catchError((error: HttpErrorResponse) => of({ failure: failureOfError(error.error), event: undefined })),
      )
      .subscribe(({ failure, event }) => {
        this.acting.update(all => without(all, id));
        if (failure) {
          this.failures.update(all => new Map(all).set(id, failure));
        }
        this.setStatus(id, failure ? 'inactiveError' : runtimeStatusOf(event));
      });
  }

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }

  onPress(event: PointerEvent): void {
    this.pressedAt = { x: event.clientX, y: event.clientY };
  }

  /** The browser also clicks when a pan started and ended on the same Flow, which moved along: that selects nothing. */
  onClick(event: MouseEvent, id: number, card: HTMLElement): void {
    const clicked = this.isClick(event);
    if (clicked) {
      this.select(id, card);
    }
    if (event.detail <= 1) {
      this.firstClicked = clicked ? id : undefined;
    }
  }

  /** As on a Flow, a pan that started and ended on a System selects nothing. */
  onSystemClick(event: MouseEvent, id: number, card: HTMLElement): void {
    if (this.isClick(event)) {
      this.selectSystem(id, card);
    }
  }

  private isClick(event: MouseEvent): boolean {
    const pressed = this.pressedAt;
    this.pressedAt = undefined;
    return !pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= CLICK_SLACK;
  }

  /** Runs after a Flow's own click: a first click beside every Flow forgets the Flow, so a double click there opens nothing. */
  onBodyClick(event: MouseEvent): void {
    if (event.detail <= 1 && !(event.target as Element).closest('.integration-node')) {
      this.firstClicked = undefined;
    }
  }

  onDoubleClick(): void {
    const node = this.nodes().find(shown => shown.id === this.firstClicked);
    if (node) {
      this.openEditor(node);
    }
  }

  select(id: number, card: HTMLElement): void {
    this.closePanel();
    this.selectedId.set(id);
    // Measured once the panel is drawn: only then is the canvas as narrow as it gets.
    afterNextRender({ read: () => this.reveal(`flow-${id}`, card) }, { injector: this.injector });
  }

  selectSystem(id: number, card: HTMLElement): void {
    this.closePanel();
    this.selectedSystemId.set(id);
    afterNextRender({ read: () => this.reveal(`system-${id}`, card) }, { injector: this.injector });
  }

  /** Centres a node the panel or a pan left partly out of sight, at the zoom the user chose; one in full view stays put. */
  private reveal(nodeId: string, card: HTMLElement): void {
    const area = this.area?.nativeElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    if (area && (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom)) {
      this.canvas?.centerGroupOrNode(nodeId, true);
    }
  }

  closePanel(): void {
    this.selectedId.set(undefined);
    this.selectedChannelKey.set(undefined);
    this.selectedSystemId.set(undefined);
    this.selectedLineKey.set(undefined);
  }

  selectChannel(key: string): void {
    this.closePanel();
    this.selectedChannelKey.set(key);
  }

  selectLine(key: string): void {
    this.closePanel();
    this.selectedLineKey.set(key);
  }

  /**
   * A click on the line of a Channel or of a line to a System, which Foblex reports outside Angular's zone. Foblex's
   * own selection is cleared at once, so a Ctrl or Shift click can't add a second line and a click on the same line
   * reports it again.
   */
  onSelectionChange({ connectionIds }: FSelectionChangeEvent): void {
    this.zone.run(() => {
      const id = connectionIds.length === 1 ? connectionIds[0] : '';
      const keyAfter = (prefix: string): string | undefined => (id.startsWith(prefix) ? id.slice(prefix.length) : undefined);
      const channel = keyAfter('channel-');
      const line = keyAfter('system-line-');
      if (channel !== undefined && this.channels().some(shown => shown.key === channel)) {
        this.selectChannel(channel);
      } else if (line !== undefined && this.systemLines().some(shown => shown.key === line)) {
        this.selectLine(line);
      }
    });
    if (connectionIds.length) {
      this.flow?.clearSelection();
    }
  }

  /** Delete takes the selected Channel or line to a System away, unless the user is typing or a dialog is open. */
  onDeleteKey(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .modal, [role="dialog"]'))) {
      if (this.selectedLine()) {
        this.deleteSelectedLine();
      } else {
        void this.deleteSelectedChannel();
      }
    }
  }

  /** A line to a System is only a note on the picture, so it goes without asking, until Save. */
  deleteSelectedLine(): void {
    const shown = this.selectedLine();
    if (!shown || this.saving()) {
      return;
    }
    this.editedLines({ outcome: 'done', placements: deleteSystemLine(this.placements(), shown.line) });
    this.selectedLineKey.set(undefined);
  }

  /** Turns the selected line around; its panel stays open on the reversed line. */
  reverseSelectedLine(): void {
    const shown = this.selectedLine();
    if (!shown || this.saving()) {
      return;
    }
    const result = reverseSystemLine(this.placements(), shown.line, shown.flowName);
    this.editedLines(result);
    if (result.outcome === 'done') {
      const { systemId, flowId } = shown.line;
      const reversed = this.systemLines().find(line => line.line.systemId === systemId && line.line.flowId === flowId);
      this.selectedLineKey.set(reversed?.key);
    }
  }

  /**
   * A new line changes where the layout puts a System that was never placed, but no node should move under the user,
   * so every System is kept where it is shown.
   */
  private editedLines(result: SystemLineEditResult): void {
    if (result.outcome === 'refused') {
      this.refusal.set({ reason: result.reason });
      return;
    }
    this.refusal.set(undefined);
    const shown = this.systemPositions();
    this.placements.set(result.placements.map(placement => ({ ...placement, ...shown.get(placement.systemId) })));
  }

  /**
   * Nothing is stored until Save and a Refresh discards it, so this asks only when other Flows that listen to the same
   * Topic stop receiving from the sender too.
   */
  async deleteSelectedChannel(): Promise<void> {
    const shown = this.selectedChannel();
    if (!shown || this.saving()) {
      return;
    }
    this.refusal.set(undefined);
    let result = deleteChannel(this.flows(), this.handlers(), shown.channel, this.routes());
    if (result.outcome === 'question') {
      const choice = await confirmChoice(this.modalService, 'Delete this Channel?', result.question, [
        { value: 'cancel', label: 'Cancel', style: 'secondary' },
        { value: 'delete', label: 'Delete the Channel', style: 'danger' },
      ]);
      if (choice !== 'delete') {
        return;
      }
      result = deleteChannel(this.flows(), this.handlers(), { ...shown.channel, confirmed: true }, this.routes());
    }
    this.edited(result);
    if (result.outcome === 'done') {
      this.selectedChannelKey.set(undefined);
    }
  }

  /**
   * Changes the Channel kind a Flow receives; while other Flows send to it, only after a yes. Switching to Topic first
   * asks for the Topic's name, and to Queue or Topic with several Connections to a Broker also which one.
   */
  async chooseKind(node: NodeView, kind: SwitchableKind): Promise<void> {
    if (node.receives?.kind === kind || this.saving()) {
      return;
    }
    if (kind !== 'Topic') {
      await this.changeKindTo({ flow: node.id, kind });
      return;
    }
    const topic = await askTopicName(this.modalService, 'Listen to a Topic', '', topicsInUse(this.flows()));
    if (topic !== undefined) {
      await this.changeKindTo({ flow: node.id, kind, topic });
    }
  }

  /** Gives the Topic a Flow listens to another name; its senders move along while no other Flow listens to it. */
  async renameTopic(node: NodeView): Promise<void> {
    if (this.saving()) {
      return;
    }
    const topic = await askTopicName(this.modalService, 'Rename the Topic', node.receives?.topic ?? '', topicsInUse(this.flows()));
    if (topic !== undefined) {
      await this.changeKindTo({ flow: node.id, kind: 'Topic', topic }, true);
    }
  }

  private async changeKindTo(change: KindChange, rename = false): Promise<void> {
    this.refusal.set(undefined);
    const result = changeKind(this.flows(), this.handlers(), change, this.brokers(), this.routes());
    if (result.outcome !== 'question') {
      this.edited(result);
      return;
    }
    const answer = await this.askKind(result, change.kind, rename);
    if (answer) {
      this.edited(changeKind(this.flows(), this.handlers(), { ...change, ...answer, confirmed: true }, this.brokers(), this.routes()));
    }
  }

  /** What the user answered to the question of a kind change or a Topic's new name; undefined when they said no. */
  private async askKind(
    { question, brokers }: Extract<ChannelEditResult, { outcome: 'question' }>,
    kind: SwitchableKind,
    rename: boolean,
  ): Promise<Partial<KindChange> | undefined> {
    if (brokers) {
      const connectionId = await chooseBroker(this.modalService, question, brokers.connections, brokers.preselected, kind);
      return connectionId === undefined ? undefined : { connectionId };
    }
    const choice = await confirmChoice(this.modalService, rename ? 'Rename the Topic?' : 'Change the Channel kind?', question, [
      { value: 'cancel', label: 'Cancel', style: 'secondary' },
      { value: 'change', label: rename ? 'Rename' : `Change to ${kind}`, style: 'primary' },
    ]);
    return choice === 'change' ? {} : undefined;
  }

  openEditor(node: NodeView): void {
    this.router.navigate(['/flow/editor', node.id], { queryParams: node.editorQuery });
  }

  /** Opens the dialog of the Flows list for a new Flow in this Integration, whose editor leads back to this canvas. */
  openNewFlow(): void {
    const id = this.integration()?.id;
    const dialog = this.modalService.open(NewFlowDialogComponent, { size: 'lg', ariaLabelledBy: 'new-flow-title' });
    dialog.componentInstance.integrations = this.integrations;
    dialog.componentInstance.integrationId = id;
    dialog.componentInstance.returnTo = `/integrations/${id}`;
  }

  /** A Flow moved in is read again with everything else; Cancel changes nothing. */
  openMoveFlowHere(): void {
    const dialog = this.modalService.open(MoveFlowHereDialogComponent, { backdrop: 'static', ariaLabelledBy: 'move-flow-here-title' });
    dialog.componentInstance.integration = this.integration();
    dialog.result.then(
      () => this.load(),
      () => undefined,
    );
  }

  /** Opens the dialog for a new System, which is created at once, then placed on this canvas until Save. */
  async openNewSystem(): Promise<void> {
    const system = await openSystemDialog(this.modalService);
    if (system) {
      this.allSystems.update(all => new Map(all).set(system.id!, system));
      this.place(system);
    }
  }

  /** Opens the dialog to place a System of the Gateway that is not on this canvas yet, or to create one instead. */
  async openPlaceSystem(): Promise<void> {
    const choice = await placeASystem(
      this.modalService,
      this.placements().map(placement => placement.systemId),
    );
    if (choice === 'new') {
      await this.openNewSystem();
    } else if (choice) {
      this.allSystems.update(all => new Map(all).set(choice.id!, choice));
      this.place(choice);
    }
  }

  /**
   * Places a System where the layout puts one without lines, right of the Flows, and keeps that spot for Save. One taken
   * off since the last save comes back as it was saved, with its place and its lines.
   */
  private place(system: ISystem): void {
    const id = system.id!;
    const saved = this.savedPlacements().find(placement => placement.systemId === id);
    const drawn = new Set(this.graph()!.nodes.map(node => node.flow.id!));
    this.placements.update(all => [...all, systemToPlace(system, saved, drawn)]);
    const spot = this.systemPositions().get(id)!;
    this.placements.update(all => all.map(placement => (placement.systemId === id ? { ...placement, ...spot } : placement)));
    this.refusal.set(undefined);
  }

  /** A System's name and description are the same on every canvas, so Edit stores them at once, not with Save. */
  async editSystem(shown: SystemView): Promise<void> {
    const system = await openSystemDialog(this.modalService, { id: shown.id, name: shown.name, description: shown.description });
    if (!system) {
      return;
    }
    const renamed = (all: ISystemPlacement[]): ISystemPlacement[] =>
      all.map(placement =>
        placement.systemId === system.id ? { ...placement, name: system.name, description: system.description } : placement,
      );
    this.savedPlacements.update(renamed);
    this.placements.update(renamed);
    this.allSystems.update(all => new Map(all).set(system.id!, { ...all.get(system.id!), ...system }));
  }

  /** Takes a System off this canvas, with its lines, until Save; the System itself stays in the Gateway. */
  removeSystem(id: number): void {
    this.placements.update(all => all.filter(placement => placement.systemId !== id));
    this.selectedSystemId.set(undefined);
    this.refusal.set(undefined);
  }

  /** Keeps where the user dropped Flows and Systems, in whole pixels; a drop where one already stands changes nothing. */
  onMoveNodes(event: FMoveNodesEvent): void {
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
    const moved = dropped(this.positions(), 'flow-');
    const systems = new Map(dropped(this.systemPositions(), 'system-'));
    if (moved.length) {
      this.moves.update(moves => new Map([...moves, ...moved]));
    }
    if (systems.size) {
      this.placements.update(all =>
        all.map(placement => (systems.has(placement.systemId) ? { ...placement, ...systems.get(placement.systemId) } : placement)),
      );
    }
    if (moved.length || systems.size) {
      this.refusal.set(undefined);
    }
  }

  /** Foblex reports the drop outside Angular's zone; the question it may ask is a dialog, which needs the zone. */
  onCreateConnection(event: FCreateConnectionEvent): void {
    this.zone.run(() => void this.draw(event));
  }

  /**
   * Draws a Channel from the way out the user dragged from to the Flow it was dropped on, or a line when a System is at
   * either end. Foblex names the receiver by its connector, which it also picks for a drop anywhere on the Flow's card
   * or the System's node; a drop on nothing names none.
   */
  private async draw({ sourceId, targetId }: FCreateConnectionEvent): Promise<void> {
    if (this.saving()) {
      return;
    }
    if (touchesSystem(sourceId, targetId)) {
      const line = droppedSystemLine(sourceId, targetId, this.nodes());
      const flow = line && this.nodes().find(node => node.id === line.flowId);
      if (line && flow) {
        this.editedLines(drawSystemLine(this.placements(), line, flow.name));
      }
      return;
    }
    const from = this.nodes()
      .flatMap(node => node.connectors)
      .find(connector => connector.id === sourceId);
    const to = targetId?.startsWith('in-') ? Number(targetId.slice('in-'.length)) : undefined;
    if (from?.wayOutId === undefined || !from.drawable || to === undefined) {
      return;
    }
    this.refusal.set(undefined);
    const draw: ChannelDraw = { from: from.flowId, wayOutId: from.wayOutId, to };
    const drawn = (given: ChannelDraw): ChannelEditResult =>
      drawChannel(this.flows(), this.handlers(), given, this.routes(), this.brokers());
    const result = this.outsideThisIntegration(draw) ?? drawn(draw);
    if (result.outcome !== 'question') {
      this.edited(result);
      return;
    }
    const answer = await this.askDraw(result);
    if (answer) {
      this.edited(drawn({ ...draw, ...answer, confirmed: true }));
    }
  }

  /** What the user answered to the question of a draw; undefined when they said no. With Connections, they pick one. */
  private async askDraw({
    question,
    brokers,
  }: Extract<ChannelEditResult, { outcome: 'question' }>): Promise<Partial<ChannelDraw> | undefined> {
    if (brokers) {
      const labels = { title: 'Draw this Channel?', confirm: 'Draw the Channel' };
      const connectionId = await chooseBroker(this.modalService, question, brokers.connections, brokers.preselected, 'Queue', labels);
      return connectionId === undefined ? undefined : { connectionId };
    }
    const choice = await confirmChoice(this.modalService, 'Draw this Channel?', question, [
      { value: 'cancel', label: 'Cancel', style: 'secondary' },
      { value: 'draw', label: 'Draw the Channel', style: 'danger' },
    ]);
    return choice === 'draw' ? {} : undefined;
  }

  /** This canvas only shows the Channels that touch a Flow of its Integration, so one between two others would not show. */
  private outsideThisIntegration({ from, to }: ChannelDraw): ChannelEditResult | undefined {
    const foreign = (id: number): boolean => !!this.graph()?.nodes.find(node => node.flow.id === id)?.foreign;
    const reason =
      'Both Flows belong to other Integrations, so this canvas would not show the Channel. Draw it on the canvas of an Integration either Flow belongs to.';
    return foreign(from) && foreign(to) ? { outcome: 'refused', reason } : undefined;
  }

  private edited(result: ChannelEditResult): void {
    if (result.outcome === 'done') {
      this.pinned.set(this.positions());
      this.flows.set(result.flows);
    } else if (result.outcome === 'refused') {
      const { reason, endpoint } = result;
      this.refusal.set(endpoint ? { reason, endpoint } : { reason });
    }
  }

  /** Puts an Endpoint on the clipboard, for the user to paste into a Camel route in its editor. */
  copy(endpoint: string): void {
    navigator.clipboard?.writeText(endpoint).then(
      () => {
        this.copied.set(endpoint);
        setTimeout(() => this.copied.update(shown => (shown === endpoint ? undefined : shown)), COPIED_FOR);
      },
      () => undefined,
    );
  }

  save(): void {
    // The canvas shows why a save failed.
    this.saveRequest().subscribe({ error: () => undefined });
  }

  /**
   * Saves where every Flow of this Integration is shown, every Flow a Channel change touched and, once Systems were
   * placed, moved or removed or lines changed, every System on the canvas with its lines, in one request, so the picture that comes back is the one the
   * user sees. After a save that changed Flows or Systems everything is read again, still as part of the save, so new
   * Steps and placements get their real ids before the next edit.
   */
  private saveRequest(): Observable<void> {
    const graph = this.graph()!;
    const shown = this.positions();
    const flows = graph.nodes.filter(node => !node.foreign).map(({ flow }) => ({ id: flow.id!, ...shown.get(flow.id!)! }));
    const changedFlows = changedFlowsToSave(this.savedFlows(), this.flows(), this.handlers());
    const systems = systemsToSave(this.savedPlacements(), this.placements(), this.systemPositions());
    this.saving.set(true);
    return this.integrationService.saveCanvas(graph.integrationId, flows, changedFlows, systems).pipe(
      tap({
        next: () => this.saved(flows, changedFlows, systems),
        error: (error: HttpErrorResponse) => {
          const detail: unknown = error.error?.detail;
          this.saveError.set(`The changes could not be saved.${typeof detail === 'string' && detail ? ` ${detail}` : ''}`);
        },
      }),
      switchMap(() => (changedFlows.length || systems ? this.read() : of(undefined))),
      finalize(() => this.saving.set(false)),
    );
  }

  /**
   * The Flows hold the saved places and Steps from now on, so nothing jumps back while the changes are cleared. A
   * running Flow keeps running what it was started with, so a changed one is marked until it is stopped; a move
   * changes nothing it runs.
   */
  private saved(places: { id: number; x: number; y: number }[], changedFlows: ChangedFlow[], systems?: PlacementToSave[]): void {
    const placed = new Map(places.map(place => [place.id, place]));
    const flows = this.flows().map(flow => withPlace(flow, placed.get(flow.id!)));
    this.savedFlows.set(flows);
    this.flows.set(flows);
    this.moves.set(new Map());
    if (systems) {
      this.savedPlacements.set(this.placements());
    }
    this.saveError.set(undefined);
    const running = changedFlows.map(({ id }) => id).filter(id => ['active', 'paused'].includes(this.statuses().get(id) ?? ''));
    this.restartNeeded.update(ids => new Set([...ids, ...running]));
  }

  /** A reload or a closed tab can't show the app's dialog, so the browser asks, as in the editors. */
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved()) {
      event.preventDefault();
    }
  }

  /** Leaving with Flows moved, Channels changed or Systems or their lines changed but not saved asks first, as the editors do. */
  async canDeactivate(): Promise<boolean> {
    if (!this.unsaved()) {
      return true;
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'This Integration has changes that are not saved yet.', [
      { value: 'stay', label: 'Keep editing', style: 'secondary' },
      { value: 'leave', label: 'Leave without saving', style: 'danger' },
      { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
    ]);
    if (choice === 'save') {
      // Leaves only once everything is saved; a failed save keeps the user here, with the reason on the canvas.
      return firstValueFrom(this.saveRequest()).then(
        () => true,
        () => false,
      );
    }
    return choice === 'leave';
  }

  /** Fits the picture into view once, when it first appears; after that the view stays where the user put it. */
  onFullRendered(): void {
    if (!this.fitted) {
      this.fitted = true;
      this.fit();
    }
  }

  /** Brings every Flow into view, shrinking the picture when needed but never magnifying it. */
  fit(): void {
    this.canvas?.fitToScreen({ x: FIT_PADDING, y: FIT_PADDING }, false, false, 1);
  }

  zoomIn(): void {
    this.zoom?.zoomIn();
  }

  zoomOut(): void {
    this.zoom?.zoomOut();
  }
}

function without<T>(all: Map<number, T>, id: number): Map<number, T> {
  const rest = new Map(all);
  rest.delete(id);
  return rest;
}
