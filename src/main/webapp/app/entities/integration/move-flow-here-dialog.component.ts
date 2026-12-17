import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { forkJoin } from 'rxjs';

import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { AlertError } from 'app/shared/alert';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { ROUTE_FLOW_STANDALONE, isRouteFlow } from './integration-graph';
import { IntegrationService } from './integration.service';

/** Every Flow of the Gateway at once, as the canvas reads them. */
const ALL_FLOWS = 1000;

/** Moves a Flow of another Integration into this one, from its canvas, as the Flows list's Move to Integration does. */
@Component({
  selector: 'jhi-move-flow-here-dialog',
  templateUrl: './move-flow-here-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, FontAwesomeModule, AlertError],
})
export class MoveFlowHereDialogComponent implements OnInit {
  /** The Integration to move a Flow into; set by the canvas that opens the dialog. */
  integration?: IIntegration;

  /**
   * The Flows of the other Integrations, by name, each with its Integration's name; undefined while they load. A Camel
   * route Flow is `refused` outside the Default Integration: it is a Standalone Flow (ADR 0007).
   */
  readonly candidates = signal<{ flow: IFlow; integrationName: string; refused: boolean }[] | undefined>(undefined);
  readonly refusesRoutes = computed(() => !!this.candidates()?.some(candidate => candidate.refused));
  readonly noRouteReason = ROUTE_FLOW_STANDALONE;
  readonly flowId = signal<number | undefined>(undefined);
  readonly moving = signal(false);
  readonly loadFailed = signal(false);

  readonly activeModal = inject(NgbActiveModal);
  private readonly flowService = inject(FlowService);
  private readonly integrationService = inject(IntegrationService);
  private readonly eventManager = inject(EventManager);
  private readonly flowSelect = viewChild<ElementRef<HTMLSelectElement>>('flowSelect');

  constructor() {
    // ngbAutofocus can't reach the select: the modal focuses when it opens, and the select only appears once the Flows are read.
    afterRenderEffect(() => this.flowSelect()?.nativeElement.focus());
  }

  ngOnInit(): void {
    forkJoin({
      flows: this.flowService.query({ page: 0, size: ALL_FLOWS }),
      integrations: this.integrationService.query(),
    }).subscribe({
      next: ({ flows, integrations }) => {
        const names = new Map((integrations.body ?? []).map(integration => [integration.id, integration.name ?? '']));
        const candidates = (flows.body ?? [])
          .filter(flow => flow.integrationId !== this.integration?.id)
          .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
          .map(flow => ({
            flow,
            integrationName: names.get(flow.integrationId) || 'another Integration',
            refused: !this.integration?.standalone && isRouteFlow(flow),
          }));
        // Nothing is chosen at first: Move moves only a Flow the user picked.
        this.candidates.set(candidates);
      },
      // The alert in the dialog shows why; without the Flows there is nothing to move.
      error: () => this.loadFailed.set(true),
    });
  }

  clear(): void {
    this.activeModal.dismiss('cancel');
  }

  move(): void {
    const id = this.flowId();
    const integrationId = this.integration?.id;
    if (id == null || integrationId == null || this.moving()) {
      return;
    }
    this.moving.set(true);
    this.flowService.moveToIntegration(id, integrationId).subscribe({
      next: () => {
        this.eventManager.broadcast(new EventWithContent('flowListModification', 'moved'));
        this.activeModal.close(true);
      },
      // The alert in the dialog shows why; the user can try again.
      error: () => this.moving.set(false),
    });
  }
}
