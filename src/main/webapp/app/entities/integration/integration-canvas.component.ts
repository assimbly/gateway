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
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Params, Router, RouterLink } from '@angular/router';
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
  takeUntil,
  tap,
  throwError,
} from 'rxjs';

import { createEmptyMapping, generateDataSonnet } from '@assimbly/mapper-core';

import { AccountService } from 'app/core/auth';
import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler, basePathOf } from 'app/entities/api/api.model';
import { ConnectionService } from 'app/entities/connection/connection.service';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { pathMenus } from 'app/entities/flow/flow-path';
import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { MapperService } from 'app/entities/mapper/mapper.service';
import {
  FlowAction,
  FlowFailure,
  FlowStatusView,
  RuntimeStatus,
  failureOfError,
  flowEventOf,
  flowFailureOf,
  flowStatusView,
  polledStatus,
  runtimeStatusOf,
  sourceStepOf,
} from 'app/entities/flow/flow-status';
import { ComponentSchemas } from 'app/entities/flow/component-schemas.service';
import { isDraft, loadFlowGraph, opensOnCanvas, problems } from 'app/entities/flow/designer/flow-graph';
import { FlowAlertsDrawerComponent } from 'app/entities/flow/flow-alerts-drawer.component';
import { FlowRowAlerts } from 'app/entities/flow/flow-row-alerts.component';
import { FlowStatsSections } from 'app/entities/flow/flow-stats-sections.component';
import { ReceivingChannel, roleFlow } from 'app/entities/flow/templates/role-flow';
import { RouteService } from 'app/entities/route/route.service';
import { StepService } from 'app/entities/step/step.service';
import EditorName from 'app/shared/editor/editor-name';
import EditorPath, { EditorPathPart } from 'app/shared/editor/editor-path';
import PathMenu from 'app/shared/editor/path-menu';
import ModeToggle, { EditorMode } from 'app/shared/editor/mode-toggle';
import { isRunShortcut, isTypingTarget } from 'app/shared/keyboard/keyboard';
import { SaveShortcutDirective } from 'app/shared/keyboard/save-shortcut.directive';
import { IConnection } from 'app/shared/model/connection.model';
import { FLOW_ROLES, FlowRole, IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import { IRoute } from 'app/shared/model/route.model';
import { OverflowActionDirective, PrimaryActionDirective, RowActions } from 'app/shared/table';
import { IntegrationService } from './integration.service';
import { opensAnEditor } from './integration.route';
import { AddFlowChoice, AddFlowSetup, addAFlow } from './add-flow-dialog.component';
import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { IntegrationAction, mainAction, menuActions, outcomeMessage, progressLabel } from './integration-actions';
import { integrationStatus } from './integration-status';
import { MoveFlowHereDialogComponent } from './move-flow-here-dialog.component';
import { placeASystem } from './place-system-dialog.component';
import { isWebsite, openSystemDialog } from './system-dialog.component';
import {
  FLOW_CARD_SIZE,
  NodePosition,
  layoutIntegrationGraph,
  layoutSystems,
  loadIntegrationGraph,
  nameOf,
  newFlowPosition,
  routeChannels,
  routeSystemLines,
  shiftedDownstream,
  systemSpotBeside,
} from './integration-graph';
import {
  CHANNEL_KIND_HINTS,
  ChannelDraw,
  ChannelEditResult,
  KindChange,
  NO_BROKER,
  SwitchableKind,
  SystemLineEditResult,
  brokersOf,
  changeKind,
  deleteChannel,
  deleteFlow,
  deleteSystemLine,
  drawChannel,
  drawSystemLine,
  movableSenders,
  moveChannelsInto,
  reverseSystemLine,
  systemToPlace,
  topicsInUse,
} from './integration-edit';
import { xmlByRoute } from './integration-route';
import { chooseBroker } from './broker-choice-dialog.component';
import { askTopicName } from './topic-name-dialog.component';
import {
  ChangedFlow,
  PlacementToSave,
  RoleToSave,
  changedFlowsToSave,
  rolesToSave,
  systemsChanged,
  systemsToSave,
} from './integration-save';
import {
  ConnectorView,
  FlowStatsRead,
  NodeView,
  SYSTEM_BY_ROLE,
  SystemView,
  channelView,
  droppedSystemLine,
  flowLinesConnectorId,
  flowStatsPanel,
  mapperStepWithoutMapper,
  nodeViews,
  saveRefusal,
  statsRows,
  systemLineViews,
  systemViews,
  testModeQuery,
  touchesSystem,
  warningsOf,
  withPlace,
  withRole,
} from './integration-canvas-view';
import { CanvasState, IntegrationHistory } from './integration-history';
import { FlowCounts, IntegrationTestPanelComponent, TestedFlow } from './integration-test-panel.component';

/** Every Flow of the Gateway at once, as the Flows list reads them: a Channel may lead to a Flow of any Integration. */
const ALL_FLOWS = 1000;
const POLL_INTERVAL = 10000;

/** Space in pixels kept around the picture when it is fitted into view. */
const FIT_PADDING = 40;

/** How far in pixels the pointer may move between press and release for it to still be a click on a Flow, not a pan. */
const CLICK_SLACK = 4;

/** How long in milliseconds a Copy button says Copied. */
const COPIED_FOR = 2000;

/** Where a + on a Flow's card adds a Flow: after one of its ways out, to receive from it, or before it, to send to it. */
type AddedFrom = { side: 'after'; node: NodeView; wayOutId: number } | { side: 'before'; node: NodeView };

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

/** The panel's Flow status while an action on the Flow runs. */
const DOING: Record<FlowAction, string> = {
  start: 'Starting…',
  resume: 'Resuming…',
  stop: 'Stopping…',
  pause: 'Pausing…',
  restart: 'Restarting…',
};

/** The tabs of Test, as the Flow editor's Test has tabs: the Tester first. */
const TEST_TABS = [
  { id: 'tester', label: 'Tester', icon: 'flask' },
  { id: 'stats', label: 'Stats', icon: 'chart-bar' },
] as const;
type TestTab = (typeof TEST_TABS)[number]['id'];
/** The same tabs for a user without the Admin role, whose Tester tests nothing: it lists the Flows and starts and stops them. */
const OPERATE_TABS = [{ id: 'tester', label: 'Flows', icon: 'exchange-alt' }, TEST_TABS[1]] as const;

/**
 * Integrations → one Integration: its Flows as nodes and the Channels between them. The user drags the Flows of this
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
    FlowStatsSections,
    FlowRowAlerts,
    RowActions,
    PrimaryActionDirective,
    OverflowActionDirective,
    EditorPath,
    PathMenu,
    EditorName,
    ModeToggle,
    SaveShortcutDirective,
    IntegrationTestPanelComponent,
  ],
  host: {
    '(document:keydown.escape)': 'onEscape($event)',
    '(document:keydown.delete)': 'onDeleteKey($event)',
    '(document:keydown.backspace)': 'onDeleteKey($event)',
    '(document:keydown)': 'onHistoryKey($event)',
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
  private readonly schemas = inject(ComponentSchemas);
  private readonly mapperService = inject(MapperService);
  private readonly stepService = inject(StepService);
  private readonly router = inject(Router);
  private readonly modalService = inject(NgbModal);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly zone = inject(NgZone);
  private readonly accountService = inject(AccountService);
  private readonly menus = pathMenus();

  /**
   * A user without the Admin role may view and operate an Integration, not design or test it: they always get the
   * read-only canvas of Test, with a Tester that only starts and stops, and nothing that opens an editor.
   */
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));

  /** The Integration's id, from the route. */
  readonly id = input<string>();
  /** The `view` query parameter: `test` shows Test, anything else Design. */
  readonly view = input<string>();
  /** The `tab` query parameter in Test: `stats` shows the Stats tab, anything else the Tester. */
  readonly tab = input<string>();
  /** Test: the same canvas, read-only, with the Tester or the Stats in its sidebar. */
  readonly testMode = computed(() => !this.isAdmin() || canvasView(this.view(), this.tab()).test);
  /** Test's Stats tab: the stats of every Flow of this Integration, or of the selected one, in the sidebar. */
  readonly statsTab = computed(() => canvasView(this.view(), this.tab()).stats);
  readonly testTabs = computed(() => (this.isAdmin() ? TEST_TABS : OPERATE_TABS));
  /**
   * The stats of the Flows of this Integration, and of a selected Flow of another, by Flow id, read only in Test, where
   * the Stats tab and the Tester's Flows show them; a Flow is missing until read.
   */
  private readonly flowStats = signal<Map<number, FlowStatsRead>>(new Map());
  readonly statsRows = computed(() => statsRows(this.nodes(), this.flowStats()));
  readonly statsLoading = computed(() => this.statsRows().some(row => !row.counts && !row.note));
  /** The counts of each Flow of this Integration that runs, which the Tester's Flows show; never on the cards. */
  readonly testCounts = computed(
    () => new Map(this.statsRows().flatMap((row): [number, FlowCounts][] => (row.counts ? [[row.id, row.counts]] : []))),
  );

  readonly integration = signal<IIntegration | undefined>(undefined);
  /** Integrations / before the Integration's name, as the editors show their path, with a menu of every Integration. */
  readonly path = computed<EditorPathPart[]>(() => [
    { label: 'Integrations', link: '/integrations', children: this.menus.integrations(this.integration()?.id) },
  ]);
  /** The Flows after the Integration's name, a level down; only for an Admin, as only an Admin opens the Flow editor. */
  readonly flowsMenu = computed(() => {
    const id = this.integration()?.id;
    return id && this.isAdmin() ? this.menus.flows(id, 'this Integration') : undefined;
  });
  /** The Integration's name, which Save stores with the canvas. Spaces alone are no name. */
  readonly nameControl = new FormControl('', {
    nonNullable: true,
    validators: [control => (control.value.trim() ? null : { required: true })],
  });
  /** The typed name as a signal, so a changed name counts as unsaved. */
  private readonly typedName = toSignal(this.nameControl.valueChanges, { initialValue: '' });
  /** A save was tried, so a missing name says so even if the field was never typed in. */
  readonly nameSubmitted = signal(false);
  readonly nameChanged = computed(() => {
    const shown = this.integration();
    return !!shown && this.typedName().trim() !== (shown.name ?? '');
  });
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly notFound = signal(false);
  /** The Flow status of each drawn Flow, by Flow id; a Flow is missing until its status has arrived. */
  readonly statuses = signal<Map<number, RuntimeStatus>>(new Map());
  /** The number of Alerts of each Flow of this Integration, by Flow id; a Flow is missing until its number has arrived. */
  readonly alerts = signal<Map<number, number>>(new Map());
  /** The action running on a Flow from the Tester, by Flow id, until its answer arrives. */
  readonly acting = signal<Map<number, FlowAction>>(new Map());
  /** Why the last action on a Flow failed, by Flow id; it stays until the next action on that Flow. */
  readonly failures = signal<Map<number, FlowFailure>>(new Map());
  /** Flows a save changed while they ran, until this page sees them stopped; a reload forgets them. */
  readonly restartNeeded = signal<Set<number>>(new Set());
  readonly restartTitle = 'This Flow changed while it was running. Stop and start it to apply the change.';
  readonly switchableKinds: SwitchableKind[] = ['Sync', 'Async', 'Queue', 'Topic'];
  readonly kindHints = CHANNEL_KIND_HINTS;
  readonly roles = FLOW_ROLES;
  readonly roleLabels: Record<FlowRole, string> = { source: 'Source', action: 'Action', sink: 'Sink' };
  readonly suggestedRoleTitle = 'Suggested from its Channels; pick a role to keep it';
  readonly systemByRole = SYSTEM_BY_ROLE;
  readonly doing = DOING;

  /** The Connections a Queue or Topic Channel can go over, read with the Flows. */
  private readonly brokers = signal<IConnection[]>([]);
  /** Why Queue and Topic can't be chosen; unset while the Gateway has a Broker to use. */
  readonly noBroker = computed(() => (this.brokers().length ? undefined : NO_BROKER));

  private readonly integrationNames = signal<Map<number, string>>(new Map());

  /** The id of the Integration read last; unset until it has been read. */
  private readonly shownId = signal<number | undefined>(undefined);
  private readonly handlers = signal<Record<number, IApiHandler>>({});
  /** The XML of every Route of the Gateway by Route id, where the canvas reads a Camel route Flow's Channels from. */
  private readonly routes = signal<Map<number, string>>(new Map());
  /** Every Flow of the Gateway as it was read or saved last. */
  private readonly savedFlows = signal<IFlow[]>([]);
  /** The same Flows with the Channel changes since: each Flow a change touched is a new object. */
  private readonly flows = signal<IFlow[]>(this.savedFlows());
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
  /** The roles the user chose for Flows of this Integration since the last save, by Flow id. */
  private readonly chosenRoles = signal<Map<number, FlowRole>>(new Map());
  private readonly rolesChanged = computed(() => rolesToSave(this.savedFlows(), this.chosenRoles()).length > 0);
  private readonly canvasChanged = computed(
    () => this.moves().size > 0 || this.rolesChanged() || this.flowsChanged() || this.systemsChanged(),
  );
  readonly unsaved = computed(() => this.canvasChanged() || this.nameChanged());
  /** Changes that reading everything again would lose; moved Flows and chosen roles survive it. */
  readonly lostOnReload = computed(() => this.flowsChanged() || this.systemsChanged());
  readonly saving = signal(false);
  /** Undo and redo of the edits that wait for Save; the version tells `canUndo` and `canRedo` when what they can do changes. */
  private readonly historyVersion = signal(0);
  private readonly history = new IntegrationHistory(() => this.historyVersion.update(version => version + 1));
  readonly saveError = signal<string | undefined>(undefined);
  /**
   * Why the last Channel change was refused, with the Endpoint to put in a Camel route when the route has to change
   * instead; it goes with the next edit or a Refresh.
   */
  readonly refusal = signal<{ reason: string; endpoint?: string } | undefined>(undefined);
  /** The Endpoint whose Copy button was clicked last, for a moment, so the button can say it was copied. */
  readonly copied = signal<string | undefined>(undefined);
  /** The Flow whose name is being changed in its side panel, with the name typed so far; unset while none is. */
  readonly renaming = signal<{ id: number; name: string } | undefined>(undefined);
  /** While a Flow's new name is being stored. */
  readonly storingName = signal(false);
  /** While a new Mapper is being created and attached to a Mapper Flow's Mapper Step. */
  readonly storingMapper = signal(false);
  /** The Flow whose notes are being edited in its side panel, with the text typed so far; unset while none is. */
  readonly editingNotes = signal<{ id: number; notes: string } | undefined>(undefined);
  /** While a Flow's notes are being stored. */
  readonly storingNotes = signal(false);
  /** While a new Flow is being created; a save meanwhile would mark the Channel drawn to it afterwards as saved without sending it. */
  readonly adding = signal(false);
  /** A save, a rename, new notes, an attached Mapper or a new Flow store Flows as they are, so undo, redo and the others wait for them. */
  readonly storing = computed(() => this.saving() || this.storingName() || this.storingNotes() || this.storingMapper() || this.adding());
  readonly canUndo = computed(() => {
    this.historyVersion();
    return this.history.canUndo && !this.storing();
  });
  readonly canRedo = computed(() => {
    this.historyVersion();
    return this.history.canRedo && !this.storing();
  });
  /** Why the typed name can't be the Flow's, as the Add a Flow dialog says it: no Flow of the Gateway has it in any case. */
  readonly renameProblem = computed(() => {
    const renaming = this.renaming();
    if (!renaming) {
      return undefined;
    }
    const name = renaming.name.trim();
    if (!name) {
      return 'Give the Flow a name.';
    }
    const taken = this.flows().some(other => other.id !== renaming.id && other.name?.trim().toLowerCase() === name.toLowerCase());
    return taken ? `There is a Flow named ${name} already.` : undefined;
  });

  /**
   * The Flows with the roles chosen since the last save. Kept apart from `flows`, which only Channel changes touch, so
   * a Flow that only got a role isn't saved as a changed Flow.
   */
  private readonly shownFlows = computed(() => {
    const chosen = this.chosenRoles();
    return chosen.size ? this.flows().map(flow => (chosen.has(flow.id!) ? { ...flow, type: chosen.get(flow.id!) } : flow)) : this.flows();
  });
  readonly graph = computed(() => {
    const id = this.shownId();
    return id === undefined ? undefined : loadIntegrationGraph(id, this.shownFlows(), this.handlers(), this.placements(), this.routes());
  });
  /** Goes up when path rules were read: they aren't a signal, and whether a Flow is a Draft depends on them. */
  private readonly pathRulesRead = signal(0);
  private readonly drafts = computed(() => {
    this.pathRulesRead();
    return new Set(
      (this.graph()?.nodes ?? [])
        .filter(node => opensOnCanvas(node.flow.editorType) && isDraft(loadFlowGraph(node.flow, node.handler), this.schemas.pathRule))
        .map(node => node.flow.id!),
    );
  });
  /**
   * The Flows of this Integration as read or saved last, never the faded Flows of others: the runtime runs what was
   * saved, so the Integration status and its actions go by them. Unset until every Flow status has arrived; a Flow's
   * Alerts count as none until they have, as neither the status nor an action needs them.
   */
  private readonly ownFlows = computed((): IntegrationFlowState[] | undefined => {
    this.pathRulesRead();
    const id = this.shownId();
    const statuses = this.statuses();
    const alerts = this.alerts();
    const handlers = this.handlers();
    const own = this.savedFlows().filter(flow => flow.integrationId === id);
    if (id === undefined || own.some(flow => !statuses.has(flow.id!))) {
      return undefined;
    }
    return own.map(design => {
      const handler = handlers[design.id!];
      const draft = opensOnCanvas(design.editorType) && isDraft(loadFlowGraph(design, handler), this.schemas.pathRule);
      return {
        id: design.id!,
        name: design.name,
        status: statuses.get(design.id!)!,
        draft,
        alerts: alerts.get(design.id!) ?? 0,
        design,
        handler,
      };
    });
  });
  /** The Integration status and its actions, as its tile shows them. */
  readonly integrationSummary = computed(() => {
    const flows = this.ownFlows();
    return flows && { status: integrationStatus(flows), main: mainAction(flows), menu: menuActions(flows) };
  });
  /** The progress of the action that runs on the whole Integration, such as `Starting… 1 of 3`. */
  readonly runProgress = signal<string | undefined>(undefined);
  /**
   * What the last action on the whole Integration did, and each Flow it failed on with why, linked to its editor; it
   * stays until it is closed.
   */
  readonly runMessage = signal<
    { text: string; failed: boolean; flows: { id: number; name?: string; reason: string; query?: Params }[] } | undefined
  >(undefined);
  /** The runtime runs the Flows as saved, so an action waits until the canvas shows what it would run. */
  readonly runBlocked = computed(() => (this.unsaved() || this.storing() ? 'Save first' : undefined));
  /** An action on the whole Integration and one on a single Flow from the Tester don't run at the same time. */
  readonly runBusy = computed(() => !!this.runProgress() || this.acting().size > 0);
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
    return graph ? nodeViews(graph, this.positions(), this.drafts(), this.integrationNames(), !!this.integration()?.standalone) : [];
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
    return graph ? warningsOf(graph, !!this.integration()?.standalone) : [];
  });
  /** The connectors a Channel leaves from or arrives at: a + there would lie on its line, so it shows only on the card in use. */
  readonly joinedConnectors = computed(() => new Set(this.channels().flatMap(channel => [channel.from, channel.to])));

  /** The Flow whose side panel is open. Its panel closes by itself when a Refresh no longer draws it. */
  readonly selectedId = signal<number | undefined>(undefined);
  readonly selected = computed(() => this.nodes().find(node => node.id === this.selectedId()));
  /** The stats of the Flow selected on the Stats tab, as the stats popover of the Flows list shows them. */
  readonly selectedStats = computed(() => {
    const node = this.selected();
    if (!node || !this.statsTab()) {
      return undefined;
    }
    const editorType = this.graph()?.nodes.find(shown => shown.flow.id === node.id)?.flow.editorType;
    return {
      node,
      ...flowStatsPanel(this.flowStats().get(node.id)),
      detailsLink: opensOnCanvas(editorType) ? ['/flow', node.id, 'stats'] : undefined,
      testQuery: testModeQuery(node.editorQuery, 'stats'),
    };
  });
  /** The Flows of this Integration by name, which the Tester lists. */
  readonly testFlows = computed(() =>
    this.nodes()
      .filter(node => !node.foreign)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  /** The Flow selected in Test, as the Tester tests it. */
  readonly testedFlow = computed((): TestedFlow | undefined => {
    const node = this.selected();
    return node && this.testMode() ? this.testedFlowOf(node) : undefined;
  });
  /** The Source Flows of this Integration by name, which the Tester sends a message into; a Handler Flow is one too. */
  readonly testSources = computed((): TestedFlow[] =>
    this.testMode()
      ? this.nodes()
          .filter(node => !node.foreign && node.role === 'source')
          .sort((a, b) => a.name.localeCompare(b.name))
          .flatMap(node => this.testedFlowOf(node) ?? [])
      : [],
  );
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
  /** Why the selected Flow can't be deleted; unset while it can. */
  readonly flowDeleteRefusal = computed(() => {
    const shown = this.selected();
    const result = shown && this.flowDelete(shown.id);
    return result?.outcome === 'refused' ? result.reason : undefined;
  });
  /** The Flows of this Integration deleted on the canvas since the last save: read or saved, and no longer among the Flows. */
  private readonly deletedFlowIds = computed(() => {
    const saved = this.savedFlows();
    const flows = this.flows();
    if (flows === saved) {
      return [];
    }
    const kept = new Set(flows.map(flow => flow.id));
    return saved.filter(flow => flow.integrationId === this.shownId() && !kept.has(flow.id)).map(flow => flow.id!);
  });
  /** The other Integrations whose canvas the selected System is on, by name. */
  readonly alsoOn = computed(() =>
    (this.allSystems().get(this.selectedSystemId()!)?.integrations ?? []).filter(other => other.id !== this.shownId()),
  );

  readonly endMarker = EFMarkerType.END_ALL_STATES;
  /** A line that enriches has an arrowhead at its start too, turned to point back at the Flow that asks. */
  readonly startMarker = EFMarkerType.START_ALL_STATES;

  @ViewChild(FFlowComponent) private flow?: FFlowComponent;
  @ViewChild(FCanvasComponent) private canvas?: FCanvasComponent;
  @ViewChild(FZoomDirective) private zoom?: FZoomDirective;
  @ViewChild('area') private area?: ElementRef<HTMLElement>;
  @ViewChild('renameInput') private renameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('notesInput') private notesInput?: ElementRef<HTMLTextAreaElement>;

  private readonly injector = inject(Injector);
  /** Where the pointer was pressed on a Flow, to tell a click from a pan that started on it. */
  private pressedAt?: { x: number; y: number };
  /** The same for the canvas around the Flows, where a click in Test deselects the Flow. */
  private canvasPressedAt?: { x: number; y: number };
  /**
   * The Flow the first click of a double click selected. The panel that click opens can move what lies under the
   * pointer, so the second click may land on the panel or the background, which then gets the double click.
   */
  private firstClicked?: number;
  /** The same for a System, whose double click opens its website. */
  private firstClickedSystem?: number;
  private loads?: Subscription;
  private statusReads?: Subscription;
  private alertsReads?: Subscription;
  private statsReads?: Subscription;
  private polls?: Subscription;
  /** Fires when another Integration is opened on this page: what a save of the one left still answers must not land on it. */
  private readonly left = new Subject<void>();
  private fitted = false;
  /** The user panned or zoomed since the last fit, so the view is theirs and the canvas no longer fits it by itself. */
  private viewMoved = false;
  /** Watches the canvas area, which the side panels, the Tutorials panel, the sidebar and the window narrow or widen. */
  private resizes?: ResizeObserver;

  constructor() {
    // An edit can bring in a new Component, so the rules are asked for with each picture; those read already cost nothing.
    effect(() => {
      const flows = (this.graph()?.nodes ?? []).map(node => node.flow);
      untracked(() => this.schemas.loadFor(flows).subscribe(() => this.pathRulesRead.update(count => count + 1)));
    });
  }

  ngOnInit(): void {
    this.load();
    // Like the Flows list: not while the browser tab is hidden, as each Flow is a request.
    this.polls = interval(POLL_INTERVAL)
      .pipe(filter(() => !document.hidden))
      .subscribe(() => {
        this.readStatuses();
        if (this.testMode()) {
          this.readStats();
        }
      });
  }

  /** The router keeps this page when an "Also on" link opens another Integration's canvas, so that one is read anew. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['id'] && !changes['id'].firstChange) {
      this.left.next();
      this.closePanel();
      // Dropped now and not once it has loaded: when that fails, nothing may be left to save or to ask about.
      this.flows.set(this.savedFlows());
      this.placements.set(this.savedPlacements());
      this.saveError.set(undefined);
      this.refusal.set(undefined);
      this.runMessage.set(undefined);
      this.moves.set(new Map());
      this.chosenRoles.set(new Map());
      // Shows "Loading" meanwhile, so the new picture is drawn, and fitted into view, from scratch.
      this.shownId.set(undefined);
      this.integration.set(undefined);
      this.fitted = false;
      this.load();
    }
    // Only the query parameters changed, so the canvas keeps its state.
    const view = changes['view'];
    const tab = changes['tab'];
    if ((view && !view.firstChange) || (tab && !tab.firstChange)) {
      this.viewChanged(canvasView(view ? view.previousValue : this.view(), tab ? tab.previousValue : this.tab()));
    }
  }

  /** Design's panels don't stay open in Test, nor does the Tester's Flow in Design; the stats are read only in Test. */
  private viewChanged(before: { test: boolean; stats: boolean }): void {
    // Without the Admin role the canvas was in Test before as well, whatever the address said.
    if (!this.isAdmin()) {
      return;
    }
    if (before.test !== this.testMode()) {
      this.closePanel();
      if (this.testMode()) {
        // The sidebar narrows the canvas, which could hide the Flows on the right under it.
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

  ngOnDestroy(): void {
    this.loads?.unsubscribe();
    this.statusReads?.unsubscribe();
    this.alertsReads?.unsubscribe();
    this.statsReads?.unsubscribe();
    this.polls?.unsubscribe();
    this.resizes?.disconnect();
  }

  /** Reading everything again drops the history: its states hold Flows and Steps as they were before. */
  load(): void {
    this.history.clear();
    this.loads?.unsubscribe();
    this.loads = this.read().subscribe(() => this.pinned.set(new Map()));
  }

  /**
   * Channel and System changes are dropped by reading everything again, so that asks first; moved Flows stay where they
   * are and chosen roles stay too.
   */
  async refresh(): Promise<void> {
    // A Refresh would read a Flow that is still being stored as it was before, or miss one being created.
    if (this.storing()) {
      return;
    }
    if (this.lostOnReload()) {
      const deleted = this.deletedFlowIds().length > 0;
      const [title, message] = this.systemsChanged()
        ? [
            'Discard the unsaved changes?',
            `Refresh reads every Flow and System again, so ${deleted ? 'the Flows you deleted, ' : ''}the Channels you drew or deleted, the kinds you changed, the Systems you placed, moved or removed and the lines you drew, reversed or deleted since the last save are lost. Where you moved Flows to and the roles you chose are kept.`,
          ]
        : deleted
          ? [
              'Discard the unsaved changes?',
              'Refresh reads every Flow again, so the Flows you deleted, the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to and the roles you chose are kept.',
            ]
          : [
              'Discard the unsaved Channel changes?',
              'Refresh reads every Flow again, so the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to and the roles you chose are kept.',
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
        this.routes.set(xmlByRoute(routes));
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
    // A typed name survives a Refresh, as moved Flows do; otherwise the field takes the name as read.
    if (!this.nameChanged()) {
      this.nameControl.reset(integration.body?.name ?? '');
    }
    this.integration.set(integration.body ?? undefined);
    this.integrationNames.set(new Map(integrations.map(other => [other.id!, other.name ?? ''])));
    this.handlers.set(handlers);
    this.savedFlows.set(flows.body ?? []);
    this.flows.set(this.savedFlows());
    this.shownId.set(id);
    this.refusal.set(undefined);
    const nodes = this.graph()!.nodes;
    // Unsaved moves and roles survive a Refresh, except of a Flow that is no longer a Flow of this Integration.
    const own = (flowId: number): boolean => nodes.some(n => !n.foreign && n.flow.id === flowId);
    this.moves.update(moves => new Map([...moves].filter(([flowId]) => own(flowId))));
    this.chosenRoles.update(roles => new Map([...roles].filter(([flowId]) => own(flowId))));
    this.loading.set(false);
    this.readStatuses();
    if (this.testMode()) {
      this.readStats();
    }
  }

  /** The Flow status of every drawn Flow, and the Alerts of this Integration's, a request each per Flow; each is shown as it arrives. */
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
    // Only the cards of this Integration show their Alerts, as its tile counts them.
    const own = (this.graph()?.nodes ?? []).filter(node => !node.foreign).map(node => node.flow.id!);
    this.alertsReads?.unsubscribe();
    this.alertsReads = merge(...own.map(id => this.alertsOf(id))).subscribe(read => this.setAlerts(read));
  }

  /** The number of a Flow's Alerts, as the Integrations page reads it: a read that fails counts as none. */
  private alertsOf(id: number): Observable<{ id: number; total: number }> {
    return this.flowService.getFlowAlertsPage(id, 0, 0).pipe(
      map(response => ({ id, total: response.body?.total ?? 0 })),
      catchError(() => of({ id, total: 0 })),
    );
  }

  private setAlerts({ id, total }: { id: number; total: number }): void {
    this.alerts.update(all => new Map(all).set(id, total));
  }

  /**
   * The stats of every Flow of this Integration, and of the selected Flow when it belongs to another, a request per
   * Flow; each is shown as it arrives. Also right after a test message, so the counts follow it through the Flows.
   */
  readStats(): void {
    const ids = this.nodes()
      .filter(node => !node.foreign || node.id === this.selectedId())
      .map(node => node.id);
    this.statsReads?.unsubscribe();
    this.statsReads = merge(
      ...ids.map(id =>
        this.flowService.getFlowStats(id).pipe(
          map((response): FlowStatsRead => response.body?.flow ?? null),
          catchError(() => of<FlowStatsRead>('unread')),
          map(read => ({ id, read })),
        ),
      ),
    ).subscribe(({ id, read }) => this.flowStats.update(all => new Map(all).set(id, read)));
  }

  /** A Flow seen stopped runs whatever was saved last once it starts again, so it no longer needs a restart. */
  private setStatus(id: number, status: RuntimeStatus): void {
    this.statuses.update(all => new Map(all).set(id, status));
    if (status === 'inactive' || status === 'inactiveError') {
      this.restartNeeded.update(ids => new Set([...ids].filter(other => other !== id)));
    }
  }

  /** A Flow as the Tester tests it: a message goes through a visual Flow, as in the Flow editor. */
  private testedFlowOf(node: NodeView): TestedFlow | undefined {
    const shown = this.graph()?.nodes.find(other => other.flow.id === node.id);
    if (!shown) {
      return undefined;
    }
    const graph = opensOnCanvas(shown.flow.editorType) ? loadFlowGraph(shown.flow, shown.handler) : undefined;
    return {
      id: node.id,
      name: node.name,
      graph,
      draftReason: graph && node.draft ? (problems(graph, this.schemas.pathRule)[0]?.message ?? 'Finish its design first.') : null,
      outdated: this.restartNeeded().has(node.id),
      testQuery: testModeQuery(node.editorQuery),
    };
  }

  /**
   * Acts on one Flow with the calls a Flows row makes; its answer sets the Flow status at once. `then` runs once the
   * action is done, such as the Tester sending its message; a Flow that restarted runs what was saved.
   */
  act(id: number, action: FlowAction, then?: () => void): void {
    if (this.runProgress()) {
      return;
    }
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
        // The runtime records the failure as an Alert, as a Flows row counts it.
        if (failure) {
          this.alertsOf(id).subscribe(read => this.setAlerts(read));
        }
        if (!failure && action === 'restart') {
          this.restartNeeded.update(ids => new Set([...ids].filter(other => other !== id)));
        }
        if (!failure) {
          then?.();
        }
      });
  }

  /**
   * Runs the action on this Integration's Flows as its tile does, says what was done and reads the Flow statuses at once.
   * `then` runs once the action is done on every Flow, none failed or skipped, such as the Tester sending its message.
   */
  runIntegration(action: IntegrationAction, then?: () => void): void {
    const flows = this.ownFlows();
    const integration = this.integration();
    if (!flows || !integration || this.runBlocked() || this.runBusy()) {
      return;
    }
    // Not cancelled when the page is left: the Flows should still start or stop.
    this.flowsService
      .run(action, flows)
      .pipe(finalize(() => this.runProgress.set(undefined)))
      .subscribe(progress => {
        if (!progress.outcome) {
          this.runProgress.set(progressLabel(action, progress.done, progress.total));
          return;
        }
        // Another Integration opened meanwhile isn't what this says.
        if (this.shownId() === integration.id) {
          const { failed } = progress.outcome;
          // The editor's breadcrumb leads back here, as from the Flow's panel.
          const flows = failed.map(flow => ({
            id: flow.id,
            name: flow.name,
            reason: flow.reason,
            query: this.nodes().find(node => node.id === flow.id)?.editorQuery,
          }));
          this.runMessage.set({ text: outcomeMessage(integration.name ?? '', action, progress.outcome), failed: !!failed.length, flows });
          this.readStatuses();
          if (then && !failed.length && !progress.outcome.skipped.length) {
            // Cleared before `then`: an action on a Flow it asks for, such as a restart, does nothing while this one runs.
            this.runProgress.set(undefined);
            then();
          }
        }
      });
  }

  /** Says why a request failed, unless another Integration was opened since: it is about the one left. */
  private requestFailed(integrationId: number | undefined, reason: string): void {
    if (this.shownId() === integrationId) {
      this.refusal.set({ reason });
    }
  }

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }

  /** Opens the Flow's Alerts drawer, as its Flows row does: once they are cleared, its count goes to zero and an Error becomes Stopped. */
  openAlerts(node: NodeView): void {
    const editorType = this.flows().find(flow => flow.id === node.id)?.editorType;
    FlowAlertsDrawerComponent.open(this.offcanvas, { id: node.id, name: node.name, editorType }, () => {
      this.setAlerts({ id: node.id, total: 0 });
      this.failures.update(all => without(all, node.id));
      if (this.statuses().get(node.id) === 'inactiveError') {
        this.setStatus(node.id, 'inactive');
      }
    });
  }

  onPress(event: PointerEvent): void {
    this.pressedAt = { x: event.clientX, y: event.clientY };
  }

  /**
   * The browser also clicks when a pan started and ended on the same Flow, which moved along: that selects nothing. In
   * Test as well a click selects the Flow, there to test it or show its stats, and a double click opens it.
   */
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
    const clicked = this.isClick(event);
    if (clicked) {
      this.selectSystem(id, card);
    }
    if (event.detail <= 1) {
      this.firstClickedSystem = clicked ? id : undefined;
    }
  }

  private isClick(event: MouseEvent): boolean {
    const pressed = this.pressedAt;
    this.pressedAt = undefined;
    return stayedPut(event, pressed);
  }

  onCanvasPress(event: PointerEvent): void {
    this.canvasPressedAt = { x: event.clientX, y: event.clientY };
  }

  /**
   * Runs after a Flow's or System's own click: a first click beside every Flow forgets the Flow, and beside every System
   * the System, so a double click there opens nothing. In Test a click on the empty canvas, but not a pan, deselects the
   * Flow: the Tester goes back to the Integration, and the Stats tab to the list of every Flow.
   */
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

  /**
   * A Flow opens in its editor, from Test in the editor's Test mode, but not while saving: opening the editor saves
   * first, as the panel's Open editor does, which is disabled meanwhile; the editors are for an Admin, so for another
   * user it opens nothing. A System opens its website in a new tab, when it has one.
   */
  onDoubleClick(): void {
    const node = this.nodes().find(shown => shown.id === this.firstClicked);
    if (node) {
      if (this.saving()) {
        return;
      }
      if (!this.isAdmin()) {
        return;
      }
      if (this.testMode()) {
        this.openTest(node.id);
      } else {
        this.openEditor(node);
      }
      return;
    }
    const url = this.systems().find(shown => shown.id === this.firstClickedSystem)?.url;
    // SystemView only carries an http or https url; checked again here, as this opens a new tab
    if (url && isWebsite(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  /**
   * Without its card, as for a Flow just added, the card is looked up once it is drawn. In Test the sidebar shows the
   * Flow in the Tester, or its stats, instead of its panel; the stats of a Flow of another Integration are only read
   * once it is selected.
   */
  select(id: number, card?: HTMLElement): void {
    this.closePanel();
    this.selectedId.set(id);
    const foreign = this.nodes().find(node => node.id === id)?.foreign;
    if (this.testMode() && foreign && !this.flowStats().has(id)) {
      this.readStats();
    }
    // Measured once the panel is drawn: only then is the canvas as narrow as it gets.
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

  /**
   * Centres a node the panel or a pan left partly out of sight, at the zoom the user chose; one in full view stays put.
   * `animated` is off for a node just drawn with a new line: Foblex measures the line while the canvas still moves.
   */
  private reveal(nodeId: string, card: HTMLElement | null | undefined, animated = true): void {
    const area = this.area?.nativeElement.getBoundingClientRect();
    const box = card?.getBoundingClientRect();
    if (area && box && (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom)) {
      // Without fCanvasChange: the canvas moved, not the user, so it may still fit the view by itself.
      this.canvas?.centerGroupOrNode(nodeId, animated, false);
    }
  }

  /**
   * Esc closes the side panel, but with a menu open, such as a panel's More actions, it closes only that menu, which
   * ng-bootstrap does. The menu is put in the body, so it is found by its class rather than inside the panel. In Test it
   * leaves a message being typed in the Tester alone: deselecting the Flow would close the Tester.
   */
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

  /** Delete takes the selected Flow, Channel or line to a System away, unless the user is typing or a dialog is open. */
  onDeleteKey(event: Event): void {
    if (this.testMode()) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .modal, [role="dialog"]'))) {
      if (this.selectedLine()) {
        this.deleteSelectedLine();
      } else if (this.selected()) {
        this.deleteSelectedFlow();
      } else {
        void this.deleteSelectedChannel();
      }
    }
  }

  /**
   * Takes the selected Flow off the canvas with the Channels into it and its lines to Systems, until Save, as one undo
   * step; the Systems stay placed. Every other card and System stays where it is shown.
   */
  deleteSelectedFlow(): void {
    const shown = this.selected();
    if (!shown || this.storing()) {
      return;
    }
    const result = this.flowDelete(shown.id);
    if (result.outcome !== 'done') {
      this.edited(result);
      return;
    }
    const { id } = shown;
    const lined = this.placements().some(placement => placement.lines.some(line => line.flowId === id));
    // As for a deleted line, Systems are kept where they are shown, as fewer lines change where the layout puts them.
    const systemsShown = this.systemPositions();
    this.refusal.set(undefined);
    this.recorded(() => {
      this.pinned.set(this.positions());
      this.flows.set(result.flows);
      this.moves.update(moves => without(moves, id));
      this.chosenRoles.update(roles => without(roles, id));
      if (lined) {
        this.placements.update(all =>
          all.map(placement => ({
            ...placement,
            ...systemsShown.get(placement.systemId),
            lines: placement.lines.filter(line => line.flowId !== id),
          })),
        );
      }
    });
    this.closePanel();
  }

  /**
   * Deleting a Flow as the domain rule has it, and only while this page has seen the Flow stopped: a running one would
   * live on in the runtime without its design. Save reads the status again before it deletes.
   */
  private flowDelete(id: number): ChannelEditResult {
    const result = deleteFlow(this.flows(), this.handlers(), this.shownId()!, id, this.routes());
    if (result.outcome !== 'done') {
      return result;
    }
    const name = nameOf(this.flows().find(flow => flow.id === id)!);
    // An action on the Flow that runs meanwhile sets the status once it answers.
    const status = this.acting().has(id) ? undefined : this.statuses().get(id);
    if (status === undefined) {
      return { outcome: 'refused', reason: `The status of ${name} is not known yet, so it can't be deleted. Try again in a moment.` };
    }
    if (status === 'active' || status === 'paused') {
      return { outcome: 'refused', reason: `${name} is ${status === 'paused' ? 'paused' : 'running'}. Stop it first, then delete it.` };
    }
    return result;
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
    this.recorded(() => this.placements.set(result.placements.map(placement => ({ ...placement, ...shown.get(placement.systemId) }))));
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
    const topic = await askTopicName(this.modalService, 'Listen to a Topic', '', topicsInUse(this.flows(), this.routes()));
    if (topic !== undefined) {
      await this.changeKindTo({ flow: node.id, kind, topic });
    }
  }

  /** Gives the Topic a Flow listens to another name; its senders move along while no other Flow listens to it. */
  async renameTopic(node: NodeView): Promise<void> {
    if (this.saving()) {
      return;
    }
    const topic = await askTopicName(
      this.modalService,
      'Rename the Topic',
      node.receives?.topic ?? '',
      topicsInUse(this.flows(), this.routes()),
    );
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

  /**
   * Gives a Flow of this Integration a role, until Save; choosing the role it was suggested keeps that one. A new role
   * changes where the layout puts a Flow that was never placed, but no card should move under the user.
   */
  chooseRole(node: NodeView, role: FlowRole): void {
    if (node.foreign || this.saving() || (node.role === role && !node.roleSuggested)) {
      return;
    }
    this.recorded(() => {
      this.pinned.set(this.positions());
      this.chosenRoles.update(roles => new Map(roles).set(node.id, role));
    });
    this.refusal.set(undefined);
  }

  /** Turns the name in a Flow's panel into a field with the name selected; a Flow of another Integration is renamed on its own canvas. */
  startRename(node: NodeView): void {
    if (node.foreign || this.saving()) {
      return;
    }
    this.renaming.set({ id: node.id, name: node.name });
    afterNextRender(
      {
        write: () => {
          this.renameInput?.nativeElement.focus();
          this.renameInput?.nativeElement.select();
        },
      },
      { injector: this.injector },
    );
  }

  onRenameInput(event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.renaming.update(renaming => renaming && { ...renaming, name });
  }

  cancelRename(): void {
    this.renaming.set(undefined);
  }

  /**
   * Stores the new name at once, not with Save: like a System's name it is the same on every canvas. The Flow is read
   * fresh and only its name changes, so the Channel changes, roles and moves on this canvas stay unsaved and unsent.
   */
  renameFlow(): void {
    const renaming = this.renaming();
    if (!renaming || this.renameProblem() || this.storing()) {
      return;
    }
    const { id } = renaming;
    const name = renaming.name.trim();
    if (name === this.savedFlows().find(flow => flow.id === id)?.name) {
      this.renaming.set(undefined);
      return;
    }
    const integrationId = this.shownId();
    this.storingName.set(true);
    this.refusal.set(undefined);
    this.flowService
      .find(id)
      .pipe(
        switchMap(response => this.flowService.update({ ...response.body, name })),
        finalize(() => this.storingName.set(false)),
      )
      .subscribe({
        next: response => this.renamed(id, response.body?.name ?? name),
        error: (error: HttpErrorResponse) => {
          const detail: unknown = error.error?.detail;
          this.requestFailed(integrationId, typeof detail === 'string' && detail ? detail : `The Flow could not be renamed to ${name}.`);
        },
      });
  }

  /**
   * The stored name goes into the saved Flows as well as the shown ones, so the unsaved changes elsewhere stay unsaved
   * and no card moves. A running Flow keeps its old name in the runtime, in its logs and metadata, until it is started again.
   */
  private renamed(id: number, name: string): void {
    const saved = this.savedFlows();
    const before = saved.find(flow => flow.id === id);
    const after = { ...before, name };
    const withName = (flow: IFlow): IFlow => (flow === before ? after : flow.id === id ? { ...flow, name } : flow);
    const renamedSaved = saved.map(withName);
    const rename = (flows: IFlow[]): IFlow[] => (flows === saved ? renamedSaved : flows.map(withName));
    this.pinned.set(this.positions());
    this.savedFlows.set(renamedSaved);
    this.flows.set(rename(this.flows()));
    // The name is stored already, so no undo brings back the old one.
    this.history.map(state => ({ ...state, flows: rename(state.flows) }));
    this.renaming.set(undefined);
    if (['active', 'paused'].includes(this.statuses().get(id) ?? '')) {
      this.restartNeeded.update(ids => new Set([...ids, id]));
    }
  }

  /** Turns the notes in a Flow's panel into a field; a Flow of another Integration is changed on its own canvas. */
  startNotes(node: NodeView): void {
    if (node.foreign || this.saving()) {
      return;
    }
    this.editingNotes.set({ id: node.id, notes: this.flows().find(flow => flow.id === node.id)?.notes ?? '' });
    afterNextRender({ write: () => this.notesInput?.nativeElement.focus() }, { injector: this.injector });
  }

  onNotesInput(event: Event): void {
    const notes = (event.target as HTMLTextAreaElement).value;
    this.editingNotes.update(editing => editing && { ...editing, notes });
  }

  /** Ctrl+Enter stores the notes, as it runs what is edited elsewhere; Enter alone starts a new line. */
  onNotesKey(event: KeyboardEvent): void {
    if (isRunShortcut(event)) {
      event.preventDefault();
      this.storeNotes();
    }
  }

  cancelNotes(): void {
    this.editingNotes.set(undefined);
  }

  /**
   * Stores the notes at once, not with Save, as a rename does: the Flow is read fresh and only its notes change, so the
   * changes on this canvas stay unsaved and unsent. A running Flow needs no restart, as the runtime doesn't use them.
   */
  storeNotes(): void {
    const editing = this.editingNotes();
    if (!editing || this.storing()) {
      return;
    }
    const { id, notes } = editing;
    if (notes === (this.savedFlows().find(flow => flow.id === id)?.notes ?? '')) {
      this.editingNotes.set(undefined);
      return;
    }
    const name = this.nodes().find(node => node.id === id)?.name ?? `Flow ${id}`;
    const integrationId = this.shownId();
    this.storingNotes.set(true);
    this.refusal.set(undefined);
    this.flowService
      .find(id)
      .pipe(
        switchMap(response => this.flowService.update({ ...response.body, notes })),
        finalize(() => this.storingNotes.set(false)),
      )
      .subscribe({
        next: response => this.notesStored(id, response.body?.notes ?? notes),
        error: (error: HttpErrorResponse) => this.requestFailed(integrationId, reasonOf(error, `The notes of ${name} could not be saved.`)),
      });
  }

  /**
   * As a stored name: the notes go into the saved Flows as well as the shown ones, so the unsaved changes elsewhere stay
   * unsaved, and into every undo step, so no undo brings back the old notes.
   */
  private notesStored(id: number, notes: string): void {
    const saved = this.savedFlows();
    const before = saved.find(flow => flow.id === id);
    const after = { ...before, notes };
    const withNotes = (flow: IFlow): IFlow => (flow === before ? after : flow.id === id ? { ...flow, notes } : flow);
    const notedSaved = saved.map(withNotes);
    const note = (flows: IFlow[]): IFlow[] => (flows === saved ? notedSaved : flows.map(withNotes));
    this.savedFlows.set(notedSaved);
    this.flows.set(note(this.flows()));
    this.history.map(state => ({ ...state, flows: note(state.flows) }));
    this.editingNotes.set(undefined);
  }

  /**
   * Creates a Mapper for a Mapper Flow whose Mapper Step has none, attaches it as the Step's editor does and opens it.
   * The Step is read fresh and stored at once, as a rename is. The canvas is saved first, as before opening any
   * editor, and not after: its Save sends its own copy of a changed Flow's Steps, which lacks the Mapper.
   */
  async createMapper(node: NodeView): Promise<void> {
    if (node.foreign || this.storing()) {
      return;
    }
    // A failed save says why itself, as the Save button's does.
    if (this.unsaved() && !(await this.saveToLeave())) {
      return;
    }
    const integrationId = this.shownId();
    this.storingMapper.set(true);
    this.refusal.set(undefined);
    try {
      const created = await this.newMapper(`${node.name} Mapper`, integrationId);
      if (created && (await this.attachMapper(node, created, integrationId)) && this.shownId() === integrationId) {
        void this.router.navigate(['/mappers', created.id], { queryParams: { flow: node.id } });
      }
    } finally {
      this.storingMapper.set(false);
    }
  }

  /**
   * Starts empty, without the Mapper editor's example, under the first name no Mapper has yet in any case, as the server
   * requires. Its script is compiled as the editor's save compiles it: a Flow's export takes the Mapper's script.
   */
  private async newMapper(base: string, integrationId: number | undefined): Promise<IDataMapping | undefined> {
    const mappers = await firstValueFrom(this.mapperService.query().pipe(catchError(() => of<IDataMapping[]>([]))));
    const taken = new Set(mappers.map(mapper => mapper.name.trim().toLowerCase()));
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) {
      name = `${base} ${n}`;
    }
    const mapping = createEmptyMapping();
    try {
      return await firstValueFrom(
        this.mapperService.create({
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
      this.requestFailed(integrationId, reasonOf(error, `The Mapper ${name} could not be created.`));
      return undefined;
    }
  }

  /** Attaches the Mapper to the Flow's first Mapper Step without one; when that fails, the new Mapper is deleted again. */
  private async attachMapper(node: NodeView, mapper: IDataMapping, integrationId: number | undefined): Promise<boolean> {
    const uri = mapper.name;
    const options = `mapperId=${mapper.id}`;
    try {
      const fresh = (await firstValueFrom(this.flowService.find(node.id))).body ?? {};
      const target = mapperStepWithoutMapper(fresh.steps);
      if (!target) {
        throw new Error(`${node.name} has no Mapper Step without a Mapper.`);
      }
      // Through the Steps, not the Flow: a saved Flow keeps its stored Steps and ignores the ones it is sent
      await firstValueFrom(this.stepService.updateMultiple([{ ...target, uri, options }]));
      this.mapperAttached(node.id, target.id, uri, options);
      return true;
    } catch (error) {
      const reason = reasonOf(error, `The Mapper ${mapper.name} could not be attached to ${node.name}.`);
      const deleted = await firstValueFrom(this.mapperService.delete(mapper.id!)).then(
        () => true,
        () => false,
      );
      this.requestFailed(
        integrationId,
        deleted ? reason : `The Mapper ${mapper.name} was created but not attached to ${node.name}. ${reason}`,
      );
      return false;
    }
  }

  /** As a rename: the attached Mapper goes into the saved Flows as well as the shown ones, so nothing looks unsaved. */
  private mapperAttached(id: number, stepId: number | undefined, uri: string, options: string): void {
    const saved = this.savedFlows();
    const before = saved.find(flow => flow.id === id);
    const attach = (flow: IFlow): IFlow => ({
      ...flow,
      steps: flow.steps?.map(step => (step.id === stepId ? { ...step, uri, options } : step)),
    });
    const after = before && attach(before);
    const withMapper = (flow: IFlow): IFlow => (flow === before ? after! : flow.id === id ? attach(flow) : flow);
    const attachedSaved = saved.map(withMapper);
    const attachIn = (flows: IFlow[]): IFlow[] => (flows === saved ? attachedSaved : flows.map(withMapper));
    this.savedFlows.set(attachedSaved);
    this.flows.set(attachIn(this.flows()));
    this.history.map(state => ({ ...state, flows: attachIn(state.flows) }));
  }

  openEditor(node: NodeView): void {
    this.router.navigate(['/flow/editor', node.id], { queryParams: node.editorQuery });
  }

  /**
   * From Test, leading back to the tab it was opened from. Unsaved canvas changes are saved first, by `canDeactivate`,
   * as when opening any editor.
   */
  openTest(id: number): void {
    const node = this.nodes().find(shown => shown.id === id);
    if (node) {
      this.router.navigate(['/flow/editor', id], { queryParams: testModeQuery(node.editorQuery, this.statsTab() ? 'stats' : undefined) });
    }
  }

  /**
   * Test runs what was saved, so a switch to it saves the changes first, as the Flow editor does; when that fails or is
   * refused, the canvas stays in Design and says why.
   */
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

  /**
   * Only the query parameters change, so the canvas keeps its state, unsaved changes and undo history, and nothing asks:
   * the router runs no `canDeactivate` when only the query changes.
   */
  private showView(view?: 'test', tab?: 'stats'): void {
    void this.router.navigate([], { queryParams: { view: view ?? null, tab: tab ?? null }, queryParamsHandling: 'merge' });
  }

  /** Adds a Flow of any role, joined to no other Flow yet. */
  openNewFlow(): void {
    void this.addFlow();
  }

  addAfter(node: NodeView, connector: ConnectorView): void {
    void this.addFlow({ side: 'after', node, wayOutId: connector.wayOutId! });
  }

  addBefore(node: NodeView): void {
    void this.addFlow({ side: 'before', node });
  }

  /**
   * A Source or Action Flow sends on, so it gets a + after each way out; a Camel route sends where its route says. A
   * Handler Flow gets one at its Response, before which it calls the new Flow, but none elsewhere where it answers the
   * request: drawing from there is refused, so the new Flow would stay unjoined. That way out still takes a dragged
   * Channel, which explains the refusal.
   */
  addsAfter(node: NodeView, connector: ConnectorView): boolean {
    return !node.foreign && !node.route && node.role !== 'sink' && connector.answersRequest !== 'refused';
  }

  /** An Action or Sink Flow receives, so it gets a + before it; a Handler Flow receives from its Operation instead. */
  addsBefore(node: NodeView): boolean {
    return !node.foreign && !node.route && !node.handler && node.role !== 'source';
  }

  /**
   * Asks for a new Flow and creates it at once: Visual and Mapper Flows and APIs are made here. A Flow added from a + is
   * joined to that Flow by a Channel drawn as a dragged one is; an API is not, as its Handler Flow answers each request
   * with its Response. Its card is selected. On a canvas without unsaved changes the join is saved as well, as Save
   * would, so adding a Flow needs no Save of its own; changes made before were not the user's to save by adding a Flow,
   * so then the join waits for Save with them.
   */
  private async addFlow(from?: AddedFrom): Promise<void> {
    const id = this.shownId();
    if (id === undefined || this.saving() || this.adding()) {
      return;
    }
    const savesJoin = !!from && !this.unsaved();
    const choice = await addAFlow(this.modalService, this.addFlowSetup(id, from));
    if (!choice) {
      return;
    }
    const change = from?.side === 'before' ? this.kindChangeFor(from.node, choice.channel) : undefined;
    // Tried before the Flow is created, so a kind the receiver can't take creates nothing.
    const tried = change?.first ? changeKind(this.flows(), this.handlers(), change.change, this.brokers(), this.routes()) : undefined;
    if (tried?.outcome === 'refused') {
      this.edited(tried);
      return;
    }
    const insert = from && this.insertFor(from, choice);
    const created = await this.createFlow(id, choice, from, insert);
    // Once another Integration was opened, no Channel may be drawn on its canvas; the Flow is created all the same.
    if (!created || this.shownId() !== id) {
      return;
    }
    if (choice.editorType === 'api') {
      // Its Handler Flow can't be deleted on the canvas, so no undo may take it away either.
      this.addCreated(created, false);
    } else {
      // The new Flow, a kind switched and a Channel drawn for it are one step. An undone add is a deleted Flow, until Save;
      // a join saved with the add, as on a clean canvas, can't be undone: the Flow is deleted from its panel then.
      this.history.begin(this.canvasState());
      try {
        this.addCreated(created, true);
        if (from) {
          await this.joinAdded(created, from, change, insert);
        }
      } finally {
        this.history.end(this.canvasState());
      }
    }
    // Selected before the save, so its panel opens at once; the read after the save keeps the selection.
    this.select(created.id!);
    this.fitUnlessMoved();
    // An Integration that is not one whole yet refuses a save (ADR 0007): the user didn't ask for one, so nothing says so
    // here, and the join waits for Save, which does.
    if (savesJoin && this.unsaved() && !saveRefusal(this.graph()!, !!this.integration()?.standalone)) {
      // A failed save says why, as Save does. A note on Channels that stayed is about the add, so it outlives the read.
      const note = this.refusal();
      await firstValueFrom(this.saveRequest()).then(
        () => this.refusal.set(note),
        () => undefined,
      );
    }
  }

  private addFlowSetup(id: number, from?: AddedFrom): AddFlowSetup {
    // A new Flow's name starts with the Integration's, except in the Default Integration, whose Flows are not part of a process.
    const integration = this.integration();
    const integrationName = integration?.standalone ? undefined : integration?.name?.trim();
    const base = {
      takenNames: this.flows().map(flow => flow.name ?? ''),
      brokers: this.brokers(),
      topics: topicsInUse(this.flows(), this.routes()),
      integrationId: id,
      integrationName: integrationName || undefined,
    };
    if (!from) {
      return { ...base, roles: [...FLOW_ROLES] };
    }
    if (from.side === 'after') {
      const after: AddFlowSetup = { ...base, roles: ['action', 'sink'], askKind: true };
      const reason = `${from.node.name} waits for the answer of the new Flow before its Response, which a Channel gives over Sync or Async only.`;
      const asked: AddFlowSetup = this.waitsAt(from) ? { ...after, kinds: ['Sync', 'Async'], kindsReason: reason } : after;
      const sole = this.handedOverTo(from);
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
    if (receives && this.channels().some(shown => shown.channel.to === node.id)) {
      const reason = `Every Channel into ${node.name} is ${receives.kind}: the receiving Flow sets the kind.`;
      return { ...before, fixedKind: { kind: receives.kind, reason } };
    }
    const source = sourceStepOf(this.flows().find(flow => flow.id === node.id)?.steps);
    return { ...before, kind: receives?.kind ?? 'Sync', topic: receives?.topic, connectionId: source?.connectionId ?? undefined };
  }

  /**
   * The kind change the receiver of a Flow added before it needs for the kind chosen; none when it stays. A receiver
   * whose Source takes nothing from Flows gets a Sync one from the Channel, so it changes kind after that.
   */
  private kindChangeFor(node: NodeView, channel: ReceivingChannel | undefined): AddedKindChange | undefined {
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

  private waitsAt(from: Extract<AddedFrom, { side: 'after' }>): boolean {
    return from.node.connectors.some(connector => connector.wayOutId === from.wayOutId && connector.answersRequest === 'waits');
  }

  /**
   * The Flow a way out hands over to, when it hands over to one only, with the Step that does, and what a Flow put in
   * between receives: none when that kind can't be had there.
   */
  private handedOverTo(
    from: Extract<AddedFrom, { side: 'after' }>,
  ): { receiver: NodeView; stepIds: number[]; receiving?: ReceivingChannel } | undefined {
    const leaving = (this.graph()?.channels ?? []).filter(channel => channel.from === from.node.id && channel.wayOutId === from.wayOutId);
    const receiver = leaving.length === 1 ? this.nodes().find(node => node.id === leaving[0].to) : undefined;
    if (!receiver) {
      return undefined;
    }
    const receiving = this.receivingLike(receiver);
    const fits = !this.waitsAt(from) || receiving?.kind === 'Sync' || receiving?.kind === 'Async';
    return { receiver, stepIds: [leaving[0].fromStepId], receiving: fits ? receiving : undefined };
  }

  /** What a Flow put in front of this one receives: its kind, on its Broker for Queue. None for a Topic, whose senders can't move. */
  private receivingLike(node: NodeView): ReceivingChannel | undefined {
    const kind = node.receives?.kind;
    if (kind === 'Sync' || kind === 'Async') {
      return { kind };
    }
    const connectionId = sourceStepOf(this.flows().find(flow => flow.id === node.id)?.steps)?.connectionId;
    return kind === 'Queue' && connectionId != null ? { kind, connectionId } : undefined;
  }

  /**
   * How an Action added from a + goes in between, read before it is created: before a Flow, every sender hands over to
   * it instead; after a way out that hands over to one Flow, that hand-over does. Undefined when nothing sends there.
   */
  private insertFor(from: AddedFrom, { role, editorType }: AddFlowChoice): AddedInsert | undefined {
    if (role !== 'action' || editorType === 'api') {
      return undefined;
    }
    const target: AddedInsert | undefined =
      from.side === 'before' ? { receiver: from.node, receiving: this.receivingLike(from.node) } : this.handedOverTo(from);
    if (!target) {
      return undefined;
    }
    const move = { from: target.receiver.id, stepIds: target.stepIds };
    const { senders, kept } = movableSenders(this.flows(), this.handlers(), move, this.routes());
    if (!senders.length && !kept) {
      return undefined;
    }
    return { ...target, receiving: senders.length ? target.receiving : undefined, kept };
  }

  /**
   * Creates the Flow with the Steps of its role where it goes, or an API as the Handler Flow of its POST / Operation; a
   * refusal is shown as a Channel's is.
   */
  private async createFlow(
    id: number,
    { name, role, editorType, channel }: AddFlowChoice,
    from?: AddedFrom,
    insert?: AddedInsert,
  ): Promise<IFlow | undefined> {
    const shown = this.positions();
    const beside = from && { of: shown.get(from.node.id)!, side: from.side };
    const sources = this.nodes()
      .filter(node => node.role === 'source' && !node.foreign)
      .map(node => node.position);
    // Put in between, it stands where the receiver stood, which makes room; a Flow of another Integration keeps its place.
    const between = insert?.receiving && !insert.receiver.foreign ? shown.get(insert.receiver.id) : undefined;
    const position = between ?? newFlowPosition([...shown.values()], beside, this.visibleCentre(), { role, sources });
    // A Flow added after another receives from it, in the kind fixed when that way out sends already; one added before
    // has no sender yet, so it receives Sync, unless it is put in between.
    const after = from?.side === 'after' ? (channel ?? this.handedOverTo(from)?.receiving) : undefined;
    const receiving = insert?.receiving ?? after;
    this.refusal.set(undefined);
    this.adding.set(true);
    try {
      if (editorType === 'api') {
        return await this.createApi(id, name, position);
      }
      return await firstValueFrom(this.integrationService.createFlow(id, roleFlow({ name, role, editorType, receiving, position })));
    } catch (error) {
      const detail: unknown = error instanceof HttpErrorResponse ? error.error?.detail : undefined;
      const fallback = `The ${editorType === 'api' ? 'API' : 'Flow'} ${name} could not be created.`;
      this.requestFailed(id, typeof detail === 'string' && detail ? detail : fallback);
      return undefined;
    } finally {
      // Not kept while a question about its Channel is open: nothing is being stored then, and its dialog keeps Save out of reach.
      this.adding.set(false);
    }
  }

  /** The Handlers are read again, so the new card shows its Operation and opens the API Designer, as after a load. */
  private async createApi(id: number, name: string, position: NodePosition): Promise<IFlow> {
    const created = await firstValueFrom(this.integrationService.createApi(id, { name, basePath: basePathOf(name), ...position }));
    this.handlers.set(await firstValueFrom(this.apiService.handlers().pipe(catchError(() => of(this.handlers())))));
    return created;
  }

  /**
   * The created Flow is saved, so it joins the saved Flows as well as the shown ones, and the unsaved changes elsewhere
   * stay unsaved; nothing is read again. No other card moves under the user. An `undoable` Flow is left out of the
   * states before it, so undoing them takes it away again as a deleted Flow would be; otherwise it joins them too.
   */
  private addCreated(created: IFlow, undoable: boolean): void {
    if (this.flows().some(flow => flow.id === created.id)) {
      return;
    }
    const saved = this.savedFlows();
    const withCreated = [...saved, created];
    const add = (flows: IFlow[]): IFlow[] => (flows === saved ? withCreated : [...flows, created]);
    this.pinned.set(this.positions());
    this.savedFlows.set(withCreated);
    this.flows.set(add(this.flows()));
    if (!undoable) {
      this.history.map(state => ({ ...state, flows: add(state.flows) }));
    }
    this.readStatuses();
  }

  /** Joins a Flow added from a +, put in between where Channels can move to it; says why any Channel stays. */
  private async joinAdded(
    created: IFlow,
    from: AddedFrom,
    change: AddedKindChange | undefined,
    insert: AddedInsert | undefined,
  ): Promise<void> {
    if (insert?.receiving) {
      await this.insertAdded(created, from, insert);
    } else if (await this.drawAdded(created, from, change)) {
      this.noteKept(created, from, insert?.kept);
    }
  }

  /**
   * Puts the new Flow in between: the receiver and the Flows after it move a column right to make room, the new Flow
   * sends on to the receiver, and only then do the senders hand over to it instead. So a Channel to the receiver that
   * is not drawn after all moves no sender to a Flow that passes nothing on.
   */
  private async insertAdded(created: IFlow, from: AddedFrom, { receiver, stepIds }: AddedInsert): Promise<void> {
    const graph = this.graph();
    if (!graph) {
      return;
    }
    const shifted = receiver.foreign ? new Map<number, NodePosition>() : shiftedDownstream(graph, receiver.id, this.positions());
    this.moves.update(moves => new Map([...moves, ...shifted]));
    const wayOut = graph.nodes.find(node => node.flow.id === created.id)?.waysOut[0];
    if (!wayOut || !(await this.drawChannelOf({ from: created.id!, wayOutId: wayOut.id, to: receiver.id }))) {
      return;
    }
    const moved = moveChannelsInto(this.flows(), this.handlers(), { from: receiver.id, to: created.id!, stepIds }, this.routes());
    if (moved.moved.length) {
      this.edited({ outcome: 'done', flows: moved.flows });
    }
    this.noteKept(created, from, moved.kept);
  }

  /** Shown as a refusal is, though the Flow was added: the user expected those Channels to move to it as well. */
  private noteKept(created: IFlow, from: AddedFrom, kept: string | undefined): void {
    if (kept) {
      this.refusal.set({ reason: `${nameOf(created)} was added ${from.side} ${from.node.name}. ${kept}` });
    }
  }

  /**
   * Joins a Flow added from a + by the Channel a drag would draw: after, from the way out to the new Flow; before, from
   * the new Flow to the receiver, whose kind is switched to the one chosen with the Broker and Topic given in the dialog.
   * A receiver switched for a Channel that is not drawn after all gets its own kind back. Whether it was drawn.
   */
  private async drawAdded(created: IFlow, from: AddedFrom, change: AddedKindChange | undefined): Promise<boolean> {
    if (from.side === 'after') {
      return this.drawChannelOf({ from: from.node.id, wayOutId: from.wayOutId, to: created.id! });
    }
    const wayOut = this.graph()?.nodes.find(node => node.flow.id === created.id)?.waysOut[0];
    if (!wayOut) {
      return false;
    }
    const switchKind = (): void =>
      this.edited(changeKind(this.flows(), this.handlers(), { ...change!.change, confirmed: true }, this.brokers(), this.routes()));
    const before = this.flows();
    if (change?.first) {
      switchKind();
    }
    const switched = this.flows();
    const drawn = await this.drawChannelOf({ from: created.id!, wayOutId: wayOut.id, to: from.node.id });
    if (drawn && change && !change.first) {
      switchKind();
    } else if (!drawn && this.flows() === switched) {
      this.flows.set(before);
    }
    return drawn;
  }

  /** The middle of what the canvas shows, in canvas coordinates, where a card is centred. */
  private visibleCentre(): NodePosition | undefined {
    const area = this.area?.nativeElement.getBoundingClientRect();
    const middle = area && this.flow?.getPositionInFlow({ x: area.left + area.width / 2, y: area.top + area.height / 2 });
    if (!middle || !Number.isFinite(middle.x) || !Number.isFinite(middle.y)) {
      return undefined;
    }
    return { x: Math.round(middle.x - FLOW_CARD_SIZE.width / 2), y: Math.round(middle.y - FLOW_CARD_SIZE.height / 2) };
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
   * Attaches a System to a Flow of this Integration by the Flow's role, until Save: a Source Flow's System sends to it, an
   * Action Flow asks its System, a Sink Flow sends to its System. The System is picked from the Gateway's, those on the
   * canvas included, or created; one not on the canvas yet is placed beside the Flow, where the line reads best.
   */
  async attachSystem(node: NodeView): Promise<void> {
    if (node.foreign || this.saving()) {
      return;
    }
    const { direction, side, label } = SYSTEM_BY_ROLE[node.role];
    const placedIds = this.placements().map(placement => placement.systemId);
    const choice = await placeASystem(this.modalService, placedIds, { title: `${label} to ${node.name}`, action: 'Add' });
    const system = choice === 'new' ? await openSystemDialog(this.modalService) : choice;
    const flowPosition = this.positions().get(node.id);
    if (!system || !flowPosition || this.saving()) {
      return;
    }
    this.allSystems.update(all => new Map(all).set(system.id!, system));
    // Placing the System and drawing its line are one step.
    this.recorded(() => {
      if (!this.placements().some(placement => placement.systemId === system.id)) {
        this.place(system, systemSpotBeside(flowPosition, side, this.positions(), this.systemPositions()));
      }
      this.editedLines(drawSystemLine(this.placements(), { systemId: system.id!, flowId: node.id, direction }, node.name));
    });
    // Beside a Flow near the edge, the System lands out of sight; once drawn, it is brought into view.
    const nodeId = `system-${system.id}`;
    afterNextRender(
      { read: () => this.reveal(nodeId, this.area?.nativeElement.querySelector<HTMLElement>(`[data-f-node-id="${nodeId}"]`), false) },
      { injector: this.injector },
    );
  }

  /**
   * Places a System at `at` or, without it, where the layout puts one without lines, right of the Flows, and keeps
   * that spot for Save. One taken off since the last save comes back as it was saved, with its lines, and its place
   * unless `at` says otherwise.
   */
  private place(system: ISystem, at?: NodePosition): void {
    const id = system.id!;
    const saved = this.savedPlacements().find(placement => placement.systemId === id);
    const drawn = new Set(this.graph()!.nodes.map(node => node.flow.id!));
    this.recorded(() => {
      this.placements.update(all => [...all, systemToPlace(system, saved, drawn)]);
      const spot = at ?? this.systemPositions().get(id)!;
      this.placements.update(all => all.map(placement => (placement.systemId === id ? { ...placement, ...spot } : placement)));
    });
    this.refusal.set(undefined);
  }

  /** A System's name, description and website are the same on every canvas, so Edit stores them at once, not with Save. */
  async editSystem(shown: SystemView): Promise<void> {
    const { id, name, description, url } = shown;
    const system = await openSystemDialog(this.modalService, { id, name, description, url });
    if (!system) {
      return;
    }
    const renamed = (all: ISystemPlacement[]): ISystemPlacement[] =>
      all.map(placement =>
        placement.systemId === system.id
          ? { ...placement, name: system.name, description: system.description, url: system.url }
          : placement,
      );
    this.savedPlacements.update(renamed);
    this.placements.update(renamed);
    this.history.map(state => ({ ...state, placements: renamed(state.placements) }));
    this.allSystems.update(all => new Map(all).set(system.id!, { ...all.get(system.id!), ...system }));
  }

  /** Takes a System off this canvas, with its lines, until Save; the System itself stays in the Gateway. */
  removeSystem(id: number): void {
    if (this.saving()) {
      return;
    }
    this.recorded(() => this.placements.update(all => all.filter(placement => placement.systemId !== id)));
    this.selectedSystemId.set(undefined);
    this.refusal.set(undefined);
  }

  /** Keeps where the user dropped Flows and Systems, in whole pixels; a drop where one already stands changes nothing. */
  onMoveNodes(event: FMoveNodesEvent): void {
    // A drag can still end after a save began, which then drops every move as saved.
    if (this.saving()) {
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
    const moved = dropped(this.positions(), 'flow-');
    const systems = new Map(dropped(this.systemPositions(), 'system-'));
    this.recorded(() => {
      if (moved.length) {
        this.moves.update(moves => new Map([...moves, ...moved]));
      }
      if (systems.size) {
        this.placements.update(all =>
          all.map(placement => (systems.has(placement.systemId) ? { ...placement, ...systems.get(placement.systemId) } : placement)),
        );
      }
    });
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
    await this.drawChannelOf({ from: from.flowId, wayOutId: from.wayOutId, to });
  }

  /** Draws a Channel, after a yes where it needs one, or shows why it can't be drawn; whether it was drawn. */
  private async drawChannelOf(draw: ChannelDraw): Promise<boolean> {
    this.refusal.set(undefined);
    const drawn = (given: ChannelDraw): ChannelEditResult =>
      drawChannel(this.flows(), this.handlers(), given, this.routes(), this.brokers());
    let result = this.outsideThisIntegration(draw) ?? drawn(draw);
    if (result.outcome === 'question') {
      const answer = await this.askDraw(result);
      if (!answer) {
        return false;
      }
      result = drawn({ ...draw, ...answer, confirmed: true });
    }
    this.edited(result);
    return result.outcome === 'done';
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
      this.recorded(() => {
        this.pinned.set(this.positions());
        this.flows.set(result.flows);
      });
    } else if (result.outcome === 'refused') {
      const { reason, endpoint } = result;
      this.refusal.set(endpoint ? { reason, endpoint } : { reason });
    }
  }

  private canvasState(): CanvasState {
    return {
      flows: this.flows(),
      placements: this.placements(),
      moves: this.moves(),
      chosenRoles: this.chosenRoles(),
      pinned: this.pinned(),
    };
  }

  /** Runs an edit as one undo step, kept only when it changed something; the edits it makes inside join that step. */
  private recorded(edit: () => void): void {
    this.history.begin(this.canvasState());
    try {
      edit();
    } finally {
      this.history.end(this.canvasState());
    }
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

  /** A panel whose Channel, System or line is gone closes by itself. */
  private restore(state: CanvasState | undefined): void {
    if (state) {
      this.flows.set(state.flows);
      this.placements.set(state.placements);
      this.moves.set(state.moves);
      this.chosenRoles.set(state.chosenRoles);
      this.pinned.set(state.pinned);
      this.refusal.set(undefined);
    }
  }

  /**
   * Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo (Cmd on a Mac), as in the Flow editor, but not while typing. The browser
   * never gets them, as its own undo would take back text typed earlier in a field.
   */
  onHistoryKey(event: Event): void {
    if (this.testMode()) {
      return;
    }
    if (!(event instanceof KeyboardEvent) || !(event.ctrlKey || event.metaKey) || event.altKey || isTypingTarget(event.target)) {
      return;
    }
    const key = event.key?.toLowerCase();
    if (key !== 'z' && key !== 'y') {
      return;
    }
    event.preventDefault();
    if (this.modalService.hasOpenModals()) {
      return;
    }
    if (key === 'z' && !event.shiftKey) {
      this.undo();
    } else {
      this.redo();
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

  /** The name is required: once the user empties it, or tries to save without one, the field says so. */
  nameInvalid(): boolean {
    return this.nameControl.invalid && (this.nameControl.dirty || this.nameSubmitted());
  }

  save(): void {
    // Save is always enabled, as in the editors; with nothing to save it does nothing.
    if (!this.unsaved()) {
      return;
    }
    // The canvas shows why a save failed.
    this.saveRequest().subscribe({ error: () => undefined });
  }

  /** The canvas first and then the name, each only when changed; nothing is saved without a name, as in the editors. */
  private saveRequest(): Observable<void> {
    // A rename, new notes or an attached Mapper store the whole Flow as it was read, Steps included, so a save meanwhile could lose its Step changes.
    if (this.storing()) {
      return EMPTY;
    }
    if (this.nameControl.invalid) {
      this.nameSubmitted.set(true);
      return throwError(() => new Error('Name the Integration to save it.'));
    }
    const canvas = this.canvasChanged() || !this.nameChanged() ? this.canvasSaveRequest() : of(undefined);
    this.saving.set(true);
    return canvas.pipe(
      switchMap(() => (this.nameChanged() ? this.nameSaveRequest() : of(undefined))),
      takeUntil(this.left),
      finalize(() => this.saving.set(false)),
    );
  }

  /**
   * Saves where every Flow of this Integration is shown, the roles chosen, every Flow a Channel change touched and, once Systems were
   * placed, moved or removed or lines changed, every System on the canvas with its lines, in one request, so the picture that comes back is the one the
   * user sees. After a save that changed Flows or Systems everything is read again, still as part of the save, so new
   * Steps and placements get their real ids before the next edit.
   */
  private canvasSaveRequest(): Observable<void> {
    const graph = this.graph()!;
    // Flows deleted on the canvas are already gone from the graph, so they don't refuse the save that deletes them.
    const refusal = saveRefusal(graph, !!this.integration()?.standalone);
    if (refusal) {
      this.saveError.set(refusal);
      return throwError(() => new Error(refusal));
    }
    const shown = this.positions();
    const flows = graph.nodes.filter(node => !node.foreign).map(({ flow }) => ({ id: flow.id!, ...shown.get(flow.id!)! }));
    const changedFlows = changedFlowsToSave(this.savedFlows(), this.flows(), this.handlers(), this.schemas.pathRule);
    const systems = systemsToSave(this.savedPlacements(), this.placements(), this.systemPositions());
    const roles = rolesToSave(this.savedFlows(), this.chosenRoles());
    const deletedFlows = this.deletedFlowIds();
    return this.stoppedToDelete(deletedFlows).pipe(
      switchMap(() =>
        this.integrationService.saveCanvas(graph.integrationId, flows, changedFlows, systems, roles, deletedFlows).pipe(
          tap({
            next: () => this.saved(flows, changedFlows, roles, systems),
            error: (error: HttpErrorResponse) => {
              const detail: unknown = error.error?.detail;
              this.saveError.set(`The changes could not be saved.${typeof detail === 'string' && detail ? ` ${detail}` : ''}`);
            },
          }),
        ),
      ),
      switchMap(() => (changedFlows.length || systems || deletedFlows.length ? this.read() : of(undefined))),
    );
  }

  /** Into the Integration as last read, which a canvas save just before may have read again. */
  private nameSaveRequest(): Observable<void> {
    const integration = this.integration()!;
    const name = this.nameControl.value.trim();
    return this.integrationService.update({ ...integration, name }).pipe(
      tap({
        next: response => {
          this.integration.set(response.body ?? { ...integration, name });
          this.saveError.set(undefined);
        },
        error: (error: HttpErrorResponse) => {
          const detail: unknown = error.error?.detail;
          this.saveError.set(`The name could not be saved.${typeof detail === 'string' && detail ? ` ${detail}` : ''}`);
        },
      }),
      map(() => undefined),
    );
  }

  /**
   * Reads the status of each Flow to delete again, as the Flows list's delete does, as it may have been started since
   * this page saw it stopped; one that runs, or whose status can't be read, refuses the save.
   */
  private stoppedToDelete(ids: number[]): Observable<unknown> {
    if (!ids.length) {
      return of(undefined);
    }
    const nameOfSaved = (id: number): string => nameOf(this.savedFlows().find(flow => flow.id === id)!);
    const refuse = (reason: string): Observable<never> => {
      this.saveError.set(reason);
      return throwError(() => new Error(reason));
    };
    return forkJoin(
      ids.map(id =>
        this.flowService.getFlowStatus(id).pipe(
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

  /**
   * The Flows hold the saved places and Steps from now on, so nothing jumps back while the changes are cleared. A
   * running Flow keeps running what it was started with, so a changed one is marked until it is stopped; a move
   * changes nothing it runs.
   */
  private saved(
    places: { id: number; x: number; y: number }[],
    changedFlows: ChangedFlow[],
    roles: RoleToSave[],
    systems?: PlacementToSave[],
  ): void {
    const placed = new Map(places.map(place => [place.id, place]));
    const chosen = new Map(roles.map(({ id, type }) => [id, type]));
    const flows = this.flows().map(flow => withRole(withPlace(flow, placed.get(flow.id!)), chosen.get(flow.id!)));
    this.savedFlows.set(flows);
    this.flows.set(flows);
    // A pin may still hold where a Flow stood before it was moved, and would win over the place just saved.
    this.pinned.update(pinned => new Map([...pinned, ...places.map(({ id, x, y }): [number, NodePosition] => [id, { x, y }])]));
    this.moves.set(new Map());
    this.chosenRoles.set(new Map());
    // What is saved can't be undone, and the read after a save gives new Steps their ids.
    this.history.clear();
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

  /**
   * Leaving with Flows moved, roles chosen, Channels changed or Systems or their lines changed but not saved asks first, as the editors do.
   * Opening a Flow's, API's or Mapper's editor from here saves first instead: the user only wants to edit it.
   */
  async canDeactivate(target?: string): Promise<boolean> {
    if (!this.unsaved()) {
      return true;
    }
    if (target !== undefined && opensAnEditor(target)) {
      return this.saveToLeave();
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'This Integration has changes that are not saved yet.', [
      { value: 'stay', label: 'Keep editing', style: 'secondary' },
      { value: 'leave', label: 'Leave without saving', style: 'danger' },
      { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
    ]);
    if (choice === 'save') {
      return this.saveToLeave();
    }
    return choice === 'leave';
  }

  /** Leaves only once everything is saved; a failed save keeps the user here, with the reason on the canvas. */
  private saveToLeave(): Promise<boolean> {
    if (this.storing()) {
      this.refusal.set({ reason: 'The changes are still being saved. Try again once they are.' });
      return Promise.resolve(false);
    }
    return firstValueFrom(this.saveRequest()).then(
      () => true,
      () => false,
    );
  }

  /**
   * Fits the picture into view when it first appears, and keeps fitting it after a Flow is added and when the canvas
   * area changes size, until the user pans or zooms; after that the view stays where the user put it, until Fit.
   */
  onFullRendered(): void {
    if (!this.fitted) {
      this.fitted = true;
      this.fit();
      // The area is drawn anew for each Integration opened, so the one of this picture is watched. A fit moves the
      // picture within the area and never changes its size, so it can't set off another fit.
      this.resizes?.disconnect();
      this.resizes = new ResizeObserver(() => this.fitUnlessMoved());
      if (this.area) {
        this.resizes.observe(this.area.nativeElement);
      }
    }
  }

  /** Foblex tells only of the user's pans and zooms: the canvas's own moves are made without fCanvasChange. */
  onViewMoved(): void {
    this.viewMoved = true;
  }

  /**
   * Brings every Flow into view, shrinking the picture when needed but never magnifying it. The view is the canvas's
   * again, so the Fit button hands it back after the user moved it.
   */
  fit(): void {
    this.viewMoved = false;
    this.canvas?.fitToScreen({ x: FIT_PADDING, y: FIT_PADDING }, false, false, 1);
  }

  /** Fits once the change is drawn, so a new card or a narrower area is measured; never once the user moved the view. */
  private fitUnlessMoved(): void {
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
}

/** The server's reason for a refusal, or the reason a step before the request gave, else the fallback. */
function reasonOf(error: unknown, fallback: string): string {
  const detail: unknown = error instanceof HttpErrorResponse ? error.error?.detail : error instanceof Error ? error.message : undefined;
  return typeof detail === 'string' && detail ? detail : fallback;
}

/** Whether the pointer stayed about where it was pressed, so the browser's click is a click and not the end of a pan. */
function stayedPut(event: MouseEvent, pressed: { x: number; y: number } | undefined): boolean {
  return !pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= CLICK_SLACK;
}

/**
 * Test, and its Stats tab, from the query parameters. `view=stats` is the address the Stats view had, so links and
 * bookmarks to it open Test's Stats tab.
 */
function canvasView(view: string | undefined, tab: string | undefined): { test: boolean; stats: boolean } {
  const stats = view === 'stats' || (view === 'test' && tab === 'stats');
  return { test: stats || view === 'test', stats };
}

function without<T>(all: Map<number, T>, id: number): Map<number, T> {
  const rest = new Map(all);
  rest.delete(id);
  return rest;
}
