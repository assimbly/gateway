import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { FlowGraph } from 'app/entities/flow/designer/flow-graph';
import { explainError } from 'app/entities/flow/flow-errors';
import { FlowAction, FlowFailure, FlowStatusView, RuntimeStatus, flowStatusView } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { FlowTestPanelComponent, readMessage, writeMessage } from 'app/entities/flow/test/flow-test-panel.component';
import { FlowTestRun, entryStepOf, headersOf, shortDuration } from 'app/entities/flow/test/flow-test-run';
import { TestMessageComponent } from 'app/entities/flow/test/test-message.component';
import SendMessageEditor from 'app/shared/send/send-message-editor';
import { SendHeader, filledHeaders } from 'app/shared/send/send-headers';
import { sendErrorText } from 'app/shared/send/send-state';
import { BodyMode } from 'app/shared/send/send-upload';
import { OverflowActionDirective, PrimaryActionDirective, RowActions, StatusControls } from 'app/shared/table';
import { IntegrationAction, MENU_ITEMS, mainAction, menuActions } from './integration-actions';
import { StatsRow } from './integration-canvas-view';
import { IntegrationStatus } from './integration-status';

/** What the Tester shows: the whole Integration, or the Flow selected on the canvas. */
export type IntegrationTestLevel = 'integration' | 'flow';

/** The Integration status and the actions its tile offers. */
export interface IntegrationLifecycle {
  status: IntegrationStatus;
  main: ReturnType<typeof mainAction>;
  menu: ReturnType<typeof menuActions>;
}

/** The Flow selected on the canvas, as the Tester tests it. */
export interface TestedFlow {
  id: number;
  name: string;
  /** The visual Flow a message goes through; a Camel route or Script Flow has none and is tested in its own editor. */
  graph?: FlowGraph;
  /** Why the Flow is a Draft, which can't run, or null. */
  draftReason: string | null;
  /** The Flow was saved while it ran, so Run restarts it first. */
  outdated: boolean;
  /** Opens the Flow in its editor's Test mode. */
  testQuery: Params;
}

/** The message counts of a running Flow, as the Stats tab shows them. */
export type FlowCounts = NonNullable<StatsRow['counts']>;

/** An action on one Flow, and what to do once it is done, such as sending the test message. */
export interface FlowActionRequest {
  id: number;
  action: FlowAction;
  then?: () => void;
}

/** What the Gateway answers (409) to a test run from a Step that the running Flow doesn't have. */
const STEP_NOT_RUNNING = "That step isn't part of this Flow.";

/** How both notices of Run starting the Integration first begin, so the two can't drift apart. */
const STARTS_FLOWS = "Run starts the Flows of this Integration that aren't running";

/**
 * The Tester of the Integration canvas, as the Flow editor has one: the Integration's own Start, Stop and the rest, a
 * message to send into a Source Flow and the Flows of the Integration with their counts, or the Flow selected on the
 * canvas, with the Flow editor's Tester for it. The canvas does the actions; this only asks for them.
 */
@Component({
  selector: 'jhi-integration-test-panel',
  templateUrl: './integration-test-panel.component.html',
  styleUrl: './integration-test-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    FontAwesomeModule,
    NgbDropdownModule,
    NgbTooltip,
    FlowTestPanelComponent,
    TestMessageComponent,
    SendMessageEditor,
    RowActions,
    PrimaryActionDirective,
    OverflowActionDirective,
    StatusControls,
  ],
})
export class IntegrationTestPanelComponent {
  /** Unset until every Flow status has arrived. */
  readonly lifecycle = input<IntegrationLifecycle>();
  /** Why an action on the whole Integration can't run now. */
  readonly runBlocked = input<string>();
  readonly runBusy = input(false);
  /** The progress of the action on the whole Integration, such as `Starting… 1 of 3`. */
  readonly runProgress = input<string>();
  /** The Flows of this Integration, in the order to list them. */
  readonly flows = input<{ id: number; name: string }[]>([]);
  readonly statuses = input<Map<number, RuntimeStatus>>(new Map());
  /** The action running on a Flow, by Flow id. */
  readonly acting = input<Map<number, FlowAction>>(new Map());
  /** Why the last action on a Flow failed, by Flow id. */
  readonly failures = input<Map<number, FlowFailure>>(new Map());
  readonly selected = input<TestedFlow>();
  /** The Flows a message goes into the Integration by: its Source Flows, a Handler Flow of an API among them. */
  readonly sources = input<TestedFlow[]>([]);
  /** The counts of each Flow that runs, by Flow id, read while Test shows. */
  readonly counts = input<Map<number, FlowCounts>>(new Map());
  /**
   * For a user without the Admin role, who may operate an Integration but not send a message into it: only its Start,
   * Stop and the rest, and its Flows with their counts.
   */
  readonly operateOnly = input(false);

  readonly runIntegration = output<IntegrationAction>();
  /** Start on the whole Integration, as its Start button does; then what to do once no Flow failed, such as sending the test message. */
  readonly runAll = output<() => void>();
  readonly selectFlow = output<number>();
  readonly flowAction = output<FlowActionRequest>();
  /** A test message went through a Flow, so the counts of the Flows it reached changed. */
  readonly tested = output<void>();

  /** Integration or Flow: a Flow selected on the canvas switches to Flow, and none selected back to Integration. */
  readonly level = linkedSignal<number | undefined, IntegrationTestLevel>({
    source: () => this.selected()?.id,
    computation: id => (id === undefined ? 'integration' : 'flow'),
  });
  /** The level shown: a Flow's Tester sends a message, so `operateOnly` stays at the Integration. */
  readonly shownLevel = computed(() => (this.operateOnly() ? 'integration' : this.level()));
  /** The last test run of each Flow, by Flow id, as the Flow editor keeps the last run of its Flow. */
  readonly runs = signal<Map<number, FlowTestRun>>(new Map());
  readonly menuItems = MENU_ITEMS;

  /** The message to send into the Source Flow at the Integration level. */
  readonly body = signal('');
  readonly headers = signal<SendHeader[]>([]);
  readonly bodyMode = signal<BodyMode>('text');
  readonly sending = signal(false);
  /** Why the message could not be sent into the Source Flow. */
  readonly sendFailure = signal<string | null>(null);
  private readonly chosenSource = signal<number | undefined>(undefined);
  /** The Source Flow the message goes into: the one chosen, else the first. */
  readonly source = computed(() => this.sources().find(flow => flow.id === this.chosenSource()) ?? this.sources()[0]);
  /** Why the message can't go into the Source Flow, as the Flow editor's Tester says it. */
  readonly sourceBlocked = computed(() => {
    const flow = this.source();
    if (!flow?.graph) {
      return undefined;
    }
    if (flow.draftReason !== null) {
      return `This Flow is a Draft: ${flow.draftReason}`;
    }
    return entryStepOf(flow.graph) ? undefined : 'Link a Step after the Source and save the Flow first.';
  });
  /** A message goes through the whole Integration, so Run starts it first while any of its Flows is stopped or paused. */
  readonly startsFirst = computed(() =>
    this.flows().some(flow => {
      const status = this.statuses().get(flow.id);
      return status === 'inactive' || status === 'inactiveError' || status === 'paused';
    }),
  );
  /** Why Run can't start the Integration first: it isn't saved, or a Flow of it is a Draft, which can't run. */
  readonly startBlocked = computed(() => {
    const summary = this.lifecycle();
    if (!this.startsFirst() || !summary) {
      return undefined;
    }
    const drafts = summary.status.drafts;
    const reason = this.runBlocked()
      ? `${this.runBlocked()}.`
      : drafts
        ? (summary.main.blocked ?? (drafts === 1 ? 'Finish its Draft first.' : 'Finish its Drafts first.'))
        : undefined;
    return reason && `${STARTS_FLOWS}. ${reason}`;
  });
  /** Said while Run starts the Integration first, so a test doesn't leave its Flows running unnoticed. */
  readonly startsNotice = `${STARTS_FLOWS}, and leaves them running.`;

  readonly explain = explainError;
  readonly duration = shortDuration;

  private readonly tester = viewChild(FlowTestPanelComponent);
  private readonly flowService = inject(FlowService);
  private readonly sourceId = computed(() => this.source()?.id);

  constructor() {
    // The message last sent into the Source Flow, here or in its own Tester, is there again, unless one is being typed.
    effect(() => {
      const id = this.sourceId();
      const stored = id === undefined ? undefined : readMessage(id);
      untracked(() => {
        if (stored && !this.body() && !filledHeaders(this.headers()).length) {
          this.body.set(stored.body);
          this.headers.set(stored.headers);
          this.bodyMode.set(stored.bodyMode);
        }
      });
    });
  }

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }

  /** An action on the Flow runs one at a time, and not while one runs on the whole Integration. */
  flowBusy(id: number): boolean {
    return this.acting().has(id) || !!this.runProgress();
  }

  act(id: number, action: FlowAction): void {
    this.flowAction.emit({ id, action });
  }

  /**
   * Run in the Flow's Tester: as in the Flow editor, the runtime runs the saved Flow first, and then the message goes. The
   * message goes only to the Flow it was meant for, so not once another Flow is selected.
   */
  runFlow(flow: TestedFlow): void {
    this.whenRunning(flow, () => {
      if (this.selected()?.id === flow.id) {
        this.tester()?.send();
      }
    });
  }

  /**
   * Busy as the Flow's Tester is, and while the message goes; when Run starts the Integration first, also as its Start
   * button is, and until every Flow status has arrived.
   */
  sourceBusy(flow: TestedFlow): boolean {
    const startBusy = this.startsFirst() && (this.runBusy() || !this.lifecycle());
    return this.flowBusy(flow.id) || !this.statuses().has(flow.id) || this.sending() || startBusy;
  }

  chooseSource(id: string): void {
    this.chosenSource.set(Number(id));
    this.sendFailure.set(null);
  }

  /**
   * Run at the Integration level: the whole Integration starts first while any of its Flows isn't running, else the
   * Source Flow runs as on Run in its Tester; then the message goes into it, if still chosen.
   */
  runSource(): void {
    const flow = this.source();
    if (!flow || this.sourceBlocked() || this.startBlocked() || this.sourceBusy(flow)) {
      return;
    }
    // Kept on Run, for here and the Source Flow's own Tester, also when starting the Integration fails.
    writeMessage(flow.id, { body: this.body(), headers: filledHeaders(this.headers()), bodyMode: this.bodyMode() });
    const send = (): void => {
      if (this.source()?.id === flow.id) {
        this.send(flow);
      }
    };
    if (!this.startsFirst()) {
      this.whenRunning(flow, send);
      return;
    }
    // Every Flow runs once it started with none failed, though its status is read again only after; a Source saved
    // while it ran was left running, so it still restarts.
    this.runAll.emit(() => (flow.outdated ? this.flowAction.emit({ id: flow.id, action: 'restart', then: send }) : send()));
  }

  ran(id: number, run: FlowTestRun): void {
    this.runs.update(all => new Map(all).set(id, run));
    this.tested.emit();
  }

  /** A stopped Flow starts, a paused one resumes and one saved while it ran restarts; then `send` runs. */
  private whenRunning(flow: TestedFlow, send: () => void): void {
    const status = this.statuses().get(flow.id);
    if (status === undefined || this.flowBusy(flow.id)) {
      return;
    }
    const action: FlowAction | undefined =
      status === 'inactive' || status === 'inactiveError'
        ? 'start'
        : status === 'paused'
          ? 'resume'
          : flow.outdated
            ? 'restart'
            : undefined;
    if (action) {
      this.flowAction.emit({ id: flow.id, action, then: send });
    } else {
      send();
    }
  }

  /**
   * Sends the message into the Source Flow at the Step after its Source, as the Flow editor's Tester does. The Step comes
   * from the saved Flow, so a running Flow that lacks it was saved since it started, in its editor or before a reload,
   * where this page can't have seen it: the Flow restarts, once, and the message goes again.
   */
  private send(flow: TestedFlow, restarted = false): void {
    const entryStepId = flow.graph && entryStepOf(flow.graph);
    if (!entryStepId || this.source()?.id !== flow.id) {
      return;
    }
    this.sending.set(true);
    this.sendFailure.set(null);
    this.flowService.testRun(flow.id, { entryStepId, body: this.body(), headers: headersOf(this.headers()) }).subscribe({
      next: run => {
        this.sending.set(false);
        this.ran(flow.id, run);
      },
      error: error => {
        this.sending.set(false);
        const failure = sendErrorText(error);
        if (!restarted && error?.status === 409 && failure === STEP_NOT_RUNNING) {
          this.flowAction.emit({ id: flow.id, action: 'restart', then: () => this.send(flow, true) });
        } else {
          this.sendFailure.set(failure);
        }
      },
    });
  }
}
