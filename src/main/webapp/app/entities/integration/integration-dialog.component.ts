import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { errorMessage } from 'app/entities/api/api.service';
import { IIntegration } from 'app/shared/model/integration.model';

import { IntegrationService } from './integration.service';

/** New and Edit of an Integration: its name and description. */
@Component({
  selector: 'jhi-integration-dialog',
  templateUrl: './integration-dialog.component.html',
  imports: [FormsModule, FontAwesomeModule],
})
export class IntegrationDialogComponent implements OnInit {
  /** The Integration to edit, as it was loaded; none for a new one. */
  integration?: IIntegration;

  name = '';
  description = '';
  readonly saving = signal(false);
  readonly error = signal<string | undefined>(undefined);

  readonly activeModal = inject(NgbActiveModal);
  private readonly integrationService = inject(IntegrationService);
  private readonly eventManager = inject(EventManager);
  private readonly router = inject(Router);

  ngOnInit(): void {
    this.name = this.integration?.name ?? '';
    this.description = this.integration?.description ?? '';
  }

  save(): void {
    const name = this.name.trim();
    if (!name || this.saving()) {
      return;
    }
    const description = this.description.trim() ? this.description : null;
    // A new Integration gets the Gateway settings from the Gateway, also the first one.
    const request = this.integration
      ? this.integrationService.update({ ...this.integration, name, description })
      : this.integrationService.create({ name, description });
    this.saving.set(true);
    this.error.set(undefined);
    request.subscribe({
      next: response => {
        this.eventManager.broadcast(new EventWithContent('integrationListModification', 'saved'));
        this.activeModal.close(true);
        // A new Integration opens, so the user sees what was made and can go on with it.
        const id = response.body?.id;
        if (!this.integration && id) {
          void this.router.navigate(['/integrations', id]);
        }
      },
      error: err => {
        this.saving.set(false);
        this.error.set(errorMessage(err));
      },
    });
  }
}
