import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { IConnection } from 'app/shared/model/connection.model';
import { SwitchableKind } from './integration-edit';

/** Asks the question of a change to a Queue or Topic Channel together with the Connection to a Broker it goes over. */
@Component({
  selector: 'jhi-broker-choice-dialog',
  templateUrl: './broker-choice-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
})
export class BrokerChoiceDialogComponent {
  title = 'Change the Channel kind?';
  message = '';
  /** The kind the receiver changes to, which the confirm button names. */
  kind: SwitchableKind = 'Queue';
  /** What the confirm button says instead, when the yes is to something other than a change of kind. */
  confirmLabel?: string;
  connections: IConnection[] = [];
  /** The Connection picked; it starts as the one the receiver already uses, if any. */
  connectionId?: number;

  readonly activeModal = inject(NgbActiveModal);
}

/** Opens the dialog and resolves with the id of the Connection picked, or undefined when it is closed without one. */
export function chooseBroker(
  modal: NgbModal,
  message: string,
  connections: IConnection[],
  preselected: number | undefined,
  kind: SwitchableKind,
  labels?: { title: string; confirm: string },
): Promise<number | undefined> {
  const ref = modal.open(BrokerChoiceDialogComponent, { backdrop: 'static', ariaLabelledBy: 'broker-choice-title' });
  const said = labels ? { title: labels.title, confirmLabel: labels.confirm } : {};
  Object.assign(ref.componentInstance as BrokerChoiceDialogComponent, { message, kind, connections, connectionId: preselected, ...said });
  return ref.result.then(
    (id: number) => id,
    (): undefined => undefined,
  );
}
