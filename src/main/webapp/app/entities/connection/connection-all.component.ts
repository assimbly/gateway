import { Location } from '@angular/common';
import { Component, OnInit, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { NgbDropdownModule, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { EventManager } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { SortState, sortParams } from 'app/shared/sort';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { EmptyState } from 'app/shared/empty-state';
import { EditorPath, EditorPathPart } from 'app/shared/editor';
import { OverviewMenu, SearchToolbar, overviewPart } from 'app/shared/filter';
import { DataTable, DataTableColumn, OverflowActionDirective, PrimaryActionDirective, RowActions, Truncate } from 'app/shared/table';

import { IConnection } from 'app/shared/model/connection.model';
import { ConnectionDeleteDialogComponent } from './connection-delete-dialog.component';
import { ConnectionService } from './connection.service';
import { AccountService } from 'app/core/auth/account.service';

/** The filter only searches the Connections that are loaded, so the list asks for all of them at once. */
const ALL_CONNECTIONS = 1000;

@Component({
  selector: 'jhi-connection-all',
  templateUrl: './connection-all.component.html',
  imports: [
    RouterModule,
    FontAwesomeModule,
    NgbDropdownModule,
    HasAnyAuthorityDirective,
    EmptyState,
    SearchToolbar,
    OverviewMenu,
    DataTable,
    RowActions,
    PrimaryActionDirective,
    OverflowActionDirective,
    Truncate,
    EditorPath,
  ],
})
export class ConnectionAllComponent implements OnInit, OnDestroy {
  protected connectionService = inject(ConnectionService);
  protected alertService = inject(AlertService);
  protected modalService = inject(NgbModal);
  protected eventManager = inject(EventManager);
  protected accountService = inject(AccountService);

  readonly connections = signal<IConnection[]>([]);
  readonly searchText = signal('');
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  readonly sortState = signal<SortState>({ predicate: 'name', order: 'asc' });
  /** How many Connections the Gateway has, to say so when there are more than the list shows. */
  readonly total = signal(0);
  private loadRequest = 0;
  private eventSubscriber!: Subscription;
  /** Up to the overview whose Menu opened the page, which the Menu passes in the navigation state; else Flows. */
  readonly path: EditorPathPart[] = [overviewPart(inject(Location).getState())];

  readonly columns: DataTableColumn[] = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'type', header: 'Type', sortable: true },
    { key: 'actions', header: 'Actions', align: 'end' },
  ];

  /** With no Connection at all, the list gives way to an explanation of Connections and how to add the first. */
  readonly showEmptyState = computed(() => !this.loading() && !this.loadFailed() && !this.connections().length);

  readonly filteredConnections = computed(() => {
    const query = this.searchText().toLocaleLowerCase();
    const connections = this.connections();
    if (!query) {
      return connections;
    }
    return connections.filter(
      item => (item.name ?? '').toLocaleLowerCase().includes(query) || (item.type ?? '').toLocaleLowerCase().includes(query),
    );
  });

  ngOnInit() {
    this.loadAll();
    this.eventSubscriber = this.eventManager.subscribe('connectionListModification', () => this.loadAll());
  }

  ngOnDestroy() {
    this.eventManager.destroy(this.eventSubscriber);
  }

  loadAll() {
    const requestId = ++this.loadRequest;
    this.loading.set(true);
    this.loadFailed.set(false);
    this.connectionService.query({ page: 0, size: ALL_CONNECTIONS, sort: this.sort() }).subscribe({
      next: (res: HttpResponse<IConnection[]>) => {
        if (requestId !== this.loadRequest) {
          return;
        }
        const body = res.body ?? [];
        this.connections.set(body);
        this.total.set(Number(res.headers.get('X-Total-Count')) || body.length);
        this.loading.set(false);
      },
      error: (res: HttpErrorResponse) => this.onError(res.message),
    });
  }

  delete(connection: IConnection): void {
    const modalRef = this.modalService.open(ConnectionDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
    // The dialog broadcasts connectionListModification once deleted, which reloads the list.
    modalRef.componentInstance.connection = connection;
  }

  /** Adding, editing and deleting a Connection is for admins only, as its edit pages are. */
  get isAdmin(): boolean {
    return this.accountService.hasAnyAuthority('ROLE_ADMIN');
  }

  sort(): string[] {
    return sortParams(this.sortState());
  }

  reset() {
    this.connections.set([]);
    this.loadAll();
  }

  onSortChange() {
    this.reset();
  }

  private onError(errorMessage: string) {
    this.loading.set(false);
    this.loadFailed.set(true);
    this.alertService.addAlert({ type: 'danger', message: errorMessage });
  }
}
