import { Component, OnInit, OnDestroy, signal, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { NgbActiveModal, NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertError } from 'app/shared/alert';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';

import { flowStatusView } from 'app/entities/flow/flow-status';
import { IIntegration } from 'app/shared/model/integration.model';
import { IntegrationService } from './integration.service';
import { IntegrationFlowState } from './integration-flows.service';

@Component({
  selector: 'jhi-integration-delete-dialog',
  templateUrl: './integration-delete-dialog.component.html',
  imports: [FontAwesomeModule, AlertError],
})
export class IntegrationDeleteDialogComponent {
  protected integrationService = inject(IntegrationService);
  activeModal = inject(NgbActiveModal);
  protected eventManager = inject(EventManager);
  protected router = inject(Router);

  integration!: IIntegration;
  /** The Integration's Flows, when the opener knows: then it is only deleted with them. */
  flows?: IntegrationFlowState[];
  /** Whether it is the Gateway's only Integration, when the opener knows: a Gateway keeps one for its settings. */
  only?: boolean;
  /** True while the delete runs, so a second click doesn't send it again. */
  readonly deleting = signal(false);

  clear() {
    this.activeModal.dismiss('cancel');
  }

  /** The Flows to stop before it can be deleted with its Flows: the runtime would keep them running without their design. */
  get busyFlows(): IntegrationFlowState[] {
    return (this.flows ?? []).filter(flow => flow.status === 'active' || flow.status === 'paused');
  }

  statusOf(flow: IntegrationFlowState): string {
    return flowStatusView(flow.status, flow.draft).label;
  }

  confirmDelete(id: number, withFlows = false) {
    this.deleting.set(true);
    this.integrationService.delete(id, withFlows).subscribe({
      next: () => {
        this.eventManager.broadcast(new EventWithContent('integrationListModification', 'Deleted a integration'));
        this.activeModal.dismiss(true);
      },
      error: () => this.deleting.set(false),
    });
  }
}
