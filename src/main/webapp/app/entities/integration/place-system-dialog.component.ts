import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal, NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { errorMessage } from 'app/entities/api/api.service';
import { ISystem } from 'app/shared/model/integration.model';
import { IntegrationService } from './integration.service';

/** What the dialog closes with: the System to place, or 'new' when the user wants to create one instead. */
export type PlaceSystemChoice = ISystem | 'new';

/** Set when the dialog attaches a System to a Flow: its title and the button that adds the System. */
export interface AttachSystem {
  title: string;
  action: string;
}

/**
 * Picks a System of the Gateway that is not on this canvas yet, to place it there. A System that is placed nowhere can
 * be deleted here too: this is the one place that lists the Systems. To attach a System to a Flow it also offers the
 * Systems on this canvas already, which only get the line.
 */
@Component({
  selector: 'jhi-place-system-dialog',
  templateUrl: './place-system-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FontAwesomeModule],
})
export class PlaceSystemDialogComponent implements OnInit {
  /** The ids of the Systems on the canvas, with its unsaved changes; set by the canvas that opens the dialog. */
  placedIds: number[] = [];
  /** Set by the canvas to attach a System to a Flow. */
  attach?: AttachSystem;

  /** The Systems not on the canvas, by name; undefined while they load. */
  readonly candidates = signal<ISystem[] | undefined>(undefined);
  /** The Systems on the canvas, by name, offered only to attach one to a Flow. */
  readonly onCanvas = signal<ISystem[]>([]);
  readonly loadFailed = signal(false);
  readonly systemId = signal<number | undefined>(undefined);
  /** The System whose Delete waits for a yes, as deleting can't be undone. */
  readonly confirming = signal<number | undefined>(undefined);
  readonly deleting = signal(false);
  /** Why the server refused to delete a System, such as a canvas it is still on. */
  readonly refusal = signal<string | undefined>(undefined);

  readonly activeModal = inject(NgbActiveModal);
  private readonly integrationService = inject(IntegrationService);

  ngOnInit(): void {
    this.integrationService.querySystems().subscribe({
      next: systems => {
        this.onCanvas.set(this.attach ? systems.filter(system => this.placedIds.includes(system.id!)) : []);
        this.candidates.set(systems.filter(system => !this.placedIds.includes(system.id!)));
      },
      error: () => this.loadFailed.set(true),
    });
  }

  /** "on Invoice, Order" for a System on other canvases, so the user sees where it is in use. */
  placedOn(system: ISystem): string {
    const names = (system.integrations ?? []).map(integration => integration.name);
    return names.length ? `on ${names.join(', ')}` : '';
  }

  place(): void {
    const chosen = [...this.onCanvas(), ...(this.candidates() ?? [])].find(system => system.id === this.systemId());
    if (chosen) {
      this.activeModal.close(chosen);
    }
  }

  newSystem(): void {
    this.activeModal.close('new');
  }

  askDelete(id: number): void {
    this.refusal.set(undefined);
    this.confirming.set(id);
  }

  delete(system: ISystem): void {
    if (this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.integrationService.deleteSystem(system.id!).subscribe({
      next: () => {
        this.candidates.update(all => all?.filter(other => other.id !== system.id));
        if (this.systemId() === system.id) {
          this.systemId.set(undefined);
        }
        this.confirming.set(undefined);
        this.deleting.set(false);
      },
      error: error => {
        this.refusal.set(errorMessage(error));
        this.confirming.set(undefined);
        this.deleting.set(false);
      },
    });
  }
}

/** Opens the dialog and resolves with what the user chose, or undefined on Cancel. */
export function placeASystem(modal: NgbModal, placedIds: number[], attach?: AttachSystem): Promise<PlaceSystemChoice | undefined> {
  const ref = modal.open(PlaceSystemDialogComponent, { backdrop: 'static', ariaLabelledBy: 'place-system-title' });
  const dialog = ref.componentInstance as PlaceSystemDialogComponent;
  dialog.placedIds = placedIds;
  if (attach) {
    dialog.attach = attach;
  }
  return ref.result.then(
    (choice: PlaceSystemChoice) => choice,
    (): undefined => undefined,
  );
}
