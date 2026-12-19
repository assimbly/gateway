import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectorRef, Component, OnChanges, OnDestroy, OnInit, SimpleChanges, inject, output, input } from '@angular/core';
import { RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbModal, NgbOffcanvas, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { Flow, IFlow } from 'app/shared/model/flow.model';
import { editorParam, isDraft, loadFlowGraph, opensOnCanvas } from './designer/flow-graph';
import { FlowService, IFlowStats } from './flow.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { FlowDeleteDialogComponent } from 'app/entities/flow/flow-delete-dialog.component';
import { FlowMoveDialogComponent } from './flow-move-dialog.component';

import { Step } from 'app/shared/model/step.model';
import { StepService } from '../step/step.service';
import { IntegrationService } from '../integration/integration.service';
import { AccountService } from 'app/core/auth/account.service';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';

import { OverviewView } from 'app/shared/filter';
import { OverflowActionDirective, RowActions, StatusControls, Truncate } from 'app/shared/table';
import { FlowRowAlerts } from './flow-row-alerts.component';
import { FlowRowStats } from './flow-row-stats.component';
import { FlowStatsSection, flowStatsSections } from './flow-stats';
import {
  FlowAction,
  FlowFailure,
  FlowRuntime,
  FlowStatusView,
  RuntimeStatus,
  countLabel,
  failureOfError,
  firstRouteStepOf,
  flowEventOf,
  flowFailureOf,
  flowStatusView,
  flowTypeLabel,
  hasRun,
  polledStatus,
  sourceStepOf,
  testMessageBlocked,
} from './flow-status';
import { Components } from 'app/shared/camel/component-type';
import { ComponentSchemas } from './component-schemas.service';
import { FlowAlertsDrawerComponent } from './flow-alerts-drawer.component';
import { FlowLogDrawerComponent } from './flow-log-drawer.component';

import { Router } from '@angular/router';
import dayjs from 'dayjs/esm';

import { HttpContext, HttpResponse } from '@angular/common/http';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { forkJoin, Observable, Subscription, switchMap, tap } from 'rxjs';
import { GatewayStageService } from 'app/entities/integration/gateway-stage.service';
import { confirmOnProduction } from './editor/confirm-dialog.component';

/** A status reading that fails is not reported as an error: the row keeps what it shows. */
const POLL_CONTEXT = new HttpContext().set(HANDLES_OWN_ERRORS, true);

enum Status {
  active = 'active',
  paused = 'paused',
  inactive = 'inactive',
  inactiveError = 'inactiveError',
}

@Component({
  selector: '[jhi-flow-row]',
  templateUrl: './flow-row.component.html',
  imports: [
    NgTemplateOutlet,
    RouterModule,
    FontAwesomeModule,
    NgbDropdownModule,
    NgbTooltip,
    RowActions,
    OverflowActionDirective,
    StatusControls,
    Truncate,
    FlowRowAlerts,
    FlowRowStats,
  ],
})
export class FlowRowComponent implements OnInit, OnChanges, OnDestroy {
  private flowService = inject(FlowService);
  private stepService = inject(StepService);
  private integrationService = inject(IntegrationService);
  private modalService = inject(NgbModal);
  private readonly gatewayStage = inject(GatewayStageService);
  private router = inject(Router);
  private eventManager = inject(EventManager);
  private changeDetector = inject(ChangeDetectorRef);

  readonly flow = input.required<Flow>();
  /** The API and Operation this Flow handles, when it is a Handler Flow. */
  readonly handler = input<IApiHandler>();
  /** The name of the Flow's Integration; undefined when the list has no Integration column, so the row has no cell for it. */
  readonly integrationName = input<string>();
  /** Whether the host is a table row, which gets cells, or a tile of the Tiles view. */
  readonly view = input<OverviewView>('list');
  /** The Flow's runtime state, each time it changes. */
  readonly runtimeChange = output<FlowRuntime>();

  steps: Array<Step> = [new Step()];
  fromStep: Array<Step> = [];
  toSteps: Array<Step> = [];
  errorStep: Step = new Step();
  responseSteps: Array<Step> = [];

  public isFlowStarted!: boolean;
  public isFlowRestarted!: boolean;

  public isFlowPaused!: boolean;
  public isFlowResumed!: boolean;

  public isFlowStopped!: boolean;
  public disableActionBtns!: boolean;
  /** A Flow designed on the canvas that is still incomplete; it can't be started. */
  public isDraft = false;
  /** Whether the Flow has run since the Gateway started; until then its counts show `—`. */
  public ran = false;

  public flowDetails!: string;
  public flowStatus!: string;
  public flowStatusError!: string;
  public isFlowStatusOK!: boolean;
  public flowStatsLoading = false;
  public flowStatsEmpty = false;
  public flowStatsSections: FlowStatsSection[] = [];
  /** The stats page that shows each Step's stats; only a Flow drawn on the canvas has one. */
  public detailsLink?: unknown[];
  public flowStatusButton!: string;
  public flowStartTime: any;
  public clickButton = false;

  /** Why the Flow last failed to start, stop, pause or resume; null when it didn't. */
  public failure: FlowFailure | null = null;

  public flowAlerts!: string;
  public numberOfAlerts: any;
  public showNumberOfItems!: number;
  public completedCount: number | null = null;
  public failedCount: number | null = null;

  fromStepTooltips: Array<string> = [];
  toStepsTooltips: Array<string> = [];
  errorStepTooltip!: string;
  responseStepTooltips: Array<string> = [];
  public statusFlow!: Status;
  public previousState!: string;
  public p = false;
  lastError!: string;

  flowRowID!: string;
  flowRowErrorStepID!: string;

  statusMessage: any;

  intervalTime: any;

  private readonly components = inject(Components);
  private readonly schemas = inject(ComponentSchemas);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly accountService = inject(AccountService);
  private destroyed = false;
  private readonly subscriptions = new Subscription();

  alreadyConnectedOnce = false;

  /**
   * The Flow editor, Send and an API's page are for an Admin; a plain user may operate the Flow but gets no link or
   * menu item that ends on access-denied.
   */
  get isAdmin(): boolean {
    return this.accountService.hasAnyAuthority('ROLE_ADMIN');
  }

  get state(): FlowStatusView {
    return flowStatusView(this.statusFlow, this.isDraft);
  }

  /** The Flow status in words; while an action of this row runs, what it is doing, such as Starting…. */
  get statusLabel(): string {
    return this.disableActionBtns ? `${this.flowStatus}…` : this.state.label;
  }

  shows(action: FlowAction): boolean {
    return this.state.controls.includes(action);
  }

  isDisabled(action: FlowAction): boolean {
    return this.state.disabled.includes(action);
  }

  /**
   * Why the ⋮ menu's Send is unavailable, or null when it can be sent. A Route Flow sends to its first
   * Route, whose `<from>` the list doesn't have: the Send page reads it.
   */
  get testMessageBlocked(): string | null {
    const flow = this.flow();
    const source = sourceStepOf(flow.steps)?.componentType;
    if (!source && firstRouteStepOf(flow.steps)) {
      return testMessageBlocked(this.statusFlow, { name: 'route' });
    }
    return testMessageBlocked(
      this.statusFlow,
      source ? (this.components.types.find(type => type.name === source) ?? { name: source }) : null,
    );
  }

  sendTestMessage(): void {
    this.router.navigate(['/flow/message-sender'], { queryParams: { flowId: this.flow().id } });
  }

  get typeLabel(): string {
    return flowTypeLabel(this.flow().editorType);
  }

  /** The `editor` query parameter that opens this Flow. */
  get editor(): string {
    return editorParam(this.flow().editorType);
  }

  count(value: number | null): string {
    return countLabel(value, this.ran);
  }

  run(action: FlowAction): void {
    switch (action) {
      case 'start':
        return this.start();
      case 'stop':
      case 'restart':
        return confirmOnProduction(this.modalService, this.gatewayStage.production(), action, this.flow().name ?? 'this Flow', () => {
          if (action === 'stop') {
            this.stop();
          } else {
            this.restart();
          }
          this.changeDetector.markForCheck();
        });
      case 'pause':
        return this.pause();
      case 'resume':
        return this.resume();
    }
  }

  ngOnInit() {
    this.setFlowStatusDefaults();
    const flow = this.flow();
    this.getStatus(flow.id!);

    this.detailsLink = opensOnCanvas(flow.editorType) ? ['/flow', flow.id, 'stats'] : undefined;
    this.steps = flow.steps!;
    this.getSteps();
    this.checkDraft();
    this.registerTriggeredAction();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // The Handler Flows are known after the rows are made; a Handler Flow is also a Draft while it doesn't answer.
    if (changes['handler'] && !changes['handler'].firstChange) {
      this.checkDraft();
    }
  }

  /** Why Delete is refused: a Handler Flow is deleted with its Operation. */
  get deleteBlocked(): string | null {
    const handler = this.handler();
    return handler
      ? `This Flow handles ${handler.method} ${handler.fullPath} of the API ${handler.apiName}. Delete that Operation instead; its Handler Flow goes with it.`
      : null;
  }

  /** Why Move to Integration is unavailable: the Gateway has only the Flow's own Integration. */
  get moveBlocked(): string | null {
    return this.integrationName() === undefined ? 'Add a second Integration to move this Flow to.' : null;
  }

  moveToIntegration(): void {
    const modalRef = this.modalService.open(FlowMoveDialogComponent, { backdrop: 'static', ariaLabelledBy: 'flow-move-dialog-title' });
    modalRef.componentInstance.flow = this.flow();
  }

  private checkDraft(): void {
    const flow = this.flow();
    if (opensOnCanvas(flow.editorType)) {
      const graph = loadFlowGraph(flow, this.handler());
      this.isDraft = isDraft(graph);
      // A Step with an empty required path part also makes a Draft, once its Component's schema is read.
      this.subscriptions.add(
        this.schemas.load(graph.steps.map(step => step.componentType)).subscribe(() => {
          const draft = isDraft(graph, this.schemas.pathRule);
          if (draft !== this.isDraft) {
            this.isDraft = draft;
            this.changeDetector.markForCheck();
          }
        }),
      );
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.subscriptions.unsubscribe();
  }

  pollMessages(): void {
    if (this.destroyed || this.statusFlow !== Status.active) {
      return;
    }
    this.loadFlowTransactions();
  }

  pollAlerts(): void {
    if (this.destroyed || !this.isFlowStarted) {
      return;
    }
    this.getFlowNumberOfAlerts(this.flow().id!);
  }

  /** Reads the status again, so a Flow that was started, stopped or paused elsewhere shows as it is now. */
  pollStatus(): void {
    if (this.destroyed || this.disableActionBtns) {
      return;
    }
    this.subscriptions.add(
      this.flowService.getFlowStatus(this.flow().id!, POLL_CONTEXT).subscribe({
        next: response => {
          // An action of this row that began meanwhile sets the status with its own answer.
          if (this.destroyed || this.disableActionBtns) {
            return;
          }
          const status = polledStatus(this.statusFlow, response.body);
          if (status !== null) {
            this.setFlowStatus(status);
          }
        },
        // A reading that fails keeps what the row shows; the next one is ten seconds away.
        error: () => undefined,
      }),
    );
  }

  /** Opens the Alerts drawer; once they are cleared the row's count goes to zero and an Error becomes Stopped. */
  openAlerts(): void {
    const flow = this.flow();
    FlowAlertsDrawerComponent.open(this.offcanvas, { id: flow.id!, name: flow.name, editorType: flow.editorType }, () => {
      this.failure = null;
      this.setFlowNumberOfAlerts(0);
      if (this.statusFlow === Status.inactiveError) {
        this.setFlowStatus('stopped');
      }
      this.changeDetector.detectChanges();
    });
  }

  /** Opens the drawer with what this Flow logged. */
  openLog(): void {
    FlowLogDrawerComponent.open(this.offcanvas, { id: this.flow().id!, name: this.flow().name });
  }

  getStatus(id: number) {
    this.clickButton = true;

    this.subscriptions.add(
      forkJoin(this.flowService.getFlowStatus(id), this.flowService.getFlowAlertsPage(id, 0, 0)).subscribe(
        ([flowStatus, flowAlertsPage]) => {
          if (this.destroyed) {
            return;
          }
          if (flowStatus.body != 'unconfigured') {
            this.setFlowStatus(flowStatus.body!);
          }
          this.setFlowNumberOfAlerts(flowAlertsPage.body?.total ?? 0);
        },
      ),
    );
  }

  setFlowStatusDefaults() {
    this.isFlowStatusOK = true;
    this.flowStatus = 'unconfigured';
    this.lastError = '';
    this.setFlowStatus(this.flowStatus, false);
  }

  getFlowStatus(id: number) {
    this.clickButton = true;
    this.subscriptions.add(
      this.flowService.getFlowStatus(id).subscribe(response => {
        if (!this.destroyed) {
          this.setFlowStatus(response.body!);
        }
      }),
    );
  }

  setFlowStatus(status: string, refreshView = true): void {
    switch (status) {
      case '':
      case 'unconfigured':
        this.statusFlow = Status.inactive;
        this.isFlowStarted = this.isFlowPaused = false;
        this.isFlowStopped = this.isFlowRestarted = this.isFlowResumed = true;
        this.flowStatusButton = `Stopped`;

        break;
      case 'started':
      case 'start':
        this.statusFlow = Status.active;
        this.isFlowPaused = this.isFlowStopped = this.isFlowRestarted = false;
        this.isFlowStarted = this.isFlowResumed = true;
        this.flowStatusButton = `Started`;
        this.getFlowAlertsPoll();

        break;
      case 'suspended':
      case 'suspend':
      case 'paused':
      case 'pause':
        this.statusFlow = Status.paused;
        this.isFlowResumed = this.isFlowStopped = this.isFlowRestarted = false;
        this.isFlowPaused = this.isFlowStarted = true;
        this.flowStatusButton = `Paused`;
        break;
      case 'resumed':
      case 'resume':
        this.statusFlow = Status.active;
        this.isFlowPaused = this.isFlowStopped = this.isFlowRestarted = false;
        this.isFlowResumed = this.isFlowStarted = true;
        this.flowStatusButton = `Resumed`;
        break;
      case 'restarted':
      case 'restart':
        this.statusFlow = Status.active;
        this.isFlowPaused = this.isFlowStopped = this.isFlowRestarted = false;
        this.isFlowResumed = this.isFlowStarted = true;
        this.flowStatusButton = `Restarted`;
        break;
      case 'stopped':
      case 'stop':
        this.statusFlow = Status.inactive;
        this.isFlowStarted = this.isFlowPaused = false;
        this.isFlowStopped = this.isFlowRestarted = this.isFlowResumed = true;
        this.flowStatusButton = `Stopped`;
        break;
      case 'error':
      case 'failed':
        this.statusFlow = Status.inactiveError;
        this.isFlowStarted = this.isFlowPaused = false;
        this.flowStatusButton = `Failed`;
        this.failure = failureOfError(this.statusMessage);
        // The failure is an Alert now: count it.
        this.getFlowNumberOfAlerts(this.flow().id!);
        break;
      default:
        this.statusFlow = Status.inactive;
        this.isFlowStarted = this.isFlowPaused = false;
        this.isFlowStopped = this.isFlowRestarted = this.isFlowResumed = true;
        this.flowStatusButton = `Unknown`;
        this.failure = flowFailureOf(this.statusMessage);
        break;
    }
    this.ran = this.ran || hasRun(status);
    if (refreshView) {
      this.changeDetector.detectChanges();
    }
    if (this.ran) {
      this.loadFlowTransactions();
    } else {
      this.completedCount = null;
      this.failedCount = null;
    }
    if (refreshView) {
      this.reportRuntime();
    }
  }

  /** Tells the list the Flow's state, which it sorts on. Not at init, as the list is being checked then. */
  private reportRuntime(): void {
    this.runtimeChange.emit({ status: this.statusFlow as RuntimeStatus, completed: this.completedCount, failed: this.failedCount });
  }

  getFlowAlertsPoll(): void {
    if (this.destroyed) {
      return;
    }
    this.getFlowNumberOfAlerts(this.flow().id!);
  }

  getFlowNumberOfAlerts(id: number) {
    this.clickButton = true;

    this.subscriptions.add(
      this.flowService.getFlowAlertsPage(id, 0, 0).subscribe(response => {
        if (!this.destroyed) {
          this.setFlowNumberOfAlerts(response.body?.total ?? 0);
        }
      }),
    );
  }

  setFlowNumberOfAlerts(numberOfAlerts: number): void {
    const count = Number(numberOfAlerts) || 0;

    if (count === 0) {
      this.flowAlerts = `false`;
      this.numberOfAlerts = 0;
      this.showNumberOfItems = 3;
    } else {
      this.flowAlerts = `true`;
      this.numberOfAlerts = count;
      if (count < 4) {
        this.showNumberOfItems = count;
      } else {
        this.showNumberOfItems = 3;
      }
    }
    this.changeDetector.detectChanges();
  }

  navigateToFlowEditor(mode: string) {
    const flow = this.flow();
    const editor = this.editor;

    switch (mode) {
      case 'edit':
        this.router.navigate(['../../flow/editor', flow.id], { queryParams: { mode: mode, editor, id: flow.id } });
        break;
      case 'clone':
        this.router.navigate(['../../flow/editor', flow.id], { queryParams: { mode: mode, editor, id: flow.id } });
        break;
      case 'test':
        // The editor opens in Test, on the Visual flow with the Tester beside it.
        this.router.navigate(['../../flow/editor', flow.id], {
          queryParams: { mode: 'edit', editor, id: flow.id, view: 'test' },
        });
        break;
      case 'delete': {
        const modalRef = this.modalService.open(FlowDeleteDialogComponent, { backdrop: 'static' });
        modalRef.componentInstance.flow = flow;
        break;
      }
      default:
        break;
    }
  }

  exportFlow() {
    this.flowService.exportFlowConfiguration(this.flow());
  }

  getFlowDetails() {
    const createdFormatted = dayjs(this.flow().created).format('YYYY-MM-DD HH:mm:ss');
    const lastModifiedFormatted = dayjs(this.flow().lastModified).format('YYYY-MM-DD HH:mm:ss');

    this.flowDetails = `

                <b>ID:</b> ${this.flow().id}<br/>
                <b>Name:</b> ${this.flow().name}<br/>
                <b>Version:</b> ${this.flow().version}<br/><br/>
                <b>Created:</b> ${createdFormatted}<br/>
                <b>Last modified:</b> ${lastModifiedFormatted}<br/><br/>
                <b>Status:</b> ${this.flowStatusButton}<br/>

        `;
  }

  getFlowStatistic(flow: IFlow) {
    this.flowStatsLoading = true;
    this.flowStatsEmpty = false;
    this.flowStatsSections = [];

    if (!flow.id) {
      this.flowStatsLoading = false;
      this.flowStatsEmpty = true;
      return;
    }

    this.subscriptions.add(
      this.flowService.getFlowStats(flow.id).subscribe({
        next: res => {
          if (!this.destroyed) {
            this.applyFlowStats(res.body?.flow);
          }
        },
        error: () => {
          if (this.destroyed) {
            return;
          }
          this.flowStatsLoading = false;
          this.flowStatsEmpty = true;
          this.changeDetector.detectChanges();
        },
      }),
    );
  }

  private applyFlowStats(stats: IFlowStats | undefined): void {
    if (!stats || stats.status?.toLowerCase() !== 'started') {
      this.flowStatsLoading = false;
      this.flowStatsEmpty = true;
      this.flowStatsSections = [];
      this.changeDetector.detectChanges();
      return;
    }

    this.flowStatsSections = flowStatsSections(stats);
    this.flowStatsLoading = false;
    this.flowStatsEmpty = false;
    this.changeDetector.detectChanges();
  }

  private loadFlowTransactions(): void {
    const flow = this.flow();
    if (!flow?.id || this.destroyed) {
      return;
    }
    this.subscriptions.add(
      this.flowService.getFlowTransactions(flow.id).subscribe({
        next: response => {
          if (this.destroyed || !this.ran) {
            return;
          }
          const transactions = response.body?.flow;
          this.completedCount = transactions?.completed ?? null;
          this.failedCount = transactions?.failed ?? null;
          this.reportRuntime();
          this.changeDetector.detectChanges();
        },
      }),
    );
  }

  flowConfigurationNotObtained(id: number) {
    this.isFlowStatusOK = false;
    this.flowStatusError = `Configuration for flow with id=${id} is not obtained.`;
  }

  getSteps() {
    this.steps.forEach(step => {
      if (step.stepType!.valueOf() === 'FROM') {
        this.fromStep.push(step);
        this.fromStepTooltips.push(this.stepTooltip(step.componentType!, step.uri!, step.options!));
      } else if (step.stepType!.valueOf() === 'TO') {
        this.toSteps.push(step);
        this.toStepsTooltips.push(this.stepTooltip(step.componentType!, step.uri!, step.options!));
      } else if (step.stepType!.valueOf() === 'ERROR') {
        this.errorStep = step;
        this.errorStepTooltip = this.stepTooltip(step.componentType!, step.uri!, step.options!);
      } else if (step.stepType!.valueOf() === 'RESPONSE') {
        this.responseSteps.push(step);
        this.responseStepTooltips.push(this.stepTooltip(step.componentType!, step.uri!, step.options!));
      }
    });
  }

  stepTooltip(type: string | null, uri: string, options: string): string {
    if (type === null) {
      return '';
    } else {
      const opt = options === '' ? '' : `?${options}`;
      return `${type.toLowerCase()}://${uri}${opt}`;
    }
  }

  curentDateTime(): string {
    return dayjs().format('YYYY-MM-DD HH:mm:ss');
  }

  registerTriggeredAction() {
    this.subscriptions.add(
      this.eventManager.subscribe('trigerAction', (response: EventWithContent<unknown>) => {
        switch (response.content as string) {
          case 'start':
            if (this.statusFlow === Status.inactive && !this.isDraft) {
              this.start();
            }
            break;
          case 'stop':
            if (this.statusFlow === Status.active || this.statusFlow === Status.paused) {
              this.stop();
            }
            break;
          case 'pause':
            if (this.statusFlow === Status.active) {
              this.pause();
            }
            break;
          case 'restart':
            if (this.statusFlow === Status.active) {
              this.restart();
            }
            break;
          case 'resume':
            if (this.statusFlow === Status.paused) {
              this.resume();
            }
            break;
          default:
            break;
        }
      }),
    );
  }

  start() {
    this.flowStatus = 'Starting';
    this.isFlowStatusOK = true;
    this.disableActionBtns = true;
    this.failure = null;

    this.configureAndRun(
      this.flowService.applyTrace(this.flow().id!).pipe(switchMap(() => this.flowService.start(this.flow().id!))),
      body => {
        this.applyAnswer(body);
      },
      err => {
        this.statusMessage = err.error;
        this.disableActionBtns = false;
        this.setFlowStatus('error');
        this.flowStatusError = `Flow with id=${this.flow().id} is not started.`;
        this.isFlowStatusOK = false;
      },
      () => {
        this.flowStatusError = `Flow with id=${this.flow().id} is not started.`;
        this.flowConfigurationNotObtained(this.flow().id!);
        this.isFlowStatusOK = false;
        this.disableActionBtns = false;
      },
    );
  }

  pause() {
    this.flowStatus = 'Pausing';
    this.isFlowStatusOK = true;
    this.disableActionBtns = true;
    this.subscriptions.add(
      this.flowService.pause(this.flow().id!).subscribe(
        response => {
          if (this.destroyed) {
            return;
          }
          this.applyAnswer(response.body!);
        },
        err => {
          if (this.destroyed) {
            return;
          }
          this.statusMessage = err.error;
          this.disableActionBtns = false;
          this.setFlowStatus('error');
          this.isFlowStatusOK = false;
          this.flowStatusError = `Flow with id=${this.flow().id} is not paused`;
        },
      ),
    );
  }

  resume() {
    this.flowStatus = 'Resuming';
    this.isFlowStatusOK = true;
    this.disableActionBtns = true;

    this.configureAndRun(
      this.flowService.resume(this.flow().id!),
      body => {
        this.applyAnswer(body);
      },
      err => {
        this.statusMessage = err.error;
        this.disableActionBtns = false;
        this.setFlowStatus('error');
        this.isFlowStatusOK = false;
        this.flowStatusError = `Flow with id=${this.flow().id} is not resumed.`;
      },
      () => {
        this.flowConfigurationNotObtained(this.flow().id!);
        this.disableActionBtns = false;
      },
    );
  }

  restart() {
    this.flowStatus = 'Restarting';
    this.isFlowStatusOK = true;
    this.disableActionBtns = true;
    this.flowAlerts = `false`;

    this.configureAndRun(
      this.flowService.applyTrace(this.flow().id!).pipe(switchMap(() => this.flowService.restart(this.flow().id!))),
      body => {
        this.applyAnswer(body);
      },
      err => {
        this.statusMessage = err.error;
        this.disableActionBtns = false;
        this.setFlowStatus('error');
        this.isFlowStatusOK = false;
        this.flowStatusError = `Flow with id=${this.flow().id} is not started.`;
      },
      () => {
        this.flowConfigurationNotObtained(this.flow().id!);
        this.disableActionBtns = false;
      },
    );
  }

  stop() {
    this.flowStatus = 'Stopping';
    this.isFlowStatusOK = true;
    this.disableActionBtns = true;

    this.disableTracing();

    this.subscriptions.add(
      this.flowService.stop(this.flow().id!).subscribe(
        response => {
          if (this.destroyed) {
            return;
          }
          this.applyAnswer(response.body!);
        },
        err => {
          if (this.destroyed) {
            return;
          }
          this.statusMessage = err.error;
          this.disableActionBtns = false;
          this.setFlowStatus('error');
          this.isFlowStatusOK = false;
          this.flowStatusError = `Flow with id=${this.flow().id} is not stopped.`;
        },
      ),
    );
  }

  /** Shows what the runtime answered: the Flow's new status, or Error when the answer reports a failure. */
  private applyAnswer(body: string): void {
    this.statusMessage = body;
    this.disableActionBtns = false;
    this.setFlowStatus(flowFailureOf(body) ? 'error' : (flowEventOf(body) ?? ''));
  }

  private configureAndRun(
    action: Observable<HttpResponse<string>>,
    onSuccess: (body: string) => void,
    onActionError: (err: { error?: string }) => void,
    onConfigureError: () => void,
  ): void {
    let configured = false;
    this.subscriptions.add(
      this.flowService
        .configure(this.flow().id!)
        .pipe(
          tap(() => {
            configured = true;
          }),
          switchMap(() => action),
        )
        .subscribe({
          next: response => {
            if (!this.destroyed) {
              onSuccess(response.body!);
            }
          },
          error: err => {
            if (this.destroyed) {
              return;
            }
            if (configured) {
              onActionError(err);
            } else {
              onConfigureError();
              this.statusMessage = err.error;
              this.setFlowStatus('error');
            }
          },
        }),
    );
  }

  disableTracing() {
    this.integrationService.removeCollector(this.flow().id!).subscribe();
  }
}
