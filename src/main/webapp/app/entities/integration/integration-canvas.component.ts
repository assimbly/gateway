import { NgTemplateOutlet } from '@angular/common';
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
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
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
import { NgbDropdownModule, NgbModal, NgbOffcanvas, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';
import {
  EMPTY,
  Observable,
  Subject,
  Subscription,
  filter,
  finalize,
  firstValueFrom,
  interval,
  of,
  switchMap,
  takeUntil,
  throwError,
} from 'rxjs';

import { AccountService } from 'app/core/auth';
import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { ConnectionService } from 'app/entities/connection/connection.service';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { FlowAlertsDrawerComponent } from 'app/entities/flow/flow-alerts-drawer.component';
import { pathMenus } from 'app/entities/flow/flow-path';
import { FlowRowAlerts } from 'app/entities/flow/flow-row-alerts.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { FlowAction, FlowFailure, FlowStatusView, RuntimeStatus, flowStatusView } from 'app/entities/flow/flow-status';
import { MapperService } from 'app/entities/mapper/mapper.service';
import { RouteService } from 'app/entities/route/route.service';
import { StepService } from 'app/entities/step/step.service';
import EditorName from 'app/shared/editor/editor-name';
import EditorPath, { EditorPathPart } from 'app/shared/editor/editor-path';
import ModeToggle, { EditorMode } from 'app/shared/editor/mode-toggle';
import PathMenu from 'app/shared/editor/path-menu';
import { isTypingTarget } from 'app/shared/keyboard/keyboard';
import { SaveShortcutDirective } from 'app/shared/keyboard/save-shortcut.directive';
import { IConnection } from 'app/shared/model/connection.model';
import { FlowRole, IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import { IntegrationAction, mainAction, menuActions } from './integration-actions';
import * as canvasActions from './integration-canvas-actions';
import * as canvasAdd from './integration-canvas-add';
import * as canvasRuntime from './integration-canvas-runtime';
import * as canvasSystems from './integration-canvas-systems';
import {
  ConnectorView,
  FlowStatsRead,
  NodeView,
  SYSTEM_BY_ROLE,
  SystemView,
  channelView,
  flowLinesConnectorId,
  nodeViews,
  statsRows,
  systemLineViews,
  systemViews,
  testModeQuery,
  warningsOf,
} from './integration-canvas-view';
import { ChannelDraw, ChannelEditResult, NO_BROKER, SwitchableKind, deleteChannel, reverseSystemLine } from './integration-edit';
import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import {
  FLOW_CARD_SIZE,
  NodePosition,
  layoutIntegrationGraph,
  layoutSystems,
  loadIntegrationGraph,
  routeChannels,
  routeSystemLines,
} from './integration-graph';
import { CanvasState, IntegrationHistory } from './integration-history';
import { IntegrationInspectorPanelComponent } from './integration-inspector-panel.component';
import { systemsChanged } from './integration-save';
import { IntegrationStatsPanelComponent, SelectedFlowStats } from './integration-stats-panel.component';
import { integrationStatus } from './integration-status';
import { FlowCounts, IntegrationTestPanelComponent, TestedFlow } from './integration-test-panel.component';
import { IntegrationService } from './integration.service';
import { MoveFlowHereDialogComponent } from './move-flow-here-dialog.component';

const POLL_INTERVAL = 10000;
const FIT_PADDING = 40;
const CLICK_SLACK = 4;
const COPIED_FOR = 2000;

const TEST_TABS = [
  { id: 'tester', label: 'Tester', icon: 'flask' },
  { id: 'stats', label: 'Stats', icon: 'chart-bar' },
] as const;
type TestTab = (typeof TEST_TABS)[number]['id'];
const OPERATE_TABS = [{ id: 'tester', label: 'Flows', icon: 'exchange-alt' }, TEST_TABS[1]] as const;

/**
 * Integrations -> one Integration: its Flows as nodes and the Channels between them. The user drags the Flows of this
 * Integration where they belong, draws Channels from a way out of one Flow to another, and saves both at once.
 */
@Component({
  selector: 'jhi-integration-canvas',
  templateUrl: './integration-canvas.component.html',
  styleUrl: './integration-canvas.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    FontAwesomeModule,
    FFlowModule,
    NgbDropdownModule,
    NgbTooltip,
    FlowRowAlerts,
    EditorPath,
    PathMenu,
    EditorName,
    ModeToggle,
    SaveShortcutDirective,
    IntegrationTestPanelComponent,
    IntegrationStatsPanelComponent,
    IntegrationInspectorPanelComponent,
  ],
  host: {
    '(document:keydown.escape)': 'onEscape($event)',
    '(document:keydown.delete)': 'onDeleteKey($event)',
    '(document:keydown.backspace)': 'onDeleteKey($event)',
    '(document:keydown)': 'onHistoryKey($event)',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class IntegrationCanvasComponent
  implements
    OnInit,
    OnChanges,
    OnDestroy,
    canvasRuntime.CanvasRuntimeHost,
    canvasAdd.CanvasAddHost,
    canvasActions.CanvasActionsHost,
    canvasSystems.CanvasSystemsHost
{
  readonly integrationService = inject(IntegrationService);
  readonly flowService = inject(FlowService);
  readonly flowsService = inject(IntegrationFlowsService);
  readonly apiService = inject(ApiService);
  readonly connectionService = inject(ConnectionService);
  readonly routeService = inject(RouteService);
  readonly schemas = inject(ComponentSchemas);
  readonly mapperService = inject(MapperService);
  readonly stepService = inject(StepService);
  readonly router = inject(Router);
  readonly modalService = inject(NgbModal);

  readonly id = input<string>();
  readonly view = input<string>();
  readonly tab = input<string>();
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));
  readonly testMode = computed(() => !this.isAdmin() || canvasView(this.view(), this.tab()).test);
  readonly statsTab = computed(() => canvasView(this.view(), this.tab()).stats);
  readonly testTabs = computed(() => (this.isAdmin() ? TEST_TABS : OPERATE_TABS));

  readonly integration = signal<IIntegration | undefined>(undefined);
  readonly path = computed<EditorPathPart[]>(() => [
    { label: 'Integrations', link: '/integrations', children: this.menus.integrations(this.integration()?.id) },
  ]);
  readonly flowsMenu = computed(() => {
    const id = this.integration()?.id;
    return id && this.isAdmin() ? this.menus.flows(id, 'this Integration') : undefined;
  });
  readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [control => (control.value.trim() ? null : { required: true })],
  });
  readonly nameSubmitted = signal(false);
  readonly nameChanged = computed(() => {
    const shown = this.integration();
    return !!shown && this.typedName().trim() !== (shown.name ?? '');
  });
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly notFound = signal(false);
  readonly statuses = signal<Map<number, RuntimeStatus>>(new Map());
  readonly alerts = signal<Map<number, number>>(new Map());
  readonly acting = signal<Map<number, FlowAction>>(new Map());
  readonly failures = signal<Map<number, FlowFailure>>(new Map());
  readonly restartNeeded = signal<Set<number>>(new Set());
  readonly restartTitle = 'This Flow changed while it was running. Stop and start it to apply the change.';
  readonly roleLabels: Record<FlowRole, string> = { source: 'Source', action: 'Action', sink: 'Sink' };
  readonly systemByRole = SYSTEM_BY_ROLE;

  readonly brokers = signal<IConnection[]>([]);
  readonly noBroker = computed(() => (this.brokers().length ? undefined : NO_BROKER));
  readonly integrationNames = signal<Map<number, string>>(new Map());
  readonly shownId = signal<number | undefined>(undefined);
  readonly handlers = signal<Record<number, IApiHandler>>({});
  readonly routes = signal<Map<number, string>>(new Map());
  readonly savedFlows = signal<IFlow[]>([]);
  readonly flows = signal<IFlow[]>(this.savedFlows());
  readonly flowsChanged = computed(() => this.flows() !== this.savedFlows());
  readonly savedPlacements = signal<ISystemPlacement[]>([]);
  readonly placements = signal<ISystemPlacement[]>([]);
  readonly systemsChanged = computed(() => systemsChanged(this.savedPlacements(), this.placements()));
  readonly allSystems = signal<Map<number, ISystem>>(new Map());
  readonly moves = signal<Map<number, NodePosition>>(new Map());
  readonly pinned = signal<Map<number, NodePosition>>(new Map());
  readonly unsaved = computed(() => this.canvasChanged() || this.nameChanged());
  readonly lostOnReload = computed(() => this.flowsChanged() || this.systemsChanged());
  readonly saving = signal(false);
  readonly history = new IntegrationHistory(() => this.historyVersion.update(version => version + 1));
  readonly saveError = signal<string | undefined>(undefined);
  readonly refusal = signal<{ reason: string; endpoint?: string } | undefined>(undefined);
  readonly copied = signal<string | undefined>(undefined);
  readonly renaming = signal<{ id: number; name: string } | undefined>(undefined);
  readonly storingName = signal(false);
  readonly storingMapper = signal(false);
  readonly editingNotes = signal<{ id: number; notes: string } | undefined>(undefined);
  readonly storingNotes = signal(false);
  readonly adding = signal(false);
  readonly storing = computed(() => this.saving() || this.storingName() || this.storingNotes() || this.storingMapper() || this.adding());
  readonly canUndo = computed(() => {
    this.historyVersion();
    return this.history.canUndo && !this.storing();
  });
  readonly canRedo = computed(() => {
    this.historyVersion();
    return this.history.canRedo && !this.storing();
  });
  readonly renameProblem = computed(() => canvasSystems.computeRenameProblem(this.renaming(), this.flows()));

  readonly graph = computed(() => {
    const id = this.shownId();
    return id === undefined ? undefined : loadIntegrationGraph(id, this.flows(), this.handlers(), this.placements(), this.routes());
  });
  readonly ownFlows = computed((): IntegrationFlowState[] | undefined => {
    this.pathRulesRead();
    return canvasRuntime.computeOwnFlows(
      this.shownId(),
      this.savedFlows(),
      this.statuses(),
      this.alerts(),
      this.handlers(),
      this.schemas.pathRule,
    );
  });
  readonly integrationSummary = computed(() => {
    const flows = this.ownFlows();
    return flows && { status: integrationStatus(flows), main: mainAction(flows), menu: menuActions(flows) };
  });
  readonly runProgress = signal<string | undefined>(undefined);
  readonly runMessage = signal<canvasRuntime.CanvasRunMessage | undefined>(undefined);
  readonly runBlocked = computed(() => (this.unsaved() || this.storing() ? 'Save first' : undefined));
  readonly runBusy = computed(() => !!this.runProgress() || this.acting().size > 0);

  readonly positions = computed(() => new Map([...this.layout(), ...this.pinned(), ...this.moves()]));
  readonly nodes = computed(() => {
    const graph = this.graph();
    return graph ? nodeViews(graph, this.positions(), this.drafts(), this.integrationNames(), !!this.integration()?.standalone) : [];
  });
  readonly channels = computed(() => {
    const graph = this.graph();
    return graph ? graph.channels.map((channel, i) => channelView(channel, graph, routeChannels(graph, this.positions())[i])) : [];
  });
  readonly systemPositions = computed(() => {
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
  readonly lineHalves = ['', '-top', '-bottom'];
  readonly warnings = computed(() => {
    const graph = this.graph();
    return graph ? warningsOf(graph, !!this.integration()?.standalone) : [];
  });
  readonly joinedConnectors = computed(() => new Set(this.channels().flatMap(channel => [channel.from, channel.to])));

  readonly flowStats = signal<Map<number, FlowStatsRead>>(new Map());
  readonly statsRows = computed(() => statsRows(this.nodes(), this.flowStats()));
  readonly statsLoading = computed(() => this.statsRows().some(row => !row.counts && !row.note));
  readonly testCounts = computed(
    () => new Map(this.statsRows().flatMap((row): [number, FlowCounts][] => (row.counts ? [[row.id, row.counts]] : []))),
  );

  readonly selectedId = signal<number | undefined>(undefined);
  readonly selected = computed(() => this.nodes().find(node => node.id === this.selectedId()));
  readonly selectedStats = computed((): SelectedFlowStats | undefined =>
    canvasRuntime.computeSelectedStats(this.selected(), this.statsTab(), this.graph(), this.flowStats()),
  );
  readonly testFlows = computed(() =>
    this.nodes()
      .filter(node => !node.foreign)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly testedFlow = computed((): TestedFlow | undefined => {
    const node = this.selected();
    return node && this.testMode() ? canvasRuntime.testedFlowOf(this, node) : undefined;
  });
  readonly testSources = computed((): TestedFlow[] =>
    this.testMode()
      ? this.nodes()
          .filter(node => !node.foreign && node.role === 'source')
          .sort((a, b) => a.name.localeCompare(b.name))
          .flatMap(node => canvasRuntime.testedFlowOf(this, node) ?? [])
      : [],
  );
  readonly selectedChannelKey = signal<string | undefined>(undefined);
  readonly selectedChannel = computed(() => this.channels().find(channel => channel.key === this.selectedChannelKey()));
  readonly selectedSystemId = signal<number | undefined>(undefined);
  readonly selectedSystem = computed(() => this.systems().find(system => system.id === this.selectedSystemId()));
  readonly selectedLineKey = signal<string | undefined>(undefined);
  readonly selectedLine = computed(() => this.systemLines().find(line => line.key === this.selectedLineKey()));
  readonly reverseRefusal = computed(() => {
    const shown = this.selectedLine();
    const result = shown && reverseSystemLine(this.placements(), shown.line, shown.flowName);
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  readonly deleteRefusal = computed(() => {
    const shown = this.selectedChannel();
    const result = shown?.fromRoute ? deleteChannel(this.flows(), this.handlers(), shown.channel, this.routes()) : undefined;
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  readonly flowDeleteRefusal = computed(() => {
    const shown = this.selected();
    const result = shown && canvasActions.checkFlowDelete(this, shown.id);
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  readonly deletedFlowIds = computed(() => canvasSystems.computeDeletedFlowIds(this.savedFlows(), this.flows(), this.shownId()));
  readonly alsoOn = computed(() =>
    (this.allSystems().get(this.selectedSystemId()!)?.integrations ?? []).filter(other => other.id !== this.shownId()),
  );
  readonly endMarker = EFMarkerType.END_ALL_STATES;
  readonly startMarker = EFMarkerType.START_ALL_STATES;

  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly zone = inject(NgZone);
  private readonly accountService = inject(AccountService);
  private readonly injector = inject(Injector);
  private readonly menus = pathMenus();
  private readonly typedName = toSignal(this.nameControl.valueChanges, { initialValue: '' });
  private readonly canvasChanged = computed(() => this.moves().size > 0 || this.flowsChanged() || this.systemsChanged());
  private readonly historyVersion = signal(0);
  private readonly pathRulesRead = signal(0);
  private readonly drafts = computed(() => {
    this.pathRulesRead();
    return canvasRuntime.computeDrafts(this.graph(), this.schemas.pathRule);
  });
  private readonly layout = computed(() => {
    const graph = this.graph();
    return graph ? layoutIntegrationGraph(graph) : new Map<number, NodePosition>();
  });

  @ViewChild(FFlowComponent) private flow?: FFlowComponent;
  @ViewChild(FCanvasComponent) private canvas?: FCanvasComponent;
  @ViewChild(FZoomDirective) private zoom?: FZoomDirective;
  @ViewChild('area') private area?: ElementRef<HTMLElement>;

  private pressedAt?: { x: number; y: number };
  private canvasPressedAt?: { x: number; y: number };
  private firstClicked?: number;
  private firstClickedSystem?: number;
  private loads?: Subscription;
  private statusReads?: Subscription;
  private alertsReads?: Subscription;
  private statsReads?: Subscription;
  private polls?: Subscription;
  private readonly left = new Subject<void>();
  private fitted = false;
  private viewMoved = false;
  private resizes?: ResizeObserver;

  constructor() {
    effect(() => {
      const flows = (this.graph()?.nodes ?? []).map(node => node.flow);
      untracked(() => this.schemas.loadFor(flows).subscribe(() => this.pathRulesRead.update(count => count + 1)));
    });
  }

  ngOnInit(): void {
    this.load();
    this.polls = interval(POLL_INTERVAL)
      .pipe(filter(() => !document.hidden))
      .subscribe(() => {
        this.readStatuses();
        if (this.testMode()) {
          this.readStats();
        }
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['id'] && !changes['id'].firstChange) {
      this.left.next();
      this.closePanel();
      this.flows.set(this.savedFlows());
      this.placements.set(this.savedPlacements());
      this.saveError.set(undefined);
      this.refusal.set(undefined);
      this.runMessage.set(undefined);
      this.moves.set(new Map());
      this.shownId.set(undefined);
      this.integration.set(undefined);
      this.fitted = false;
      this.load();
    }
    const view = changes['view'];
    const tab = changes['tab'];
    if ((view && !view.firstChange) || (tab && !tab.firstChange)) {
      this.viewChanged(canvasView(view ? view.previousValue : this.view(), tab ? tab.previousValue : this.tab()));
    }
  }

  ngOnDestroy(): void {
    this.loads?.unsubscribe();
    this.statusReads?.unsubscribe();
    this.alertsReads?.unsubscribe();
    this.statsReads?.unsubscribe();
    this.polls?.unsubscribe();
    this.resizes?.disconnect();
  }

  load(): void {
    this.history.clear();
    this.loads?.unsubscribe();
    this.loads = this.read().subscribe(() => this.pinned.set(new Map()));
  }

  read(): Observable<void> {
    return canvasRuntime.readCanvasData(this);
  }

  readStatuses(): void {
    this.statusReads?.unsubscribe();
    this.alertsReads?.unsubscribe();
    const { alertsReads, statusReads } = canvasRuntime.readCanvasStatuses(this);
    this.alertsReads = alertsReads;
    this.statusReads = statusReads;
  }

  readStats(): void {
    this.statsReads?.unsubscribe();
    this.statsReads = canvasRuntime.readCanvasStats(this);
  }

  refresh(): Promise<void> {
    return canvasSystems.refreshCanvas(this);
  }

  act(id: number, action: FlowAction, then?: () => void): void {
    canvasRuntime.actOnCanvasFlow(this, id, action, then);
  }

  runIntegration(action: IntegrationAction, then?: () => void): void {
    canvasRuntime.runCanvasIntegration(this, action, then);
  }

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }

  openAlerts(node: NodeView): void {
    const editorType = this.flows().find(flow => flow.id === node.id)?.editorType;
    FlowAlertsDrawerComponent.open(this.offcanvas, { id: node.id, name: node.name, editorType }, () => {
      canvasRuntime.setFlowAlerts(this, { id: node.id, total: 0 });
      this.failures.update(all => canvasRuntime.withoutKey(all, node.id));
      if (this.statuses().get(node.id) === 'inactiveError') {
        canvasRuntime.setFlowStatus(this, node.id, 'inactive');
      }
    });
  }

  onPress(event: PointerEvent): void {
    this.pressedAt = { x: event.clientX, y: event.clientY };
  }

  onClick(event: MouseEvent, id: number, card: HTMLElement): void {
    const clicked = this.isClick(event);
    if (clicked) {
      this.select(id, card);
    }
    if (event.detail <= 1) {
      this.firstClicked = clicked ? id : undefined;
    }
  }

  onSystemClick(event: MouseEvent, id: number, card: HTMLElement): void {
    const clicked = this.isClick(event);
    if (clicked) {
      this.selectSystem(id, card);
    }
    if (event.detail <= 1) {
      this.firstClickedSystem = clicked ? id : undefined;
    }
  }

  onCanvasPress(event: PointerEvent): void {
    this.canvasPressedAt = { x: event.clientX, y: event.clientY };
  }

  onBodyClick(event: MouseEvent): void {
    if (event.detail > 1) {
      return;
    }
    const target = event.target as Element;
    if (!target.closest('.integration-node')) {
      this.firstClicked = undefined;
    }
    if (!target.closest('.integration-system')) {
      this.firstClickedSystem = undefined;
    }
    const pressed = this.canvasPressedAt;
    this.canvasPressedAt = undefined;
    const onEmptyCanvas =
      !!target.closest('.integration-canvas') && !target.closest('.integration-node, .integration-system, f-connection');
    if (this.testMode() && onEmptyCanvas && stayedPut(event, pressed)) {
      this.closePanel();
    }
  }

  onDoubleClick(): void {
    canvasSystems.handleDoubleClickOnCanvas(this, this.firstClicked, this.firstClickedSystem);
  }

  select(id: number, card?: HTMLElement): void {
    this.closePanel();
    this.selectedId.set(id);
    if (this.testMode() && this.nodes().find(node => node.id === id)?.foreign && !this.flowStats().has(id)) {
      this.readStats();
    }
    afterNextRender(
      {
        read: () => this.reveal(`flow-${id}`, card ?? this.area?.nativeElement.querySelector<HTMLElement>(`[data-f-node-id="flow-${id}"]`)),
      },
      { injector: this.injector },
    );
  }

  selectSystem(id: number, card: HTMLElement): void {
    if (this.testMode()) {
      return;
    }
    this.closePanel();
    this.selectedSystemId.set(id);
    afterNextRender({ read: () => this.reveal(`system-${id}`, card) }, { injector: this.injector });
  }

  revealSystem(nodeId: string): void {
    afterNextRender(
      { read: () => this.reveal(nodeId, this.area?.nativeElement.querySelector<HTMLElement>(`[data-f-node-id="${nodeId}"]`), false) },
      { injector: this.injector },
    );
  }

  onEscape(event: Event): void {
    if (!document.querySelector('.dropdown-menu.show') && !(this.testMode() && isTypingTarget(event.target))) {
      this.closePanel();
    }
  }

  closePanel(): void {
    this.renaming.set(undefined);
    this.editingNotes.set(undefined);
    this.selectedId.set(undefined);
    this.selectedChannelKey.set(undefined);
    this.selectedSystemId.set(undefined);
    this.selectedLineKey.set(undefined);
  }

  selectChannel(key: string): void {
    if (!this.testMode()) {
      this.closePanel();
      this.selectedChannelKey.set(key);
    }
  }

  selectLine(key: string): void {
    if (!this.testMode()) {
      this.closePanel();
      this.selectedLineKey.set(key);
    }
  }

  onSelectionChange({ connectionIds }: FSelectionChangeEvent): void {
    this.zone.run(() => canvasSystems.selectConnectionById(this, connectionIds));
    if (connectionIds.length) {
      this.flow?.clearSelection();
    }
  }

  onDeleteKey(event: Event): void {
    canvasSystems.handleDeleteKeyOnCanvas(this, event);
  }

  deleteSelectedFlow(): void {
    canvasActions.deleteSelectedFlowOnCanvas(this);
  }

  deleteSelectedLine(): void {
    canvasSystems.deleteSelectedLineOnCanvas(this);
  }

  reverseSelectedLine(): void {
    canvasSystems.reverseSelectedLineOnCanvas(this);
  }

  deleteSelectedChannel(): Promise<void> {
    return canvasActions.deleteSelectedChannelOnCanvas(this);
  }

  chooseKind(node: NodeView, kind: SwitchableKind): Promise<void> {
    return canvasActions.chooseKindOnCanvas(this, node, kind);
  }

  renameTopic(node: NodeView): Promise<void> {
    return canvasActions.renameTopicOnCanvas(this, node);
  }

  startRename(node: NodeView): void {
    if (!node.foreign && !this.saving()) {
      this.renaming.set({ id: node.id, name: node.name });
    }
  }

  onRenameChange(name: string): void {
    this.renaming.update(renaming => renaming && { ...renaming, name });
  }

  cancelRename(): void {
    this.renaming.set(undefined);
  }

  renameFlow(): void {
    canvasActions.renameFlowOnCanvas(this);
  }

  startNotes(node: NodeView): void {
    if (!node.foreign && !this.saving()) {
      this.editingNotes.set({ id: node.id, notes: this.flows().find(flow => flow.id === node.id)?.notes ?? '' });
    }
  }

  onNotesChange(notes: string): void {
    this.editingNotes.update(editing => editing && { ...editing, notes });
  }

  cancelNotes(): void {
    this.editingNotes.set(undefined);
  }

  storeNotes(): void {
    canvasActions.storeNotesOnCanvas(this);
  }

  createMapper(node: NodeView): Promise<void> {
    return canvasActions.createMapperOnCanvas(this, node);
  }

  openEditor(node: NodeView): void {
    this.router.navigate(['/flow/editor', node.id], { queryParams: node.editorQuery });
  }

  openTest(id: number): void {
    const node = this.nodes().find(shown => shown.id === id);
    if (node) {
      this.router.navigate(['/flow/editor', id], { queryParams: testModeQuery(node.editorQuery, this.statsTab() ? 'stats' : undefined) });
    }
  }

  setMode(mode: EditorMode): void {
    if ((mode === 'test') === this.testMode()) {
      return;
    }
    if (mode === 'test' && this.unsaved()) {
      firstValueFrom(this.saveRequest()).then(
        () => this.showView('test'),
        () => undefined,
      );
      return;
    }
    this.showView(mode === 'test' ? 'test' : undefined);
  }

  setTab(tab: TestTab): void {
    if ((tab === 'stats') !== this.statsTab()) {
      this.showView('test', tab === 'stats' ? 'stats' : undefined);
    }
  }

  openNewFlow(): void {
    void canvasAdd.addFlowOnCanvas(this);
  }

  addAfter(node: NodeView, connector: ConnectorView): void {
    void canvasAdd.addFlowOnCanvas(this, { side: 'after', node, wayOutId: connector.wayOutId! });
  }

  addBefore(node: NodeView): void {
    void canvasAdd.addFlowOnCanvas(this, { side: 'before', node });
  }

  addsAfter(node: NodeView, connector: ConnectorView): boolean {
    return !node.foreign && !node.route && connector.answersRequest !== 'refused';
  }

  addsBefore(node: NodeView): boolean {
    return !node.foreign && !node.route && !node.handler;
  }

  openMoveFlowHere(): void {
    const dialog = this.modalService.open(MoveFlowHereDialogComponent, { backdrop: 'static', ariaLabelledBy: 'move-flow-here-title' });
    dialog.componentInstance.integration = this.integration();
    dialog.result.then(
      () => this.load(),
      () => undefined,
    );
  }

  openNewSystem(): Promise<void> {
    return canvasSystems.openNewSystemOnCanvas(this);
  }

  openPlaceSystem(): Promise<void> {
    return canvasSystems.openPlaceSystemOnCanvas(this);
  }

  attachSystem(node: NodeView): Promise<void> {
    return canvasSystems.attachSystemOnCanvas(this, node);
  }

  editSystem(shown: SystemView): Promise<void> {
    return canvasSystems.editSystemOnCanvas(this, shown);
  }

  removeSystem(id: number): void {
    canvasSystems.removeSystemOnCanvas(this, id);
  }

  onMoveNodes(event: FMoveNodesEvent): void {
    canvasSystems.handleMoveNodesOnCanvas(this, event);
  }

  onCreateConnection(event: FCreateConnectionEvent): void {
    this.zone.run(() => void canvasSystems.handleDrawConnection(this, event));
  }

  drawChannelOf(draw: ChannelDraw): Promise<boolean> {
    return canvasAdd.drawChannelOnCanvas(this, draw);
  }

  undo(): void {
    if (!this.storing()) {
      this.restore(this.history.undo(this.canvasState()));
    }
  }

  redo(): void {
    if (!this.storing()) {
      this.restore(this.history.redo(this.canvasState()));
    }
  }

  onHistoryKey(event: Event): void {
    canvasSystems.handleHistoryKeyOnCanvas(this, event);
  }

  copy(endpoint: string): void {
    navigator.clipboard.writeText(endpoint).then(
      () => {
        this.copied.set(endpoint);
        setTimeout(() => this.copied.update(shown => (shown === endpoint ? undefined : shown)), COPIED_FOR);
      },
      () => undefined,
    );
  }

  nameInvalid(): boolean {
    return this.nameControl.invalid && (this.nameControl.dirty || this.nameSubmitted());
  }

  save(): void {
    if (!this.unsaved()) {
      return;
    }
    this.saveRequest().subscribe({ error: () => undefined });
  }

  saveRequest(): Observable<void> {
    if (this.storing()) {
      return EMPTY;
    }
    if (this.nameControl.invalid) {
      this.nameSubmitted.set(true);
      return throwError(() => new Error('Name the Integration to save it.'));
    }
    const canvas = this.canvasChanged() || !this.nameChanged() ? canvasSystems.buildCanvasSaveRequest(this) : of(undefined);
    this.saving.set(true);
    return canvas.pipe(
      switchMap(() => (this.nameChanged() ? canvasSystems.buildNameSaveRequest(this) : of(undefined))),
      takeUntil(this.left),
      finalize(() => this.saving.set(false)),
    );
  }

  saveToLeave(): Promise<boolean> {
    if (this.storing()) {
      this.refusal.set({ reason: 'The changes are still being saved. Try again once they are.' });
      return Promise.resolve(false);
    }
    return firstValueFrom(this.saveRequest()).then(
      () => true,
      () => false,
    );
  }

  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.unsaved()) {
      event.preventDefault();
    }
  }

  canDeactivate(target?: string): Promise<boolean> {
    return canvasSystems.canDeactivateCanvas(this, target);
  }

  onFullRendered(): void {
    if (!this.fitted) {
      this.fitted = true;
      this.fit();
      this.resizes?.disconnect();
      this.resizes = new ResizeObserver(() => this.fitUnlessMoved());
      if (this.area) {
        this.resizes.observe(this.area.nativeElement);
      }
    }
  }

  onViewMoved(): void {
    this.viewMoved = true;
  }

  fit(): void {
    this.viewMoved = false;
    this.canvas?.fitToScreen({ x: FIT_PADDING, y: FIT_PADDING }, false, false, 1);
  }

  fitUnlessMoved(): void {
    if (!this.viewMoved) {
      afterNextRender(
        {
          read: () => {
            if (!this.viewMoved) {
              this.fit();
            }
          },
        },
        { injector: this.injector },
      );
    }
  }

  zoomIn(): void {
    this.zoom?.zoomIn();
  }

  zoomOut(): void {
    this.zoom?.zoomOut();
  }

  canvasState(): CanvasState {
    return { flows: this.flows(), placements: this.placements(), moves: this.moves(), pinned: this.pinned() };
  }

  edited(result: ChannelEditResult): void {
    if (result.outcome === 'done') {
      this.recorded(() => {
        this.pinned.set(this.positions());
        this.flows.set(result.flows);
      });
    } else if (result.outcome === 'refused') {
      const { reason, endpoint } = result;
      this.refusal.set(endpoint ? { reason, endpoint } : { reason });
    }
  }

  recorded(edit: () => void): void {
    this.history.begin(this.canvasState());
    try {
      edit();
    } finally {
      this.history.end(this.canvasState());
    }
  }

  requestFailed(integrationId: number | undefined, reason: string): void {
    if (this.shownId() === integrationId) {
      this.refusal.set({ reason });
    }
  }

  visibleCentre(): NodePosition | undefined {
    const area = this.area?.nativeElement.getBoundingClientRect();
    const middle = area && this.flow?.getPositionInFlow({ x: area.left + area.width / 2, y: area.top + area.height / 2 });
    if (!middle || !Number.isFinite(middle.x) || !Number.isFinite(middle.y)) {
      return undefined;
    }
    return { x: Math.round(middle.x - FLOW_CARD_SIZE.width / 2), y: Math.round(middle.y - FLOW_CARD_SIZE.height / 2) };
  }

  private viewChanged(before: { test: boolean; stats: boolean }): void {
    if (!this.isAdmin()) {
      return;
    }
    if (before.test !== this.testMode()) {
      this.closePanel();
      if (this.testMode()) {
        afterNextRender({ read: () => this.fit() }, { injector: this.injector });
      }
    }
    if (this.testMode() && !before.test) {
      this.flowStats.set(new Map());
      this.readStats();
    } else if (!this.testMode()) {
      this.statsReads?.unsubscribe();
    }
  }

  private isClick(event: MouseEvent): boolean {
    const pressed = this.pressedAt;
    this.pressedAt = undefined;
    return stayedPut(event, pressed);
  }

  private reveal(nodeId: string, card: HTMLElement | null | undefined, animated = true): void {
    const area = this.area?.nativeElement.getBoundingClientRect();
    const box = card?.getBoundingClientRect();
    if (area && box && (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom)) {
      this.canvas?.centerGroupOrNode(nodeId, animated, false);
    }
  }

  private restore(state: CanvasState | undefined): void {
    if (state) {
      this.flows.set(state.flows);
      this.placements.set(state.placements);
      this.moves.set(state.moves);
      this.pinned.set(state.pinned);
      this.refusal.set(undefined);
    }
  }

  private showView(view?: 'test', tab?: 'stats'): void {
    void this.router.navigate([], { queryParams: { view: view ?? null, tab: tab ?? null }, queryParamsHandling: 'merge' });
  }
}

function stayedPut(event: MouseEvent, pressed: { x: number; y: number } | undefined): boolean {
  return !pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= CLICK_SLACK;
}

function canvasView(view: string | undefined, tab: string | undefined): { test: boolean; stats: boolean } {
  const stats = view === 'stats' || (view === 'test' && tab === 'stats');
  return { test: stats || view === 'test', stats };
}
