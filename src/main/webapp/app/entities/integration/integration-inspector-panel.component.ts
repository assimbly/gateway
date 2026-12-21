import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  ViewChild,
  afterNextRender,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';

import { isRunShortcut } from 'app/shared/keyboard/keyboard';
import { FlowAction, FlowFailure, FlowStatusView, RuntimeStatus, flowStatusView } from 'app/entities/flow/flow-status';
import { OverflowActionDirective, PrimaryActionDirective, RowActions } from 'app/shared/table';
import { CHANNEL_KIND_HINTS, SwitchableKind } from './integration-edit';
import { ChannelView, NodeView, SYSTEM_BY_ROLE, SystemLineView, SystemView } from './integration-canvas-view';

const DOING: Record<FlowAction, string> = {
  start: 'Starting…',
  resume: 'Resuming…',
  stop: 'Stopping…',
  pause: 'Pausing…',
  restart: 'Restarting…',
};

/**
 * The Design-mode side inspector on the Integration canvas: shows the details and actions of the selected Flow,
 * System, line to a System, or Channel.
 */
@Component({
  selector: 'jhi-integration-inspector-panel',
  templateUrl: './integration-inspector-panel.component.html',
  styleUrl: './integration-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FontAwesomeModule, NgbDropdownModule, RowActions, PrimaryActionDirective, OverflowActionDirective],
  host: { style: 'display: contents' },
})
export class IntegrationInspectorPanelComponent {
  readonly testMode = input(false);
  readonly selected = input<NodeView | undefined>(undefined);
  readonly selectedSystem = input<SystemView | undefined>(undefined);
  readonly selectedLine = input<SystemLineView | undefined>(undefined);
  readonly selectedChannel = input<ChannelView | undefined>(undefined);
  readonly statuses = input.required<Map<number, RuntimeStatus>>();
  readonly acting = input.required<Map<number, FlowAction>>();
  readonly failures = input.required<Map<number, FlowFailure>>();
  readonly restartNeeded = input.required<Set<number>>();
  readonly renaming = input<{ id: number; name: string } | undefined>(undefined);
  readonly renameProblem = input<string | undefined>(undefined);
  readonly storingName = input(false);
  readonly editingNotes = input<{ id: number; notes: string } | undefined>(undefined);
  readonly storingNotes = input(false);
  readonly storing = input(false);
  readonly saving = input(false);
  readonly noBroker = input<string | undefined>(undefined);
  readonly flowDeleteRefusal = input<string | undefined>(undefined);
  readonly alsoOn = input<{ id: number; name: string }[]>([]);
  readonly reverseRefusal = input<string | undefined>(undefined);
  readonly deleteRefusal = input<string | undefined>(undefined);
  readonly copied = input<string | undefined>(undefined);

  readonly closePanel = output();
  readonly renameChange = output<string>();
  readonly renameSave = output();
  readonly renameCancel = output();
  readonly notesChange = output<string>();
  readonly notesSave = output();
  readonly notesCancel = output();
  readonly startNotes = output<NodeView>();
  readonly chooseKind = output<{ flow: NodeView; kind: SwitchableKind }>();
  readonly renameTopic = output<NodeView>();
  readonly createMapper = output<NodeView>();
  readonly attachSystem = output<NodeView>();
  readonly startRename = output<NodeView>();
  readonly deleteSelectedFlow = output();
  readonly editSystem = output<SystemView>();
  readonly removeSystem = output<number>();
  readonly reverseSelectedLine = output();
  readonly deleteSelectedLine = output();
  readonly deleteSelectedChannel = output();
  readonly copyEndpoint = output<string>();

  readonly restartTitle = 'This Flow changed while it was running. Stop and start it to apply the change.';
  readonly switchableKinds: SwitchableKind[] = ['Sync', 'Async', 'Queue', 'Topic'];
  readonly kindHints = CHANNEL_KIND_HINTS;
  readonly systemByRole = SYSTEM_BY_ROLE;
  readonly doing = DOING;

  @ViewChild('renameInput') private renameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('notesInput') private notesInput?: ElementRef<HTMLTextAreaElement>;

  private readonly injector = inject(Injector);
  private lastRenamingId?: number;
  private lastNotesId?: number;

  constructor() {
    effect(() => {
      const id = this.renaming()?.id;
      if (id !== undefined && id !== this.lastRenamingId) {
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
      this.lastRenamingId = id;
    });
    effect(() => {
      const id = this.editingNotes()?.id;
      if (id !== undefined && id !== this.lastNotesId) {
        afterNextRender({ write: () => this.notesInput?.nativeElement.focus() }, { injector: this.injector });
      }
      this.lastNotesId = id;
    });
  }

  statusView(status: RuntimeStatus): FlowStatusView {
    return flowStatusView(status, false);
  }

  onRenameInput(event: Event): void {
    this.renameChange.emit((event.target as HTMLInputElement).value);
  }

  onNotesInput(event: Event): void {
    this.notesChange.emit((event.target as HTMLTextAreaElement).value);
  }

  onNotesKey(event: KeyboardEvent): void {
    if (isRunShortcut(event)) {
      event.preventDefault();
      this.notesSave.emit();
    }
  }
}
