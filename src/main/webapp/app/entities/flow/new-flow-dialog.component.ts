import { Component, inject } from '@angular/core';

import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';

import { IIntegration } from 'app/shared/model/integration.model';

import { FlowTypeChoicesComponent } from './flow-type-choices.component';

/** Creates a Flow: opens the editor for the chosen Flow type, or the Import page to bring one in from a file. */
@Component({
  selector: 'jhi-new-flow-dialog',
  templateUrl: './new-flow-dialog.component.html',
  imports: [FlowTypeChoicesComponent],
})
export class NewFlowDialogComponent {
  readonly activeModal = inject(NgbActiveModal);
  /** The Integrations a new Flow can go to, and the one to preselect; set by whoever opens the dialog. */
  integrations: IIntegration[] = [];
  integrationId?: number;
  /** Where the editor of the new Flow leads back to; none from the Flows list. */
  returnTo?: string;
}
