import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';
import { Location, NgClass } from '@angular/common';
import { Params, Router, RouterLink } from '@angular/router';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbDropdownModule, NgbModal, NgbOffcanvas, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';
import { EMPTY, Observable, Subject, catchError, forkJoin, map, merge, of, switchMap, timer } from 'rxjs';

import { Components } from 'app/shared/camel/component-type';
import { EditorMode, EditorName, EditorPath, ModeToggle, PathMenu } from 'app/shared/editor';
import { isRunShortcut, isStopShortcut } from 'app/shared/keyboard';
import { StatusControlsTone } from 'app/shared/table';
import { IIntegration } from 'app/shared/model/integration.model';

import { DesignerSelection } from '../designer/flow-canvas.component';
import { FlowService } from '../flow.service';
import { opensOnCanvas } from '../designer/flow-graph';
import { integrationPath, pathMenus } from '../flow-path';
import {
  FlowAction,
  FlowFailure,
  RuntimeStatus,
  countLabel,
  failureOfError,
  flowEventOf,
  flowFailureOf,
  flowStatusView,
  hasRun,
  runtimeStatusOf,
  testMessageBlocked,
} from '../flow-status';
import { FlowRowAlerts } from '../flow-row-alerts.component';
import { FlowAlertsDrawerComponent } from '../flow-alerts-drawer.component';
import { FlowLogDrawerComponent } from '../flow-log-drawer.component';
import { CamelRouteDrawerComponent } from '../camel-route-drawer.component';
import { GatewayStageService } from 'app/entities/integration/gateway-stage.service';
import { confirmOnProduction } from './confirm-dialog.component';
import { stepParam } from './step-page';

const POLL_INTERVAL = 10000;

export type { EditorMode };

/** Something in the Draft list: which Step or Branch it is on, what to do, and what to select to do it. */
export interface DraftProblem {
  where: string;
  message: string;
  selection: DesignerSelection;
}

const TONE_CLASS: Record<StatusControlsTone, string> = {
  default: 'btn-fx-secondary',
  started: 'btn-fx-success',
  paused: 'btn-fx-warning',
  failed: 'btn-fx-danger',
};

/**
 * The one header row of every Flow editor: the Flow's name, its counters and Alerts, and the actions to save, start or
 * stop the Flow and send it a test message. The colour of Start/Stop shows the Flow status.
 *
 * The visual editor has two modes instead, switched with a toggle: Design saves the Flow or saves and tests it; Test
 * starts, pauses and stops the saved Flow, like the Flows list.
 */
/**
 * The page to go back to from the `returnTo` query parameter: only a path of this app, so a link can't send the user
 * elsewhere. The Flows page when there is none.
 */
export function returnPath(param: string | null | undefined): string {
  return param?.startsWith('/') && !param.startsWith('//') && !param.includes('\\') ? param : '/flow';
}

/** The id of the Integration whose canvas `path` is, in any view, or null for any other page. */
export function integrationCanvasOf(path: string): number | null {
  const match = /^\/integrations\/(\d+)$/.exec(path.split('?')[0]);
  return match ? Number(match[1]) : null;
}

@Component({
  selector: 'jhi-flow-editor-header',
  templateUrl: './flow-editor-header.component.html',
  imports: [
    NgClass,
    RouterLink,
    FontAwesomeModule,
    NgbDropdownModule,
    NgbTooltip,
    FlowRowAlerts,
    EditorName,
    EditorPath,
    ModeToggle,
    PathMenu,
  ],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class FlowEditorHeaderComponent {
  readonly nameControl = input.required<FormControl<string>>();
  /**
   * The page the editor was opened from: the Flows, an Integration's canvas or an API. Only an API gets a back arrow;
   * the breadcrumb already leads to the Integration and the sidebar to the Flows.
   */
  readonly returnTo = input('/flow');
  /** The name of the API `returnTo` is, which the Flow handles an Operation of. */
  readonly returnName = input<string | undefined>();
  /**
   * The Integration the Flow belongs to, or a new Flow goes to, which the breadcrumb leads to. The breadcrumb shows once
   * its name is known.
   */
  readonly integration = input<IIntegration | undefined>();
  readonly backToApi = computed(() => this.returnTo() !== '/flow' && integrationCanvasOf(this.returnTo()) === null);
  readonly backLabel = computed(() => {
    const name = this.returnName();
    return name ? `Back to API '${name}'` : 'Back to the API';
  });
  /** The return path with its query, such as the Operation to open, as a link. */
  readonly backLink = computed(() => this.router.parseUrl(this.returnTo()));
  /** Opened from this Integration's canvas, the breadcrumb leads back to the view it was opened from, such as Test's Stats tab. */
  readonly integrationQuery = computed(() =>
    integrationCanvasOf(this.returnTo()) === this.integration()?.id ? this.backLink().queryParams : {},
  );
  /**
   * Integrations / <Integration> before the Flow's name, once the Integration's name is known. In the Step editor the
   * Flow is a level up too: a link back to its canvas, before the Step's name. Each part has a menu of what is under it.
   */
  readonly path = computed(() => {
    const integration = this.integration();
    const flowId = this.flowId() ?? undefined;
    const open = flowId ? { id: flowId, query: this.flowQuery() } : undefined;
    const path = integration?.name ? integrationPath(integration, this.integrationQuery(), this.menus, open) : [];
    if (path.length && flowId && this.stepName() !== undefined) {
      const name = this.nameControl().value;
      const steps = this.menus.steps(flowId, name, this.flowQuery(), () => this.openStep());
      path.push({ label: name, link: ['/flow/editor', flowId], queryParams: this.flowQuery(), children: steps });
    }
    return path;
  });
  /** The Steps after the Flow's name while the canvas shows, a level down; a Camel route Flow has none. */
  readonly stepsMenu = computed(() => {
    const flowId = this.flowId();
    const onCanvas = this.stepName() === undefined && opensOnCanvas(this.flowQuery()['editor']);
    return flowId && onCanvas ? this.menus.steps(flowId, 'this Flow', this.flowQuery()) : undefined;
  });
  /** The saved Flow's id; a new Flow has none until it is saved. */
  readonly flowId = input<number | null | undefined>();
  /** The name of the Step open in the Step editor, which stands where the Flow's name does; undefined on the canvas. */
  readonly stepName = input<string | undefined>();
  /** The query of the Flow's own address, which the Flow in the path leads to. */
  readonly flowQuery = input<Params>({});
  /** Why the Flow is a Draft, or null when it is complete enough to run. */
  readonly draftReason = input<string | null>(null);
  /** Everything that keeps a visual Flow a Draft, listed behind the Draft badge. */
  readonly draftProblems = input<DraftProblem[]>([]);
  /** What may not be meant but doesn't keep the Flow from running, listed below the problems. */
  readonly draftWarnings = input<DraftProblem[]>([]);
  /** The Component of the Flow's Source, which a test message is sent to. */
  readonly sourceComponent = input<string | undefined>();
  /** The visual editor tests the Flow in its own Test panel instead of on the Send page. */
  readonly testInEditor = input(false);
  /** The header of the visual editor, with its Design/Test toggle. */
  readonly modes = input(false);
  readonly mode = input<EditorMode>('design');
  /** What the toggle calls the editing mode: Design in the visual editor, Code in the Route editor. */
  readonly designLabel = input('Design');
  readonly designIcon = input<IconProp>('pencil-alt');
  readonly saving = input(false);
  /** The Flow has edits that are not saved yet. */
  readonly unsaved = input(false);
  /** The last save succeeded and nothing changed since. */
  readonly saved = input(false);
  /** Whether the user tried to save, after which a missing name is an error rather than a hint. */
  readonly submitted = input(false);

  readonly save = output<void>();
  readonly saveAndStart = output<void>();
  /** Saves the running Flow and restarts it, so the change takes effect; Save alone keeps it on its previous configuration. */
  readonly saveAndRestart = output<void>();
  /** Save & close: saves the Flow and goes back to the Manage page. */
  readonly saveAndReturn = output<void>();
  /** Send a message to this Flow was clicked in the visual editor, which opens its Test panel. */
  readonly testRequested = output<void>();
  /** Ctrl+Enter was pressed in an editor with modes: save, start and test the Flow, as Run in the Tester does. */
  readonly runRequested = output<void>();
  /** The toggle, or its T key, asks for the other mode. */
  readonly modeChange = output<EditorMode>();
  /** A problem in the Draft list was clicked: the editor selects its Step or Branch. */
  readonly problemSelected = output<DraftProblem>();

  readonly status = signal<RuntimeStatus>('inactive');
  readonly ran = signal(false);
  readonly completed = signal<number | null>(null);
  readonly failed = signal<number | null>(null);
  readonly alerts = signal(0);
  readonly busy = signal(false);
  /** Why the Flow last failed to start or stop, shown behind the Error badge; null when it didn't. */
  readonly failure = signal<FlowFailure | null>(null);
  /** The Flow was saved since this editor last started it. */
  private readonly savedSinceStart = signal(false);

  /**
   * A save finished with nothing left unsaved, and nothing changed since: the header says Saved until the next change.
   * A save that failed leaves the changes unsaved, so it never says Saved.
   */
  readonly justSaved = signal(false);

  readonly state = computed(() => flowStatusView(this.status(), this.draftReason() !== null));
  readonly toneClass = computed(() => (this.flowId() ? TONE_CLASS[this.state().tone] : 'btn-fx-secondary'));
  readonly running = computed(() => this.status() === 'active' || this.status() === 'paused');
  /** The running Flow is older than the saved one: it keeps its previous configuration until it is restarted. */
  readonly outdated = computed(() => this.running() && this.savedSinceStart());
  readonly completedLabel = computed(() => countLabel(this.completed(), this.ran()));
  readonly failedLabel = computed(() => countLabel(this.failed(), this.ran()));
  readonly issueCount = computed(() => {
    const count = this.draftProblems().length;
    return `${count} ${count === 1 ? 'issue' : 'issues'}`;
  });
  readonly draftLabel = computed(
    () => `Draft: ${this.issueCount()} ${this.draftProblems().length === 1 ? 'keeps' : 'keep'} this Flow from running. Show them`,
  );

  /** Why the Flow can't be started now, or null when it can. */
  readonly startBlocked = computed(() => {
    if (this.draftReason() !== null) {
      return `This Flow is a Draft: ${this.draftReason()}`;
    }
    return this.flowId() ? null : 'Save the Flow first.';
  });

  /** Why no test message can be sent now, or null when it can. */
  readonly testMessageBlocked = computed(() => {
    if (this.testInEditor()) {
      // The Test panel says itself why it can't run yet.
      return null;
    }
    const source = this.sourceComponent();
    return testMessageBlocked(
      this.status(),
      source ? (this.components.types.find(type => type.name === source) ?? { name: source }) : null,
    );
  });

  shows(action: FlowAction): boolean {
    return this.state().controls.includes(action);
  }

  disabled(action: FlowAction): boolean {
    return this.state().disabled.includes(action);
  }

  /**
   * Why the toggle can't switch now, or null when it can: a Draft can't run, so it can't be tested until it is
   * complete. Switching to Test saves the Flow automatically when needed; back to Design is always possible.
   */
  readonly toggleBlocked = computed(() => {
    if (this.saving()) {
      return 'Saving…';
    }
    return this.mode() === 'design' ? this.draftBlocked() : null;
  });

  /** Why a Draft can't be tested or run, or null when the Flow isn't one. */
  readonly draftBlocked = computed(() => {
    if (this.draftReason() === null) {
      return null;
    }
    return this.draftProblems().length
      ? `Finish the Draft to test it: ${this.issueCount()}. Click Draft to see them.`
      : `This Flow is a Draft: ${this.draftReason()}`;
  });

  /** The name is required: once the user empties it, or tries to save without one, the field says so. */
  nameInvalid(): boolean {
    const name = this.nameControl();
    return name.invalid && (name.dirty || this.submitted());
  }

  private readonly flowService = inject(FlowService);
  private readonly components = inject(Components);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly menus = pathMenus();
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly modals = inject(NgbModal);
  private readonly gatewayStage = inject(GatewayStageService);
  private readonly nameField = viewChild(EditorName);
  private readonly refresh = new Subject<void>();

  constructor() {
    toObservable(this.flowId)
      .pipe(
        switchMap(id => (id ? merge(timer(0, POLL_INTERVAL), this.refresh).pipe(switchMap(() => this.readRuntime(id))) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe();
    // Followed on every change rather than when shown, as Saving… hides it while a save runs.
    let wasSaving = false;
    effect(() => {
      const saving = this.saving();
      const unsaved = this.unsaved();
      this.justSaved.update(saved => !saving && !unsaved && (wasSaving || saved));
      wasSaving = saving;
    });
  }

  /** The Step open in the Step editor, from the address, which the Flow editor writes without the router. */
  private openStep(): string | undefined {
    return stepParam(this.router.parseUrl(this.location.path()).queryParams);
  }

  focusName(): void {
    this.nameField()?.focus();
  }

  /**
   * Ctrl+Enter (Cmd+Enter) does what Run in the Tester does in an editor with modes; elsewhere what Save & start does, or
   * Save & restart while the Flow runs. Ctrl+Shift+Enter stops the Flow. Like Ctrl+S they also work while typing in a
   * field or code editor, and only when their button is enabled. A dialog or drawer on top of the editor keeps the keys.
   * The T key belongs to the mode toggle.
   */
  onKeydown(event: KeyboardEvent): void {
    const covered = this.modals.hasOpenModals() || this.offcanvas.hasOpenOffcanvas();
    const run = isRunShortcut(event);
    if ((!run && !isStopShortcut(event)) || covered) {
      return;
    }
    event.preventDefault();
    if (this.busy() || (run && this.saving())) {
      return;
    }
    if (!run) {
      if (this.running()) {
        this.stop();
      }
    } else if (this.modes()) {
      if (this.draftReason() === null) {
        this.runRequested.emit();
      }
    } else if (this.running()) {
      this.saveAndRestart.emit();
    } else if (this.draftReason() === null) {
      this.saveAndStart.emit();
    }
  }

  /** Starts the saved Flow, then calls `then`. When the start fails the Flow shows the Error status. */
  start(id = this.flowId(), then?: () => void): void {
    if (!id) {
      return;
    }
    this.run(this.flowService.configureAndStart(id), () => this.started(then));
  }

  /** Restarts the saved Flow with its saved configuration, then calls `then`. */
  restart(id = this.flowId(), then?: () => void): void {
    if (id) {
      this.run(this.flowService.configureAndRestart(id), () => this.started(then));
    }
  }

  /** The editor saved the Flow: one that runs keeps its previous configuration until it is restarted. */
  markSaved(): void {
    this.savedSinceStart.set(true);
  }

  /**
   * Makes the runtime run the saved Flow, then calls `ready`: starts a stopped Flow, restarts one that was saved since
   * it started (on stage Production after the user confirms it) and resumes a paused one. A start that fails doesn't
   * get to `ready`.
   */
  ensureCurrent(id: number | null | undefined, ready: () => void): void {
    if (!id || this.busy()) {
      return;
    }
    if (!this.running()) {
      this.start(id, ready);
    } else if (this.outdated()) {
      confirmOnProduction(this.modals, this.gatewayStage.production(), 'restart', this.nameControl().value, () => this.restart(id, ready));
    } else if (this.status() === 'paused') {
      this.run(this.flowService.resume(id), ready);
    } else {
      ready();
    }
  }

  private started(then?: () => void): void {
    this.savedSinceStart.set(false);
    then?.();
  }

  /** Stops the Flow; on stage Production after the user confirms it. */
  stop(): void {
    const id = this.flowId();
    if (id) {
      confirmOnProduction(this.modals, this.gatewayStage.production(), 'stop', this.nameControl().value, () =>
        this.run(this.flowService.stop(id)),
      );
    }
  }

  /** Restart clicked in the status controls; on stage Production it asks first. */
  confirmRestart(): void {
    confirmOnProduction(this.modals, this.gatewayStage.production(), 'restart', this.nameControl().value, () => this.restart());
  }

  pause(): void {
    const id = this.flowId();
    if (id) {
      this.run(this.flowService.pause(id));
    }
  }

  resume(): void {
    const id = this.flowId();
    if (id) {
      this.run(this.flowService.resume(id));
    }
  }

  /** Opens the Alerts drawer. Clearing them also clears the Error: the Flow is then just stopped. */
  openAlerts(): void {
    const id = this.flowId();
    if (id) {
      FlowAlertsDrawerComponent.open(this.offcanvas, { id, name: this.nameControl().value }, () => {
        this.alerts.set(0);
        this.failure.set(null);
        if (this.status() === 'inactiveError') {
          this.status.set('inactive');
        }
      });
    }
  }

  openLog(): void {
    const id = this.flowId();
    if (id) {
      FlowLogDrawerComponent.open(this.offcanvas, { id, name: this.nameControl().value });
    }
  }

  /** Shows the Camel route the runtime built for the Flow. */
  openCamelRoute(): void {
    const id = this.flowId();
    if (id) {
      CamelRouteDrawerComponent.open(this.offcanvas, { id, name: this.nameControl().value });
    }
  }

  sendTestMessage(): void {
    if (this.testInEditor()) {
      this.testRequested.emit();
      return;
    }
    this.router.navigate(['/flow/message-sender'], { queryParams: { flowId: this.flowId() } });
  }

  /** Does a start, stop, pause or resume and shows what the runtime answered; `then` is called when it didn't fail. */
  private run(action: Observable<HttpResponse<string>>, then?: () => void): void {
    this.busy.set(true);
    action.subscribe({
      next: response => {
        const failure = flowFailureOf(response.body);
        this.busy.set(false);
        this.failure.set(failure);
        this.status.set(failure ? 'inactiveError' : runtimeStatusOf(flowEventOf(response.body)));
        this.ran.set(true);
        this.refresh.next();
        if (!failure) {
          then?.();
        }
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.failure.set(failureOfError(error.error));
        this.status.set('inactiveError');
        this.ran.set(true);
        // The failure is an Alert now: count it.
        this.refresh.next();
      },
    });
  }

  private readRuntime(id: number): Observable<void> {
    return forkJoin([this.flowService.getFlowStatus(id), this.flowService.getFlowAlertsPage(id, 0, 0)]).pipe(
      switchMap(([status, alerts]) => {
        const reported = runtimeStatusOf(status.body);
        // A failed start stays an Error until the Flow runs again; the runtime itself may only report it as stopped.
        if (!(this.status() === 'inactiveError' && reported === 'inactive')) {
          this.status.set(reported);
        }
        if (reported === 'active' || reported === 'paused') {
          this.failure.set(null);
        }
        this.ran.set(this.ran() || hasRun(status.body));
        this.alerts.set(alerts.body?.total ?? 0);
        return this.ran() ? this.flowService.getFlowTransactions(id) : of(null);
      }),
      map(transactions => {
        if (transactions) {
          this.completed.set(transactions.body?.flow?.completed ?? null);
          this.failed.set(transactions.body?.flow?.failed ?? null);
        }
      }),
      catchError(() => EMPTY),
    );
  }
}
