import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { RouterModule } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { InfiniteScrollModule } from 'ngx-infinite-scroll';
import { SortDirective, SortByDirective, SortState, sortParams } from 'app/shared/sort';

import { MessageDeleteDialogComponent } from './message-delete-dialog.component';
import { MessageService } from './message.service';
import { Subscription } from 'rxjs';
import { IMessage } from 'app/shared/model/message.model';
import { AccountService } from 'app/core/auth/account.service';

@Component({
  selector: 'jhi-message-all',
  templateUrl: './message-all.component.html',
  imports: [RouterModule, FontAwesomeModule, InfiniteScrollModule, SortDirective, SortByDirective],
})
export class MessageAllComponent implements OnInit, OnDestroy {
  protected messageService = inject(MessageService);
  protected alertService = inject(AlertService);
  protected modalService = inject(NgbModal);
  protected eventManager = inject(EventManager);
  protected accountService = inject(AccountService);

  public messages: IMessage[] = [];
  public page: any;
  private eventSubscriber!: Subscription;
  private currentAccount: any;
  sortState: SortState = { predicate: 'name', order: 'asc' };

  constructor() {
    this.page = 0;
  }

  ngOnInit() {
    this.loadAll();
    this.registerChangeInMessages();
  }

  sort(): string[] {
    return sortParams(this.sortState);
  }

  reset() {
    this.page = 0;
    this.messages = [];
    this.loadAll();
  }

  get isAdmin(): boolean {
    return this.accountService.hasAnyAuthority('ROLE_ADMIN');
  }

  ngOnDestroy() {
    this.eventManager.destroy(this.eventSubscriber);
  }

  private loadAll() {
    this.accountService.identity().subscribe(account => {
      this.currentAccount = account;
    });
    this.messageService
      .query({
        page: this.page,
        sort: this.sort(),
      })
      .subscribe(
        res => {
          this.messages = res.body!;
        },
        res => this.onError(res.body)
      );
  }

  	delete(message: IMessage): void {
		const modalRef = this.modalService.open(MessageDeleteDialogComponent, { size: 'lg', backdrop: 'static' });
		modalRef.componentInstance.message = message;
		// unsubscribe not needed because closed completes on modal close
		modalRef.closed.subscribe(reason => {
		  if (reason === 'deleted') {
			this.loadAll();
		  }
		});
	}

  private registerChangeInMessages() {
    this.eventSubscriber = this.eventManager.subscribe('messageListModification', () => this.loadAll());
  }

  private onError(error: { message: string }) {
            this.alertService.addAlert({
		  type: 'danger',
		  message: error.message,
		});
  }
}
