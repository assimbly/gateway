import { Location } from '@angular/common';
import { Component, OnInit, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterModule } from '@angular/router';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { NgbDropdownModule, NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { SortState, sortParams } from 'app/shared/sort';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import { EmptyState } from 'app/shared/empty-state';
import { EditorPath, EditorPathPart } from 'app/shared/editor';
import { OverviewMenu, SearchToolbar, overviewPart } from 'app/shared/filter';
import { DataTable, DataTableColumn, OverflowActionDirective, PrimaryActionDirective, RowActions, Truncate } from 'app/shared/table';

import { IEnvironmentVariables } from 'app/shared/model/environment-variables.model';
import { EnvironmentVariablesDeleteDialogComponent } from './environment-variables-delete-dialog.component';
import { AccountService } from 'app/core/auth/account.service';
import { variableRef } from 'app/shared/camel/variables';
import { EnvironmentVariablesService } from './environment-variables.service';
import { ALL_VARIABLES, VariableKeysService } from './variable-keys.service';

@Component({
  selector: 'jhi-environment-variables',
  templateUrl: './environment-variables.component.html',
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
export class EnvironmentVariablesComponent implements OnInit, OnDestroy {
  protected environmentVariablesService = inject(EnvironmentVariablesService);
  protected alertService = inject(AlertService);
  protected eventManager = inject(EventManager);
  protected modalService = inject(NgbModal);
  protected accountService = inject(AccountService);

  readonly environmentVariables = signal<IEnvironmentVariables[]>([]);
  currentAccount: any;
  eventSubscriber!: Subscription;
  readonly searchText = signal('');
  readonly loading = signal(true);
  readonly loadFailed = signal(false);

  readonly sortState = signal<SortState>({ predicate: 'key', order: 'asc' });
  /** How many Variables the Gateway has, to say so when there are more than the list shows. */
  readonly total = signal(0);
  private loadRequest = 0;
  readonly columns: DataTableColumn[] = [
    { key: 'key', header: 'Key', sortable: true },
    { key: 'value', header: 'Value', sortable: true },
    { key: 'reference', header: 'Use in a Flow as' },
    { key: 'actions', header: 'Actions', align: 'end' },
  ];

  private readonly variableKeys = inject(VariableKeysService);
  /** Up to the overview whose Menu opened the page, which the Menu passes in the navigation state; else Flows. */
  readonly path: EditorPathPart[] = [overviewPart(inject(Location).getState())];

  /** The key whose reference was just copied, to show that it was. */
  readonly copiedKey = signal<string | undefined>(undefined);

  /** How a Flow refers to the Variable. */
  reference(key: string | undefined): string {
    return variableRef(key ?? '');
  }

  copyReference(key: string | undefined): void {
    navigator.clipboard?.writeText(this.reference(key)).then(
      () => {
        this.copiedKey.set(key);
        setTimeout(() => {
          if (this.copiedKey() === key) {
            this.copiedKey.set(undefined);
          }
        }, 2000);
      },
      () => this.alertService.addAlert({ type: 'warning', message: `Couldn't copy. Select ${this.reference(key)} and copy it yourself.` }),
    );
  }

  loadAll() {
    const requestId = ++this.loadRequest;
    this.loading.set(true);
    this.loadFailed.set(false);
    // All at once: the filter searches the page, so a Variable that isn't loaded could never be found.
    this.environmentVariablesService
      .query({
        page: 0,
        size: ALL_VARIABLES,
        sort: this.sort(),
      })
      .subscribe(
        (res: HttpResponse<IEnvironmentVariables[]>) => {
          if (requestId !== this.loadRequest) {
            return;
          }
          const body = res.body || [];
          this.environmentVariables.set(body);
          this.total.set(Number(res.headers.get('X-Total-Count')) || body.length);
          this.loading.set(false);
        },
        (res: HttpErrorResponse) => this.onError(res.message),
      );
  }

  ngOnInit() {
    this.accountService.identity().subscribe(account => {
      this.currentAccount = account;
    });
    this.loadAll();
    this.registerChangeInEnvironmentVariables();
  }

  ngOnDestroy() {
    this.eventManager.destroy(this.eventSubscriber);
  }

  get isAdmin(): boolean {
    return this.accountService.hasAnyAuthority('ROLE_ADMIN');
  }

  /** With no Variable at all, the list gives way to an explanation of Variables and how to add the first. */
  readonly showEmptyState = computed(() => !this.loading() && !this.loadFailed() && !this.environmentVariables().length);

  readonly filteredVariables = computed(() => {
    const query = this.searchText().toLocaleLowerCase();
    let result = this.environmentVariables();
    if (query) {
      result = result.filter(
        item => (item.key ?? '').toLocaleLowerCase().includes(query) || (item.value ?? '').toLocaleLowerCase().includes(query),
      );
    }
    return result;
  });

  registerChangeInEnvironmentVariables() {
    this.eventSubscriber = this.eventManager.subscribe('environmentVariablesListModification', response => {
      this.loadAll();
      this.variableKeys.refresh();
    });
  }

  protected onError(errorMessage: string) {
    this.loading.set(false);
    this.loadFailed.set(true);
    this.alertService.addAlert({
      type: 'danger',
      message: errorMessage,
    });
  }

  delete(environmentVariables: IEnvironmentVariables): void {
    const modalRef = this.modalService.open(EnvironmentVariablesDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
    modalRef.componentInstance.environmentVariables = environmentVariables;
    modalRef.closed.subscribe(result => {
      if (result === 'deleted') {
        this.environmentVariables.update(variables => variables.filter(item => item.id !== environmentVariables.id));
        this.reset();
      }
    });
  }

  sort(): string[] {
    return sortParams(this.sortState(), 'key');
  }

  reset() {
    this.environmentVariables.set([]);
    this.loadAll();
  }

  onSortChange() {
    this.reset();
  }
}
