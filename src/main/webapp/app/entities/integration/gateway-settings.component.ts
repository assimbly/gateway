import { Component, OnInit, TemplateRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';

import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { errorMessage } from 'app/entities/api/api.service';
import { Components } from 'app/shared/camel/component-type';
import { SaveShortcutDirective } from 'app/shared/keyboard';
import { EnvironmentType, IGatewaySettings } from 'app/shared/model/integration.model';
import { IntegrationService } from './integration.service';
import { enumLabel } from './gateway-stage.service';

/** Administration → Gateway settings: the settings every Integration of the Gateway shares, and Restart Gateway. */
@Component({
  selector: 'jhi-gateway-settings',
  templateUrl: './gateway-settings.component.html',
  imports: [FormsModule, RouterLink, FontAwesomeModule, SaveShortcutDirective],
})
export class GatewaySettingsComponent implements OnInit {
  private readonly integrationService = inject(IntegrationService);
  private readonly eventManager = inject(EventManager);
  private readonly modalService = inject(NgbModal);
  private restartDialog?: NgbModalRef;

  readonly label = enumLabel;
  readonly stages = [EnvironmentType.DEVELOPMENT, EnvironmentType.TEST, EnvironmentType.ACCEPTANCE, EnvironmentType.PRODUCTION];
  readonly sourceComponents: string[];
  readonly sinkComponents: string[];

  /** The settings as loaded; the form edits this object, and the type and connector type go back unchanged. */
  readonly settings = signal<IGatewaySettings | undefined>(undefined);
  readonly loading = signal(true);
  /** Missing when the Gateway has no Integration to hold the settings yet. */
  readonly loadFailed = signal<'missing' | 'failed' | undefined>(undefined);
  readonly saving = signal(false);
  readonly saved = signal(false);
  /** Why the Gateway refused the settings. */
  readonly error = signal<string | undefined>(undefined);
  readonly restarting = signal(false);
  readonly restartMessage = signal('');

  constructor() {
    const types = inject(Components).types;
    this.sourceComponents = types
      .filter(component => component.producerOnly === false)
      .map(component => component.name)
      .sort();
    this.sinkComponents = types
      .filter(component => component.consumerOnly === false)
      .map(component => component.name)
      .sort();
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(undefined);
    this.integrationService.getGatewaySettings().subscribe({
      next: settings => {
        this.settings.set(settings);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.loading.set(false);
        this.loadFailed.set(err.status === 404 ? 'missing' : 'failed');
      },
    });
  }

  save(): void {
    const settings = this.settings();
    if (!settings || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.saved.set(false);
    this.error.set(undefined);
    this.integrationService.saveGatewaySettings(settings).subscribe({
      next: result => {
        this.settings.set(result);
        this.saving.set(false);
        this.saved.set(true);
        // the stage badge beside the brand and the Integrations page follow the saved settings
        this.eventManager.broadcast(new EventWithContent('integrationListModification', 'Saved the Gateway settings'));
      },
      error: err => {
        this.saving.set(false);
        this.error.set(errorMessage(err));
      },
    });
  }

  openRestart(template: TemplateRef<unknown>): void {
    this.restartMessage.set('');
    this.restartDialog = this.modalService.open(template, { ariaLabelledBy: 'restart-gateway-title' });
  }

  closeRestart(): void {
    this.restartDialog?.dismiss();
  }

  /** Stops the Gateway, then starts it again. The id is not used: the whole Gateway restarts. */
  restart(): void {
    this.restarting.set(true);
    this.restartMessage.set('');
    this.integrationService.stop(1).subscribe({
      next: () =>
        this.integrationService.start(1).subscribe({
          next: () => this.restarted('The Gateway has restarted.'),
          error: (err: HttpErrorResponse) => this.restarted(`The Gateway failed to start: ${err.message}`),
        }),
      error: (err: HttpErrorResponse) => this.restarted(`The Gateway failed to stop: ${err.message}`),
    });
  }

  private restarted(message: string): void {
    this.restarting.set(false);
    this.restartMessage.set(message);
  }
}
