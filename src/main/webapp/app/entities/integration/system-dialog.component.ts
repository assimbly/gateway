import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { errorMessage } from 'app/entities/api/api.service';
import { ISystem } from 'app/shared/model/integration.model';
import { IntegrationService } from './integration.service';

/**
 * New System and Edit of a System: its name and description. A System is one thing across every canvas, so the dialog
 * stores it at once, not with the canvas's Save.
 */
@Component({
  selector: 'jhi-system-dialog',
  templateUrl: './system-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, FontAwesomeModule],
})
export class SystemDialogComponent {
  /** The System to edit; unset for a new one. */
  system?: ISystem;
  name = '';
  description = '';
  readonly saving = signal(false);
  /** Why the server refused the System, such as a name another System has. */
  readonly refusal = signal<string | undefined>(undefined);

  readonly activeModal = inject(NgbActiveModal);
  private readonly integrationService = inject(IntegrationService);

  save(): void {
    const name = this.name.trim();
    if (!name || this.saving()) {
      return;
    }
    const description = this.description.trim() ? this.description : null;
    const id = this.system?.id;
    const request =
      id === undefined
        ? this.integrationService.createSystem({ name, description })
        : this.integrationService.updateSystem({ id, name, description });
    this.saving.set(true);
    this.refusal.set(undefined);
    request.subscribe({
      next: saved => this.activeModal.close(saved),
      error: error => {
        this.saving.set(false);
        this.refusal.set(errorMessage(error));
      },
    });
  }
}

/** Opens the dialog for a new System, or to edit `system`, and resolves with the System as stored, or undefined on Cancel. */
export function openSystemDialog(modal: NgbModal, system?: ISystem): Promise<ISystem | undefined> {
  const ref = modal.open(SystemDialogComponent, { backdrop: 'static', ariaLabelledBy: 'system-dialog-title' });
  Object.assign(ref.componentInstance as SystemDialogComponent, {
    system,
    name: system?.name ?? '',
    description: system?.description ?? '',
  });
  return ref.result.then(
    (saved: ISystem) => saved,
    (): undefined => undefined,
  );
}
