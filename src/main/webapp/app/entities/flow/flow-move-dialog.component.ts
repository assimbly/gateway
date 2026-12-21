import { Component, ElementRef, OnInit, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';

import { AlertError } from 'app/shared/alert';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { IntegrationService } from 'app/entities/integration/integration.service';

import { FlowService } from './flow.service';

/** Moves a Flow to another Integration: a Flow is always in exactly one. */
@Component({
  selector: 'jhi-flow-move-dialog',
  templateUrl: './flow-move-dialog.component.html',
  imports: [FormsModule, FontAwesomeModule, AlertError],
})
export class FlowMoveDialogComponent implements OnInit {
  /** The Flow to move, as its row has it. */
  flow?: IFlow;
  /** The Integration to move the Flow to. */
  integrationId?: number;

  /** The Integrations of the Gateway; undefined while they load. */
  readonly integrations = signal<IIntegration[] | undefined>(undefined);
  readonly moving = signal(false);
  readonly loadFailed = signal(false);

  /** The Integrations the Flow can move to: every one but its own, by name; undefined while they load. */
  readonly targets = computed(() =>
    this.integrations()
      ?.filter(integration => integration.id !== this.flow?.integrationId)
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
  );
  readonly currentName = computed(() => this.integrations()?.find(integration => integration.id === this.flow?.integrationId)?.name);

  readonly activeModal = inject(NgbActiveModal);
  private readonly flowService = inject(FlowService);
  private readonly integrationService = inject(IntegrationService);
  private readonly eventManager = inject(EventManager);
  private readonly integrationSelect = viewChild<ElementRef<HTMLSelectElement>>('integrationSelect');

  constructor() {
    // ngbAutofocus can't reach the select: the modal focuses when it opens, and the select only appears once the Integrations are read.
    afterRenderEffect(() => this.integrationSelect()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.integrationService.query().subscribe({
      next: res => {
        this.integrations.set(res.body ?? []);
        this.integrationId = this.targets()?.[0]?.id;
      },
      // The alert in the dialog shows why; without the Integrations there is nothing to move to.
      error: () => this.loadFailed.set(true),
    });
  }

  clear(): void {
    this.activeModal.dismiss('cancel');
  }

  move(): void {
    const id = this.flow?.id;
    const integrationId = this.integrationId;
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
