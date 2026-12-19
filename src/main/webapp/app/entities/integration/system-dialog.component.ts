import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { errorMessage } from 'app/entities/api/api.service';
import { ISystem } from 'app/shared/model/integration.model';
import { IntegrationService } from './integration.service';

/**
 * New System and Edit of a System: its name, description and website. A System is one thing across every canvas, so the
 * dialog stores it at once, not with the canvas's Save.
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
  url = '';
  readonly saving = signal(false);
  /** Why the server refused the System, such as a name another System has. */
  readonly refusal = signal<string | undefined>(undefined);

  readonly activeModal = inject(NgbActiveModal);
  private readonly integrationService = inject(IntegrationService);

  /** Why the website can't be saved; unset while it is empty or an http or https url. */
  get urlProblem(): string | undefined {
    const url = this.url.trim();
    return url && !isWebsite(url) ? 'Enter an http or https url, such as https://www.example.com.' : undefined;
  }

  save(): void {
    const name = this.name.trim();
    if (!name || this.urlProblem || this.saving()) {
      return;
    }
    const description = this.description.trim() ? this.description : null;
    const url = this.url.trim() || null;
    const id = this.system?.id;
    const request =
      id === undefined
        ? this.integrationService.createSystem({ name, description, url })
        : this.integrationService.updateSystem({ id, name, description, url });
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
    url: system?.url ?? '',
  });
  return ref.result.then(
    (saved: ISystem) => saved,
    (): undefined => undefined,
  );
}

/** Whether `url` is an absolute http or https url with a host: the only kind a System links to and the canvas opens. */
export function isWebsite(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return (protocol === 'http:' || protocol === 'https:') && hostname !== '';
  } catch {
    return false;
  }
}
