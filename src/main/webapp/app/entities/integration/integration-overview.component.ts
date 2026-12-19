import { NgTemplateOutlet } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbModal, NgbOffcanvas, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';
import { Observable, Subscription, finalize, of, switchMap, tap } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { EventManager } from 'app/core/util/event-manager.service';
import { AlertsFlow, FlowAlertsDrawerComponent } from 'app/entities/flow/flow-alerts-drawer.component';
import { flowEditorQuery } from 'app/entities/flow/flow-path';
import { FlowService } from 'app/entities/flow/flow.service';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { EmptyState } from 'app/shared/empty-state';
import { OverviewMenu, OverviewView, SearchToolbar, ViewToggle } from 'app/shared/filter';
import { isPlainKey, isTypingTarget } from 'app/shared/keyboard';
import { IIntegration } from 'app/shared/model/integration.model';
import { DataTable, DataTableColumn, OverflowActionDirective, PrimaryActionDirective, RowActions, StatusControls } from 'app/shared/table';
import { IntegrationService } from './integration.service';
import { IntegrationFlowState, IntegrationFlowsService } from './integration-flows.service';
import { integrationStatus, notConnectedTitle } from './integration-status';
import { IntegrationAction, MENU_ITEMS, mainAction, menuActions, outcomeMessage, progressLabel } from './integration-actions';
import { IntegrationDialogComponent } from './integration-dialog.component';
import { IntegrationDeleteDialogComponent } from './integration-delete-dialog.component';
import { IntegrationImportDialogComponent } from './integration-import-dialog.component';

/**
 * What a tile shows of its Integration's Flows: the Integration status, its actions, its Alerts, and why it is not one
 * whole.
 */
function tileOf(integration: IIntegration, flows: IntegrationFlowState[]) {
  const withAlerts = flows.filter(flow => flow.alerts > 0);
  return {
    status: integrationStatus(flows),
    main: mainAction(flows),
    menu: menuActions(flows),
    alerts: withAlerts.reduce((total, flow) => total + flow.alerts, 0),
    alertFlows: withAlerts.map(flow => ({ id: flow.id, name: flow.name, editorType: flow.design.editorType, alerts: flow.alerts })),
    notConnected: notConnectedTitle(integration, flows),
  };
}

/** Integrations → every Integration as a tile or a row, with its Integration status summarised from its Flows. */
@Component({
  selector: 'jhi-integration-overview',
  templateUrl: './integration-overview.component.html',
  styleUrl: './integration-overview.component.scss',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    FontAwesomeModule,
    NgbDropdownModule,
    NgbTooltip,
    HasAnyAuthorityDirective,
    EmptyState,
    SearchToolbar,
    OverviewMenu,
    ViewToggle,
    DataTable,
    RowActions,
    PrimaryActionDirective,
    OverflowActionDirective,
    StatusControls,
  ],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class IntegrationOverviewComponent implements OnInit, OnDestroy {
  private readonly integrationService = inject(IntegrationService);
  private readonly integrationFlows = inject(IntegrationFlowsService);
  private readonly flowService = inject(FlowService);
  private readonly modalService = inject(NgbModal);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly eventManager = inject(EventManager);
  private readonly accountService = inject(AccountService);
  private changes?: Subscription;

  /** A user without the Admin role may view and operate Integrations, but not add, edit, test or delete them. */
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));
  readonly integrations = signal<IIntegration[]>([]);
  /** The Flows of each Integration, by Integration id; null when they could not be read. */
  readonly flows = signal<Map<number, IntegrationFlowState[] | null>>(new Map());
  readonly tiles = computed(() => {
    const integrations = this.integrations();
    return new Map(
      [...this.flows()].map(([id, flows]) => [
        id,
        flows && tileOf(integrations.find(integration => integration.id === id) ?? { id }, flows),
      ]),
    );
  });
  /** The progress of the action that runs on an Integration, by Integration id. */
  readonly running = signal<Map<number, string>>(new Map());
  /** What the last action did, and each Flow it failed on with why, linked to its editor; it stays until it is closed. */
  readonly message = signal<
    { text: string; failed: boolean; flows: { id: number; name?: string; reason: string; query: Params }[] } | undefined
  >(undefined);
  readonly menuItems = MENU_ITEMS;
  readonly defaultDeleteBlocked = "The Default Integration holds the Standalone Flows, so it can't be deleted.";
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly view = signal<OverviewView>('tiles');
  /** No sort: the rows keep the order of the tiles, with the Default Integration first. */
  readonly columns: DataTableColumn[] = [
    { key: 'name', header: 'Name' },
    { key: 'description', header: 'Description' },
    { key: 'flows', header: 'Flows' },
    { key: 'systems', header: 'Systems' },
    { key: 'status', header: 'Status' },
    { key: 'actions', header: 'Actions', align: 'end' },
  ];
  searchText = '';

  /** With no Integration at all, the overview gives way to an explanation of Integrations. */
  get showEmptyState(): boolean {
    return !this.loading() && !this.loadFailed() && !this.integrations().length;
  }

  get filteredIntegrations(): IIntegration[] {
    const text = this.searchText.trim().toLowerCase();
    return (
      this.integrations()
        .filter(
          integration =>
            !text || (integration.name ?? '').toLowerCase().includes(text) || (integration.description ?? '').toLowerCase().includes(text),
        )
        // The Default Integration comes first, so the Standalone Flows are always found in the same place
        .sort((a, b) => Number(!!b.standalone) - Number(!!a.standalone))
    );
  }

  ngOnInit(): void {
    this.load();
    // New, Edit, Delete and Import all announce a change, wherever they were opened.
    this.changes = this.eventManager.subscribe('integrationListModification', () => this.load());
  }

  ngOnDestroy(): void {
    this.changes?.unsubscribe();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.integrationService
      .query()
      .pipe(
        switchMap(response => {
          const integrations = response.body ?? [];
          this.integrations.set(integrations);
          this.loading.set(false);
          return integrations.length ? this.integrationFlows.states(integrations.map(integration => integration.id!)) : of(new Map());
        }),
      )
      .subscribe({
        next: states => this.flows.set(states),
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  create(): void {
    this.modalService.open(IntegrationDialogComponent, { backdrop: 'static', ariaLabelledBy: 'integration-dialog-title' });
  }

  /**
   * N adds an Integration, as it adds a Flow on the Flows list, unless the key is typed into a field or a dialog is open,
   * or the user may not add one.
   */
  onKeydown(event: KeyboardEvent): void {
    if (
      this.isAdmin() &&
      (isPlainKey(event, 'n') || isPlainKey(event, 'N')) &&
      !isTypingTarget(event.target) &&
      !this.modalService.hasOpenModals()
    ) {
      event.preventDefault();
      this.create();
    }
  }

  edit(integration: IIntegration): void {
    const dialog = this.modalService.open(IntegrationDialogComponent, { backdrop: 'static', ariaLabelledBy: 'integration-dialog-title' });
    dialog.componentInstance.integration = integration;
  }

  exportIntegration(integration: IIntegration): void {
    this.flowService.exportIntegrationConfiguration(integration);
  }

  delete(integration: IIntegration): void {
    const dialog = this.modalService.open(IntegrationDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
    dialog.componentInstance.integration = integration;
    dialog.componentInstance.flows = this.flows().get(integration.id!) ?? undefined;
    dialog.componentInstance.only = this.integrations().length === 1;
  }

  /** Runs the action on the Integration's Flows, then reads them again and says what was done. */
  run(integration: IIntegration, action: IntegrationAction): void {
    const id = integration.id!;
    const flows = this.flows().get(id);
    if (!flows || this.running().has(id)) {
      return;
    }
    this.integrationFlows.run(action, flows).subscribe(progress => {
      if (!progress.outcome) {
        this.setRunning(id, progressLabel(action, progress.done, progress.total));
        return;
      }
      this.message.set({
        text: outcomeMessage(integration.name ?? '', action, progress.outcome),
        failed: !!progress.outcome.failed.length,
        flows: progress.outcome.failed.map(flow => ({
          id: flow.id,
          name: flow.name,
          reason: flow.reason,
          query: flowEditorQuery(flow.design),
        })),
      });
      this.readFlows(id)
        .pipe(finalize(() => this.setRunning(id, undefined)))
        .subscribe();
    });
  }

  /** Opens a Flow's Alerts; once they are cleared, the Integration's Flows are read again, so the tile counts them no more. */
  openAlerts(integration: IIntegration, flow: AlertsFlow): void {
    FlowAlertsDrawerComponent.open(this.offcanvas, flow, () => this.readFlows(integration.id!).subscribe());
  }

  private readFlows(id: number): Observable<unknown> {
    return this.integrationFlows.states([id]).pipe(tap(states => this.flows.update(all => new Map(all).set(id, states.get(id) ?? null))));
  }

  private setRunning(id: number, progress: string | undefined): void {
    this.running.update(all => {
      const next = new Map(all);
      if (progress) {
        next.set(id, progress);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  openImport(): void {
    this.modalService.open(IntegrationImportDialogComponent, { size: 'lg', backdrop: 'static', ariaLabelledBy: 'import-backup-title' });
  }
}
