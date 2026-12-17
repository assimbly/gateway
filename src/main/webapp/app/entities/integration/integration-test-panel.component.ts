import { ChangeDetectionStrategy, Component, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { FlowGraph } from 'app/entities/flow/designer/flow-graph';
import { FlowAction, FlowFailure, FlowStatusView, RuntimeStatus, flowStatusView } from 'app/entities/flow/flow-status';
import { FlowTestPanelComponent } from 'app/entities/flow/test/flow-test-panel.component';
import { FlowTestRun } from 'app/entities/flow/test/flow-test-run';
import { OverflowActionDirective, PrimaryActionDirective, RowActions, StatusControls } from 'app/shared/table';
import { IntegrationAction, MENU_ITEMS, mainAction, menuActions } from './integration-actions';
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

/** An action on one Flow, and what to do once it is done, such as sending the test message. */
export interface FlowActionRequest {
  id: number;
  action: FlowAction;
  then?: () => void;
}

/**
 * The Tester of the Integration canvas, as the Flow editor has one: the Integration's own Start, Stop and the rest, and
 * either the Flows of the Integration or the Flow selected on the canvas, with the Flow editor's Tester for it. The
 * canvas does the actions; this only asks for them.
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

  readonly runIntegration = output<IntegrationAction>();
  readonly selectFlow = output<number>();
  readonly flowAction = output<FlowActionRequest>();

  /** Integration or Flow: a Flow selected on the canvas switches to Flow, and none selected back to Integration. */
  readonly level = linkedSignal<number | undefined, IntegrationTestLevel>({
    source: () => this.selected()?.id,
    computation: id => (id === undefined ? 'integration' : 'flow'),
  });
  /** The last test run of each Flow, by Flow id, as the Flow editor keeps the last run of its Flow. */
  readonly runs = signal<Map<number, FlowTestRun>>(new Map());
  readonly menuItems = MENU_ITEMS;

  private readonly tester = viewChild(FlowTestPanelComponent);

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
   * Run in the Flow's Tester: as in the Flow editor, the runtime runs the saved Flow first, and then the message goes. A
   * stopped Flow starts, a paused one resumes and one saved while it ran restarts. The message goes only to the Flow
   * it was meant for, so not once another Flow is selected.
   */
  runFlow(flow: TestedFlow): void {
    const status = this.statuses().get(flow.id);
    if (status === undefined || this.flowBusy(flow.id)) {
      return;
    }
    const send = (): void => {
      if (this.selected()?.id === flow.id) {
        this.tester()?.send();
      }
    };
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

  ran(id: number, run: FlowTestRun): void {
    this.runs.update(all => new Map(all).set(id, run));
  }
}
