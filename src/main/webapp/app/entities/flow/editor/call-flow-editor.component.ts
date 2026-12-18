import { Component, OnChanges, output, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { ChannelKind, optionOf, receivingKind } from 'app/entities/integration/integration-graph';
import { IFlow } from 'app/shared/model/flow.model';
import { flowEditorQuery } from '../flow-path';
import { sourceStepOf } from '../flow-status';

/** The Channel kinds a Call Flow carries a message with. */
export type CallFlowKind = Extract<ChannelKind, 'Sync' | 'Async'>;

/** A Call Flow Step as the runtime takes it: the Component of its Channel kind, and its options. */
export interface CallFlowStep {
  componentType: string;
  options: string;
}

/** The Call Flow Component of each Channel kind, on both ends of the Channel: the runtime delivers no other pairing. */
const COMPONENT_OF: Record<CallFlowKind, string> = { Sync: 'flowlink', Async: 'flowlink-async' };

/** The options the panel sets itself; any other option of the Step stays as it is. */
const OWN_OPTIONS = ['transport', 'targetFlowId', 'exchangePattern'];

/** How long an Async Call Flow waits for the answer. Only the Async Component knows it. */
const ASYNC_ONLY_OPTION = 'requestTimeout';

/** The Channel kind of a Call Flow Component; undefined for any other Component. */
export function callFlowKind(componentType: string | null | undefined): CallFlowKind | undefined {
  const component = (componentType ?? '').toLowerCase();
  return component === COMPONENT_OF.Async ? 'Async' : component === COMPONENT_OF.Sync ? 'Sync' : undefined;
}

/** The transport option of a Channel kind. The runtime starts no Call Flow Source and delivers no Call Flow without it. */
export function transportOption(kind: CallFlowKind): string {
  return `transport=${kind.toLowerCase()}`;
}

/** The Channel kind a Flow can be called with, which its Source sets (ADR 0006); undefined when it has no Call Flow Source. */
function receivedKind(flow: IFlow): CallFlowKind | undefined {
  const kind = receivingKind(sourceStepOf(flow.steps));
  return kind === 'Sync' || kind === 'Async' ? kind : undefined;
}

/** The Flows a Call Flow can call: those whose Source is a Call Flow Source, Sync or Async. */
export function callableFlows(flows: IFlow[], exceptFlowId?: number): IFlow[] {
  return flows.filter(flow => flow.id !== exceptFlowId && !!receivedKind(flow));
}

/**
 * The right-hand panel for a Call Flow Step: which Flow it calls, picked from the Flows that have a Call Flow Source.
 * The Flow it calls sets the Channel kind, and with it the Step's Component and transport. As an Action the Step waits
 * for that Flow's answer (InOut); as a Sink it hands the message over (InOnly).
 */
@Component({
  selector: 'jhi-call-flow-editor',
  templateUrl: './call-flow-editor.component.html',
  imports: [FormsModule, FontAwesomeModule, RouterLink],
})
export class CallFlowEditorComponent implements OnChanges {
  readonly componentType = input<string | null>();
  readonly options = input<string | null>();
  readonly kind = input<'ACTION' | 'SINK'>('ACTION');
  readonly flows = input<IFlow[]>([]);
  readonly problem = input<string>();
  readonly deletable = input(false);

  readonly stepChange = output<CallFlowStep>();
  readonly remove = output<void>();

  targetFlowId = '';

  ngOnChanges(): void {
    this.targetFlowId = optionOf(this.options() ?? undefined, 'targetFlowId') ?? '';
  }

  get pattern(): string {
    return this.kind() === 'ACTION' ? 'InOut' : 'InOnly';
  }

  /** The Flow the Step calls, when it is one that can be called. */
  get target(): IFlow | undefined {
    return this.flows().find(flow => String(flow.id) === this.targetFlowId);
  }

  /** The Channel kind of the Flow the Step calls; until one is chosen, that of the Step's own Component. */
  get channelKind(): CallFlowKind {
    const target = this.target;
    return (target ? receivedKind(target) : undefined) ?? callFlowKind(this.componentType()) ?? 'Sync';
  }

  /** Whether the Step is stored with another Component or transport than the Flow it calls receives with. */
  get storedOtherwise(): boolean {
    const kind = this.channelKind;
    const stored = (this.options() ?? '').split('&');
    return !!this.target && (callFlowKind(this.componentType()) !== kind || !stored.includes(transportOption(kind)));
  }

  /** Opens the Flow the Step calls in its own editor. */
  editorQuery(flow: IFlow): Params {
    return flowEditorQuery(flow);
  }

  emit(): void {
    const kind = this.channelKind;
    const dropped = kind === 'Sync' ? [...OWN_OPTIONS, ASYNC_ONLY_OPTION] : OWN_OPTIONS;
    const kept = (this.options() ?? '').split('&').filter(option => option && !dropped.includes(option.split('=', 1)[0]));
    const options = [
      transportOption(kind),
      ...(this.targetFlowId ? [`targetFlowId=${this.targetFlowId}`] : []),
      `exchangePattern=${this.pattern}`,
      ...kept,
    ];
    this.stepChange.emit({ componentType: COMPONENT_OF[kind], options: options.join('&') });
  }
}
