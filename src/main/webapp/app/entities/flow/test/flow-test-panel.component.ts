import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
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
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { Components } from 'app/shared/camel/component-type';
import SendMessageEditor from 'app/shared/send/send-message-editor';
import { SendHeader, filledHeaders } from 'app/shared/send/send-headers';
import { sendErrorText } from 'app/shared/send/send-state';
import { BodyMode } from 'app/shared/send/send-upload';
import { StatusControls } from 'app/shared/table';

import { FlowGraph, shownName, stepLabel, stepPath } from '../designer/flow-graph';
import { explainError } from '../flow-errors';
import { FlowAction, RuntimeStatus, flowStatusView } from '../flow-status';
import { FlowService } from '../flow.service';
import { FlowTestRun, StepRun, StepRunMark, entryStepAt, headersOf, runResultsByStepKey, shortDuration } from './flow-test-run';
import { TestMessageComponent } from './test-message.component';

/** Why a test can't run now. */
interface Blocked {
  text: string;
}

/** What the panel shows: the message in and out of the whole Flow, or of the Step selected on the canvas. */
export type TestLevel = 'flow' | 'step';

/**
 * The Test panel of the visual editor: sends one message through the running Flow, from the Step after the Source,
 * and shows what came back. Run asks the editor to save the Flow and start or restart it first, when needed. Flow shows the In (the message to send) and Out (what came back) of the whole Flow; Step
 * shows the In and Out of the Step selected on the canvas, in the same layout. Selecting a Step switches to Step.
 * The Route editor uses it too, without a graph and so without Step. In a Route Flow the message goes into its first
 * Route, as a Route has no Steps inside. In the Step editor the message goes in at its Step, unless that is the Source.
 */
@Component({
  selector: 'jhi-flow-test-panel',
  templateUrl: './flow-test-panel.component.html',
  styleUrl: './flow-test-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FontAwesomeModule, NgbTooltip, NgTemplateOutlet, RouterLink, SendMessageEditor, StatusControls, TestMessageComponent],
})
export class FlowTestPanelComponent {
  readonly flowId = input<number | null | undefined>();
  readonly flowName = input<string | null | undefined>();
  /** The visual Flow; a Route Flow has none and names its entry instead. */
  readonly graph = input<FlowGraph | undefined>();
  /** The Step the message goes into, when there is no graph: the first Route of a Route Flow. */
  readonly entryStepId = input<string | undefined>();
  /** The key of the Step selected on the canvas, whose messages are shown. */
  readonly selectedKey = input<string | undefined>();
  /** The key of the Step open in the Step editor: the test message goes in at it, or after it when it is the Source. */
  readonly stepUnderTest = input<string | undefined>();
  readonly running = input(false);
  readonly status = input<RuntimeStatus>();
  readonly busy = input(false);
  readonly draftReason = input<string | null>(null);
  /** The running Flow is older than the saved one; Run restarts it. */
  readonly outdated = input(false);
  /** The last run; the editor keeps it, and drops it once the Flow changes. */
  readonly run = input<FlowTestRun | undefined>();
  /** Whether the Tester is full page, hiding the canvas the Steps are selected on. */
  readonly canvasHidden = input(false);

  readonly ran = output<FlowTestRun>();
  readonly start = output<void>();
  readonly pause = output<void>();
  readonly resume = output<void>();
  readonly stop = output<void>();
  readonly restart = output<void>();
  /** Run was clicked: the editor saves the Flow and starts or restarts it when needed, then calls `send`. */
  readonly runRequested = output<void>();
  readonly editStep = output<string>();
  /** Visual flow, full page: show the canvas beside the Tester, so a Step can be selected. */
  readonly showCanvas = output<void>();

  readonly body = signal('');
  readonly headers = signal<SendHeader[]>([]);
  readonly bodyMode = signal<BodyMode>('text');
  readonly pending = signal(false);
  readonly failure = signal<string | null>(null);
  /** Flow or Step: a Step selected on the canvas switches to Step, a click on the empty canvas back to Flow. */
  readonly level = linkedSignal<TestLevel>(() => (this.selectedKey() ? 'step' : 'flow'));

  readonly explain = explainError;
  readonly duration = shortDuration;

  private readonly flowService = inject(FlowService);
  /** Each component's title from the catalogue, such as 'File' for `file`, as the canvas names the Steps. */
  private readonly titles = new Map<string, string>(inject(Components).types.map(type => [type.name, type.title ?? type.name]));
  /** The Passed/Failed summary of the last run, or why it couldn't run. */
  private readonly result = viewChild<ElementRef<HTMLElement>>('result');
  /** Set by Run: the result it brings is scrolled into view, below the message, once it's drawn. */
  private revealResult = false;

  constructor() {
    // The message last sent to this Flow is there again when the Tester opens, unless one is being typed.
    effect(() => {
      const flowId = this.flowId();
      const stored = flowId ? readMessage(flowId) : undefined;
      untracked(() => {
        if (stored && !this.body() && !filledHeaders(this.headers()).length) {
          this.body.set(stored.body);
          this.headers.set(stored.headers);
          this.bodyMode.set(stored.bodyMode);
        }
      });
    });
    afterRenderEffect(() => {
      const result = this.result()?.nativeElement;
      // Test again draws its result in the same place: the new run and failure are what move it into view.
      this.run();
      this.failure();
      if (result && this.revealResult && !this.pending()) {
        this.revealResult = false;
        result.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      }
    });
  }

  /** Whether the panel tests a Route Flow: the message goes into its first Route, and there are no Steps to select. */
  readonly routes = computed(() => !this.graph());

  /** In the Step editor, where its Step takes the test message: in itself, or after it as the Source. */
  readonly entersAt = computed<'step' | 'source' | undefined>(() => {
    const key = this.stepUnderTest();
    const step = key ? this.graph()?.steps.find(s => s.key === key) : undefined;
    return step ? (step.kind === 'SOURCE' ? 'source' : 'step') : undefined;
  });

  /** The Step editor's line on where the run starts; the Steps after it run as they always do. */
  readonly stepNote = computed(() => {
    switch (this.entersAt()) {
      case 'step':
        return 'The test message goes in at this Step. The Steps after it run too, so a Sink may deliver.';
      case 'source':
        return 'A Source gives the test message; the run starts at the Step after it.';
      default:
        return undefined;
    }
  });

  /** What a test does, behind the info icon of the Flow. */
  readonly flowInfo = computed(() => {
    const into = this.routes()
      ? 'into the first Route, past its from endpoint'
      : this.entersAt() === 'step'
        ? 'from this Step'
        : 'from the Step after the Source';
    const what = this.routes() ? 'The Routes' : 'The Steps';
    return `Runs one message through the running Flow, ${into}. ${what} do what they always do: they write files, call APIs and put messages on queues.`;
  });

  readonly inInfo = computed(() => {
    const where = this.routes() ? 'the first Route' : this.entersAt() === 'step' ? 'this Step' : 'the Step after the Source';
    return `What goes into the Flow: the message that goes into ${where}. Type its body and, if needed, its headers, then click Run.`;
  });

  readonly outInfo = 'What goes out of the Flow: the message as it is at the end of the run.';

  readonly entryStep = computed(() => {
    const graph = this.graph();
    return graph ? entryStepAt(graph, this.stepUnderTest()) : this.entryStepId();
  });

  readonly effectiveStatus = computed<RuntimeStatus>(() => this.status() ?? (this.running() ? 'active' : 'inactive'));
  readonly state = computed(() => flowStatusView(this.effectiveStatus(), this.draftReason() !== null));

  shows(action: FlowAction): boolean {
    return this.state().controls.includes(action);
  }

  disabled(action: FlowAction): boolean {
    return this.state().disabled.includes(action);
  }

  /** Why Run can't be used now. A stopped Flow doesn't block it: Run starts the Flow. */
  readonly blocked = computed<Blocked | null>(() => {
    if (!this.flowId()) {
      return { text: 'Save the Flow first.' };
    }
    if (this.draftReason() !== null) {
      return { text: `This Flow is a Draft: ${this.draftReason()}` };
    }
    if (!this.entryStep()) {
      // A Step of the Step editor that isn't saved yet has no place to start, wherever it is linked.
      const link = this.graph() && this.entersAt() !== 'step';
      return { text: link ? 'Link a Step after the Source and save the Flow first.' : 'Save the Flow first.' };
    }
    return null;
  });

  /**
   * What Run does with a Flow that doesn't run, which it then leaves running, so a first test doesn't leave a Flow
   * running unnoticed. Nothing while the Flow runs or its status isn't known yet.
   */
  readonly runStarts = computed(() => {
    switch (this.status()) {
      case 'inactive':
      case 'inactiveError':
        return 'Run starts this Flow and leaves it running.';
      case 'paused':
        return 'Run resumes this Flow and leaves it running.';
      default:
        return null;
    }
  });

  readonly marks = computed(() => {
    const run = this.run();
    const graph = this.graph();
    return run && graph ? runResultsByStepKey(graph, run) : new Map<string, StepRunMark>();
  });

  readonly selectedMark = computed(() => {
    const key = this.selectedKey();
    return key ? this.marks().get(key) : undefined;
  });

  /** What is shown: only Flow without a canvas to select Steps on. */
  readonly shownLevel = computed<TestLevel>(() => (this.graph() ? this.level() : 'flow'));

  /** The selected Step, named as on the canvas: what it is, and the name the user gave it or else what it works on, such as a folder. */
  readonly selectedStep = computed(() => {
    const graph = this.graph();
    const key = this.selectedKey();
    const step = graph && key ? graph.steps.find(s => s.key === key) : undefined;
    return graph && step
      ? { label: stepLabel(graph, step, this.titles), name: shownName(step) ?? (stepPath(graph, step) || undefined) }
      : undefined;
  });

  readonly passedSteps = computed(() => this.run()?.steps.filter(step => step.status === 'completed').length ?? 0);

  /** Sends the message through the running Flow. The editor calls it once the runtime runs the saved Flow. */
  send(): void {
    const flowId = this.flowId();
    const entryStepId = this.entryStep();
    if (!flowId || !entryStepId || this.blocked() || this.pending()) {
      return;
    }
    this.pending.set(true);
    this.failure.set(null);
    this.revealResult = true;
    writeMessage(flowId, { body: this.body(), headers: filledHeaders(this.headers()), bodyMode: this.bodyMode() });
    this.flowService.testRun(flowId, { entryStepId, body: this.body(), headers: headersOf(this.headers()) }).subscribe({
      next: run => {
        this.pending.set(false);
        this.ran.emit(run);
      },
      error: error => {
        this.pending.set(false);
        this.failure.set(sendErrorText(error));
      },
    });
  }

  /** A Step's run, when the selection is a Step that ran. */
  stepRun(mark: StepRunMark | undefined): StepRun | undefined {
    return typeof mark === 'object' ? mark : undefined;
  }

  stepStatus(step: StepRun): string {
    return step.status === 'completed' ? 'Completed' : step.status === 'failed' ? 'Failed' : 'Still running';
  }

  /** Why a Step has no Out. */
  noOut(step: StepRun): string {
    if (step.status === 'failed') {
      return 'This Step failed, so it passed nothing on.';
    }
    return step.status === 'running' ? 'This Step was still running when the test ended.' : 'This Step passed nothing on.';
  }
}

/**
 * The message last sent to a Flow, kept per browser like a run configuration, so it is there again after a reload. The
 * Tester of an Integration shares it, so a message sent into a Source Flow there is the Flow's own one too.
 */
export interface StoredMessage {
  body: string;
  headers: SendHeader[];
  bodyMode: BodyMode;
}

const MESSAGE_KEY = 'flowTestMessage.';
/** A longer body isn't kept: browser storage is small. */
export const MAX_STORED_BODY = 100_000;
const BODY_MODES: readonly BodyMode[] = ['json', 'xml', 'text'];

export function readMessage(flowId: number): StoredMessage | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(MESSAGE_KEY + flowId) ?? 'null');
    return typeof value?.body === 'string' && Array.isArray(value.headers)
      ? { body: value.body, headers: value.headers, bodyMode: BODY_MODES.includes(value.bodyMode) ? value.bodyMode : 'text' }
      : undefined;
  } catch {
    return undefined;
  }
}

export function writeMessage(flowId: number, message: StoredMessage): void {
  try {
    if (message.body.length > MAX_STORED_BODY) {
      localStorage.removeItem(MESSAGE_KEY + flowId);
    } else {
      localStorage.setItem(MESSAGE_KEY + flowId, JSON.stringify(message));
    }
  } catch {
    // Storage is unavailable or full; the remembered message is a convenience.
  }
}
