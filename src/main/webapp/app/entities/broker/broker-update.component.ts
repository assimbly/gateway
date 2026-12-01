import { ChangeDetectorRef, Component, HostListener, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, Observable, concatMap, finalize, firstValueFrom, switchMap, tap } from 'rxjs';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertError } from 'app/shared/alert';
import { NgbModal, NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { CodemirrorComponent, CodemirrorModule } from '@ctrl/ngx-codemirror';

import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { IBroker } from 'app/shared/model/broker.model';
import { SaveShortcutDirective } from 'app/shared/keyboard';
import { BrokerService } from './broker.service';
import { ThemeService } from 'app/core/theme';

import { artemisBrokerConfiguration, activemqBrokerConfiguration } from './broker-configuration';

import 'codemirror/addon/edit/closetag';

@Component({
  selector: 'jhi-broker-update',
  templateUrl: './broker-update.component.html',
  imports: [FormsModule, FontAwesomeModule, AlertError, NgbModule, CodemirrorModule, SaveShortcutDirective],
})
export class BrokerUpdateComponent implements OnInit {
  protected brokerService = inject(BrokerService);
  protected activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly modalService = inject(NgbModal);
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild('codeEditor') private codeEditor?: CodemirrorComponent;
  @ViewChild('editForm') private editForm?: NgForm;
  readonly themeService = inject(ThemeService);

  broker!: IBroker;
  brokerConfiguration!: string;
  artemisConfiguration!: string;
  activemqConfiguration!: string;
  isSaving!: boolean;

  namePopoverMessage!: string;
  typePopoverMessage!: string;
  configurationTypePopoverMessage!: string;
  brokerConfigurationPopoverMessage!: string;

  ngOnInit() {
    this.isSaving = false;
    this.setPopoverMessages();
    this.setDefaultConfiguration();
    this.activatedRoute.data
      .pipe(
        switchMap(({ broker }) => {
          this.broker = broker;
          if (this.broker.id !== undefined) {
            return this.brokerService.getBrokerConfiguration(this.broker.id, this.broker.type!);
          }
          this.broker.name = this.broker.name || 'default';
          this.broker.autoStart = true;
          this.broker.type = 'artemis';
          this.broker.configurationType = 'file';
          this.brokerConfiguration = this.artemisConfiguration;
          return EMPTY;
        }),
      )
      .subscribe(brokerConfiguration => {
        const body = brokerConfiguration.body ?? '';
        if (this.broker.type === 'artemis') {
          this.artemisConfiguration = body;
          this.brokerConfiguration = body;
        } else {
          this.activemqConfiguration = body;
          this.brokerConfiguration = body;
        }
        // Force CodeMirror to pick up late-loaded content (ngModel does not update CM after init).
        setTimeout(() => {
          const cm = this.codeEditor?.codeMirror as { setValue?: (v: string) => void; refresh?: () => void } | undefined;
          if (cm?.setValue) {
            cm.setValue(body);
            cm.refresh?.();
          }
          // Showing the saved file is not a change of the user's.
          this.editForm?.form.markAsPristine();
        }, 0);
      });
  }

  setDefaultConfiguration() {
    this.artemisConfiguration = artemisBrokerConfiguration;
    this.activemqConfiguration = activemqBrokerConfiguration;
  }

  /**
   * Cancel and a finished Save go to the Brokers. Not one step back in the browser's history: when the user chooses to
   * keep editing, that step is already taken and the next Cancel would go one page too far.
   */
  backToList() {
    void this.router.navigate(['/broker']);
  }

  save() {
    this.saveRequest().subscribe({
      next: () => this.backToList(),
      // the form shows why: the failed request is reported to its jhi-alert-error
      error: () => undefined,
    });
  }

  /** Saves the Broker and, for a configuration file, the file too; the form has no unsaved changes once both are saved. */
  private saveRequest(): Observable<unknown> {
    const broker = this.broker;
    this.isSaving = true;
    const saved = (broker.id !== undefined ? this.brokerService.update(broker) : this.brokerService.create(broker)).pipe(
      tap(response => {
        // A new Broker has its id from here on, so saving again after its file was refused doesn't add a second Broker.
        broker.id = response.body?.id ?? broker.id;
      }),
    );
    const all: Observable<unknown> =
      broker.configurationType === 'file'
        ? saved.pipe(
            concatMap(() =>
              this.brokerService.setBrokerConfiguration(broker.id!, broker.type!, broker.configurationType!, this.brokerConfiguration),
            ),
          )
        : saved;
    return all.pipe(
      tap(() => this.editForm?.form.markAsPristine()),
      finalize(() => {
        this.isSaving = false;
        this.cdr.markForCheck();
      }),
    );
  }

  get hasUnsavedChanges(): boolean {
    return !!this.editForm?.dirty;
  }

  /** A reload or a closed tab can't show the app's dialog, so the browser asks, as in the Flow and API editors. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      event.preventDefault();
    }
  }

  /** Leaving with unsaved changes, with Cancel too, asks first, as the Flow and API editors do. */
  async canDeactivate(): Promise<boolean> {
    if (!this.hasUnsavedChanges) {
      return true;
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'This Broker has changes that are not saved yet.', [
      { value: 'stay', label: 'Keep editing', style: 'secondary' },
      { value: 'leave', label: 'Leave without saving', style: 'danger' },
      { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
    ]);
    if (choice === 'save') {
      return this.saveBeforeLeaving();
    }
    return choice === 'leave';
  }

  /** True once the Broker is saved; a Broker that can't be saved, such as one without a name, keeps the user here. */
  private saveBeforeLeaving(): Promise<boolean> {
    if (this.editForm?.invalid) {
      this.editForm.form.markAllAsTouched();
      return Promise.resolve(false);
    }
    return firstValueFrom(this.saveRequest()).then(
      () => true,
      () => false,
    );
  }

  onTypeChange(brokerType: string) {
    if (brokerType === 'activemq') {
      this.artemisConfiguration = this.brokerConfiguration;
      this.brokerConfiguration = this.activemqConfiguration;
    } else {
      this.activemqConfiguration = this.brokerConfiguration;
      this.brokerConfiguration = this.artemisConfiguration;
    }
  }

  setPopoverMessages() {
    this.namePopoverMessage = `Name of the broker.`;
    this.typePopoverMessage = `The ActiveMQ broker to use. Either ActiveMQ or Artemis. Artemis is default`;
    this.configurationTypePopoverMessage = `The type of configuration. Embedded starts a broker as localhost (for quick testing), File is default.`;
    this.brokerConfigurationPopoverMessage = `The broker file (activemq.xml for ActiveMQ and broker.xml for Artemis). When the configuration is empty than a default file is created. Check the ActiveMQ or Artemis documentation how to configure the brokers.`;
  }
}
