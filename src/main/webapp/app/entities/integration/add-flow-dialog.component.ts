import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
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
  /** The Flow's name; for an API, the API's name. */
  name: string;
  /** `api` adds an API with one Operation, whose Handler Flow stands for it on the canvas. */
  editorType: FlowTypeOption;
  /** The Channel kind chosen; unset when none was asked, the kind was fixed or for an API. */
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
  /** The kinds to offer when asked, with why not every kind; all four by default. */
  kinds?: SwitchableKind[];
  kindsReason?: string;
  /** The kind to preselect, with the Broker and Topic of a Queue or Topic. */
  kind?: SwitchableKind;
  connectionId?: number;
  topic?: string;
  /** The kind the Channel has to have, shown read-only with why; the kind is not asked then. */
  fixedKind?: { kind: SwitchableKind; reason: string };
  integrationId?: number;
  /** The Integration's name, which a suggested Flow name starts with; unset for the default Integration. */
  integrationName?: string;
  /** Whether the Flow is added in the Default Integration, the only one a Camel route Flow can be in (ADR 0007). */
  standalone?: boolean;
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

/** A Flow type the dialog offers: one made on the canvas, or an API, made on the canvas as its Operation's Handler Flow. */
export type FlowTypeOption = CanvasEditorType | 'api';

interface TypeChoice {
  type: FlowTypeOption;
  title: string;
  description: string;
  icon: IconProp;
}

const VISUAL: TypeChoice = { type: 'visual', title: 'Visual Flow', description: 'Connect Steps on a canvas, no code.', icon: 'sitemap' };
const MAPPER: TypeChoice = {
  type: 'mapper',
  title: 'Mapper',
  description: 'A Visual Flow that starts with a Mapper Step.',
  icon: 'wand-magic-sparkles',
};
const API: TypeChoice = {
  type: 'api',
  title: 'API',
  description: 'An OpenAPI REST API; it takes messages in through its Operations.',
  icon: 'plug',
};

// An API takes messages in, so it is a Source; a Mapper translates a message it received.
const TYPE_CHOICES: Record<FlowRole, TypeChoice[]> = { source: [VISUAL, API], action: [VISUAL, MAPPER], sink: [VISUAL, MAPPER] };

const KINDS: SwitchableKind[] = ['Sync', 'Async', 'Queue', 'Topic'];

/**
 * Adds a Flow on an Integration's canvas: its name, role and editor type, and, when it is joined to another Flow, the
 * Channel kind. Visual and Mapper Flows and APIs are made on the canvas, so this only closes with the choice; Script and
 * Camel route Flows are built in their own editor, which the links below the types open. An API, offered for a Source,
 * is never joined: its Handler Flow answers each request with its Response, so no Channel kind is asked for it.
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
  kinds: SwitchableKind[] = KINDS;
  kindsReason?: string;
  kind?: SwitchableKind;
  connectionId?: number;
  topic?: string;
  fixedKind?: { kind: SwitchableKind; reason: string };
  integrationId?: number;
  integrationName?: string;
  standalone = false;
  returnTo?: string;

  readonly activeModal = inject(NgbActiveModal);
  private readonly injector = inject(Injector);
  readonly noBrokerReason = NO_BROKER;
  readonly noRouteReason = 'A Camel route Flow is a Standalone Flow: add it in the Default Integration.';

  protected roleChoices: RoleChoice[] = [];
  protected readonly role = signal<FlowRole>('source');
  protected readonly name = signal('');
  /** The user typed a name, so a change of role no longer proposes one. */
  private typed = false;
  private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('nameField');
  protected readonly flowType = signal<FlowTypeOption>('visual');
  protected readonly typeChoices = computed(() => TYPE_CHOICES[this.role()]);
  /** An API is not joined to another Flow, so the dialog sets up no Channel for it. */
  protected readonly api = computed(() => this.flowType() === 'api');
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
      (this.api() ||
        !this.kindAsked() ||
        !this.onBroker() ||
        (this.chosenConnection() !== undefined && (this.chosenKind() !== 'Topic' || (!!this.topicName().trim() && !this.topicProblem())))),
  );

  ngOnInit(): void {
    this.roleChoices = this.roles.map(role => ROLE_CHOICES[role]);
    this.role.set(this.roles[0]);
    this.name.set(newFlowName(this.roles[0], this.takenNames, this.integrationName));
    const onBroker = this.kind === 'Queue' || this.kind === 'Topic';
    const preselected = this.kind && (!onBroker || this.brokers.length) ? this.kind : 'Sync';
    this.chosenKind.set(this.kinds.includes(preselected) ? preselected : this.kinds[0]);
    const known = this.brokers.find(broker => broker.id === this.connectionId);
    this.chosenConnection.set(known?.id ?? (this.brokers.length === 1 ? this.brokers[0].id : undefined));
    this.topicName.set(this.topic ?? '');
  }

  /** Whether a Queue or Topic is offered, which needs a Connection to a Broker. */
  protected offersBroker(): boolean {
    return this.kinds.some(kind => kind === 'Queue' || kind === 'Topic');
  }

  /** The kind is chosen here; with a fixed kind it is only shown. */
  protected kindAsked(): boolean {
    return this.askKind && !this.fixedKind;
  }

  protected chooseRole(role: FlowRole): void {
    this.role.set(role);
    if (!TYPE_CHOICES[role].some(choice => choice.type === this.flowType())) {
      this.flowType.set('visual');
    }
    if (!this.typed) {
      this.name.set(newFlowName(role, this.takenNames, this.integrationName));
      // Only once the new suggestion is in the field, and not when the user has moved on to another field.
      afterNextRender(
        () => {
          const field = this.nameField().nativeElement;
          if (field === document.activeElement) {
            field.select();
          }
        },
        { injector: this.injector },
      );
    }
  }

  /** A suggested name is selected when the field gets focus, also from ngbAutofocus, so typing replaces it. */
  protected onNameFocus(): void {
    if (!this.typed) {
      this.nameField().nativeElement.select();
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

  add(): void {
    if (!this.ready()) {
      return;
    }
    const choice: AddFlowChoice = { role: this.role(), name: this.name().trim(), editorType: this.flowType() };
    this.activeModal.close(this.kindAsked() && !this.api() ? { ...choice, channel: this.channel() } : choice);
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
