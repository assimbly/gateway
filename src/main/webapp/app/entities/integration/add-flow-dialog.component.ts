import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { CanvasEditorType, ReceivingChannel, newFlowName } from 'app/entities/flow/templates/role-flow';
import { IConnection } from 'app/shared/model/connection.model';
import { FLOW_ROLES, FlowRole } from 'app/shared/model/flow.model';
import { NO_BROKER, SwitchableKind, TOPIC_NAME_RULE, validTopicName } from './integration-edit';

/** What the user chose in the Add a Flow dialog, for a Flow made on the canvas. */
export interface AddFlowChoice {
  role: FlowRole;
  name: string;
  editorType: CanvasEditorType;
  /** The Channel kind chosen; unset when none was asked or the kind was fixed. */
  channel?: ReceivingChannel;
}

/** What the dialog offers; set by whoever opens it. */
export interface AddFlowSetup {
  /** The roles to offer, in this order; the first is preselected. */
  roles: FlowRole[];
  /** The names of the Flows of the Gateway, which the new Flow's name must differ from. */
  takenNames: string[];
  /** The Connections to a Broker a Queue or Topic Channel can go over (`brokersOf`). */
  brokers: IConnection[];
  /** The Topics Flows send or listen to, to suggest one of. */
  topics: string[];
  /** Whether to ask for the Channel kind of the Channel the new Flow is joined by. */
  askKind?: boolean;
  /** The kind to preselect, with the Broker and Topic of a Queue or Topic. */
  kind?: SwitchableKind;
  connectionId?: number;
  topic?: string;
  /** The kind the Channel has to have, shown read-only with why; the kind is not asked then. */
  fixedKind?: { kind: SwitchableKind; reason: string };
  integrationId?: number;
  /** Where the editor of a Script or Camel route Flow leads back to. */
  returnTo?: string;
}

interface RoleChoice {
  role: FlowRole;
  title: string;
  description: string;
}

// As CONTEXT.md describes a Flow role.
const ROLE_CHOICES: Record<FlowRole, RoleChoice> = {
  source: {
    role: 'source',
    title: 'Source',
    description: 'Takes messages in from outside Assimbly, a schedule or an API, never from another Flow.',
  },
  action: {
    role: 'action',
    title: 'Action',
    description: 'Receives from and sends to other Flows and stays inside Assimbly; it may enrich the message from a System.',
  },
  sink: { role: 'sink', title: 'Sink', description: 'Receives from another Flow and delivers the message to its final destination.' },
};

const CANVAS_TYPES: { editorType: CanvasEditorType; title: string; description: string; icon: IconProp }[] = [
  { editorType: 'visual', title: 'Visual', description: 'Connect Steps on a canvas, no code.', icon: 'sitemap' },
  { editorType: 'mapper', title: 'Mapper', description: 'A Visual Flow that starts with a Mapper Step.', icon: 'wand-magic-sparkles' },
];

const KINDS: SwitchableKind[] = ['Sync', 'Async', 'Queue', 'Topic'];

/**
 * Adds a Flow on an Integration's canvas: its role, name and editor type, and, when it is joined to another Flow, the
 * Channel kind. Visual and Mapper Flows are made on the canvas, so this only closes with the choice; Script, Camel route
 * and API Flows are built in their own editor, which the links below them open.
 */
@Component({
  selector: 'jhi-add-flow-dialog',
  templateUrl: './add-flow-dialog.component.html',
  styleUrl: './add-flow-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FontAwesomeModule],
})
export class AddFlowDialogComponent implements AddFlowSetup, OnInit {
  roles: FlowRole[] = [...FLOW_ROLES];
  takenNames: string[] = [];
  brokers: IConnection[] = [];
  topics: string[] = [];
  askKind = false;
  kind?: SwitchableKind;
  connectionId?: number;
  topic?: string;
  fixedKind?: { kind: SwitchableKind; reason: string };
  integrationId?: number;
  returnTo?: string;

  readonly activeModal = inject(NgbActiveModal);
  readonly canvasTypes = CANVAS_TYPES;
  readonly kinds = KINDS;
  readonly noBrokerReason = NO_BROKER;

  protected roleChoices: RoleChoice[] = [];
  protected readonly role = signal<FlowRole>('source');
  protected readonly name = signal('');
  /** The user typed a name, so a change of role no longer proposes one. */
  private typed = false;
  protected readonly editorType = signal<CanvasEditorType>('visual');
  protected readonly chosenKind = signal<SwitchableKind>('Sync');
  protected readonly chosenConnection = signal<number | undefined>(undefined);
  protected readonly topicName = signal('');

  protected readonly nameProblem = computed(() => {
    const name = this.name().trim();
    if (!name) {
      return 'Give the Flow a name.';
    }
    const taken = this.takenNames.some(other => other?.trim().toLowerCase() === name.toLowerCase());
    return taken ? `There is a Flow named ${name} already.` : undefined;
  });
  protected readonly topicProblem = computed(() => {
    const name = this.topicName().trim();
    return name && !validTopicName(name) ? TOPIC_NAME_RULE : undefined;
  });
  protected readonly onBroker = computed(() => this.chosenKind() === 'Queue' || this.chosenKind() === 'Topic');
  protected readonly ready = computed(
    () =>
      !this.nameProblem() &&
      (!this.kindAsked() ||
        !this.onBroker() ||
        (this.chosenConnection() !== undefined && (this.chosenKind() !== 'Topic' || (!!this.topicName().trim() && !this.topicProblem())))),
  );

  ngOnInit(): void {
    this.roleChoices = this.roles.map(role => ROLE_CHOICES[role]);
    this.role.set(this.roles[0]);
    this.name.set(newFlowName(this.roles[0], this.takenNames));
    const onBroker = this.kind === 'Queue' || this.kind === 'Topic';
    this.chosenKind.set(this.kind && (!onBroker || this.brokers.length) ? this.kind : 'Sync');
    const known = this.brokers.find(broker => broker.id === this.connectionId);
    this.chosenConnection.set(known?.id ?? (this.brokers.length === 1 ? this.brokers[0].id : undefined));
    this.topicName.set(this.topic ?? '');
  }

  /** The kind is chosen here; with a fixed kind it is only shown. */
  protected kindAsked(): boolean {
    return this.askKind && !this.fixedKind;
  }

  protected chooseRole(role: FlowRole): void {
    this.role.set(role);
    if (!this.typed) {
      this.name.set(newFlowName(role, this.takenNames));
    }
  }

  protected onName(event: Event): void {
    this.typed = true;
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected onConnection(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.chosenConnection.set(value ? Number(value) : undefined);
  }

  protected onTopic(event: Event): void {
    this.topicName.set((event.target as HTMLInputElement).value);
  }

  /** The editor links of a Script or Camel route Flow; an absent parameter is left out of the link. */
  protected editorQuery(editor: 'script' | 'route'): Params {
    return {
      mode: 'edit',
      editor,
      name: this.name().trim() || undefined,
      integration: this.integrationId,
      role: this.role(),
      returnTo: this.returnTo,
    };
  }

  protected apiQuery(): Params {
    return { name: this.name().trim() || undefined };
  }

  add(): void {
    if (!this.ready()) {
      return;
    }
    const choice: AddFlowChoice = { role: this.role(), name: this.name().trim(), editorType: this.editorType() };
    this.activeModal.close(this.kindAsked() ? { ...choice, channel: this.channel() } : choice);
  }

  private channel(): ReceivingChannel {
    const kind = this.chosenKind();
    const connectionId = this.chosenConnection()!;
    if (kind === 'Queue') {
      return { kind, connectionId };
    }
    return kind === 'Topic' ? { kind, connectionId, topic: this.topicName().trim() } : { kind };
  }
}

/** Opens the dialog and resolves with what the user chose, or undefined when it is closed or an editor link was followed. */
export function addAFlow(modal: NgbModal, setup: AddFlowSetup): Promise<AddFlowChoice | undefined> {
  const ref = modal.open(AddFlowDialogComponent, { size: 'lg', backdrop: 'static', ariaLabelledBy: 'add-flow-title' });
  Object.assign(ref.componentInstance as AddFlowDialogComponent, setup);
  return ref.result.then(
    (choice: AddFlowChoice) => choice,
    (): undefined => undefined,
  );
}
