import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { InfiniteScrollModule } from 'ngx-infinite-scroll';
import { SortDirective, SortByDirective, SortState, sortParams } from 'app/shared/sort';

import { ConnectionDeleteDialogComponent } from './connection-delete-dialog.component';
import { IConnection, Connection } from 'app/shared/model/connection.model';
import { ConnectionService } from './connection.service';
import { Subscription } from 'rxjs';
import { AccountService } from 'app/core/auth/account.service';

@Component({
  selector: 'jhi-connection-all',
  templateUrl: './connection-all.component.html',
  imports: [RouterModule, FontAwesomeModule, InfiniteScrollModule, SortDirective, SortByDirective],
})
export class ConnectionAllComponent implements OnInit, OnDestroy {
  protected connectionService = inject(ConnectionService);
  protected alertService = inject(AlertService);
  protected modalService = inject(NgbModal);
  protected eventManager = inject(EventManager);
  protected accountService = inject(AccountService);

  public connections: Array<Connection> = [];
  public page: any;
  private currentAccount: any;
  private eventSubscriber!: Subscription;
  sortState: SortState = { predicate: 'name', order: 'asc' };

  constructor() {
    this.page = 0;
  }

  ngOnInit() {
    this.loadAll();
    this.registerChangeInServices();
  }

  get isAdmin(): boolean {
    return this.accountService.hasAnyAuthority('ROLE_ADMIN');
  }

  ngOnDestroy() {
    this.eventManager.destroy(this.eventSubscriber);
  }

  private registerChangeInServices() {
    this.eventSubscriber = this.eventManager.subscribe('connectionListModification', response => this.loadAll());
  }

  private loadAll() {
    this.accountService.identity().subscribe(account => {
      this.currentAccount = account;
    });
    this.connectionService
      .query({
        page: this.page,
        sort: this.sort(),
      })
      .subscribe(
        res => {
          this.connections = res.body!;
        },
        res => this.onError(res)
      );
  }

  delete(connection: IConnection): void {
		const modalRef = this.modalService.open(ConnectionDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
		modalRef.componentInstance.connection = connection;
		// unsubscribe not needed because closed completes on modal close
		modalRef.closed.subscribe(reason => {
		  if (reason === 'deleted') {
			this.loadAll();
		  }
		});
	}

  private onError(error: { message: string }) {
	this.alertService.addAlert({
	  type: 'danger',
	  message: error.message,
	});
  }

  sort(): string[] {
    return sortParams(this.sortState);
  }

  reset() {
    this.page = 0;
    this.connections = [];
    this.loadAll();
  }
}
