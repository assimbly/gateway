import { Component, OnInit, OnDestroy, TemplateRef, ChangeDetectorRef, inject } from '@angular/core';
import { NgClass, NgStyle, KeyValuePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { AlertService } from 'app/core/util/alert.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgbModal, NgbNavChangeEvent, NgbNavModule, NgbModalRef, NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { InfiniteScrollModule } from 'ngx-infinite-scroll';
import { CodemirrorModule } from '@ctrl/ngx-codemirror';

import { SortDirective, SortByDirective, SortState } from 'app/shared/sort';

import { BrokerMessageBrowserRowComponent } from './broker-message-browser-row.component';
import { MessageSearchByMessageIdPipe } from '../message.searchbymessageid.pipe';
import { MessageSortByHeaderPipePipe } from '../message.sortbyheader.pipe';

import { IMessage } from 'app/shared/model/message.model';
import { AccountService } from 'app/core/auth/account.service';
import { ThemeService } from 'app/core/theme';
import { ITEMS_PER_PAGE } from 'app/config/pagination.constants';
import { BrokerService } from 'app/entities/broker/broker.service';
import { QueueClearDialogComponent } from 'app/entities/queue/queue-clear-dialog.component';
import { TopicClearDialogComponent } from 'app/entities/topic/topic-clear-dialog.component';

import { saveAs } from 'app/shared/util/save-as';
import { IBroker } from 'app/shared/model/broker.model';

import { IHeader } from 'app/shared/model/header.model';

import { ViewChild } from '@angular/core';
import { CodemirrorComponent } from '@ctrl/ngx-codemirror';

/** Whether the Broker answered that it has no such queue or topic, such as the queue of a Flow that never started. */
export function isMissingEndpoint(res: HttpErrorResponse): boolean {
  // The Broker sends the bare text, though it says JSON; an Accept of only JSON gets it wrapped
  const message = typeof res.error === 'string' ? res.error : `${res.error?.message ?? ''}`;
  return res.status === 400 && message.startsWith('Endpoint ') && message.endsWith(' not found');
}

@Component({
  selector: 'jhi-broker-message-browser',
  templateUrl: './broker-message-browser.component.html',
  imports: [
    FormsModule,
    FontAwesomeModule,
    RouterLink,
    NgbNavModule,
    NgbDropdownModule,
    InfiniteScrollModule,
    CodemirrorModule,
    SortDirective,
    SortByDirective,
    BrokerMessageBrowserRowComponent,
    MessageSearchByMessageIdPipe,
    MessageSortByHeaderPipePipe,
    KeyValuePipe,
    NgClass,
    NgStyle,
  ],
})
export class BrokerMessageBrowserComponent implements OnInit, OnDestroy {
  private brokerService = inject(BrokerService);
  protected alertService = inject(AlertService);
  protected eventManager = inject(EventManager);
  private modalService = inject(NgbModal);
  protected accountService = inject(AccountService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  readonly themeService = inject(ThemeService);

  @ViewChild('codeEditor') private codeEditor!: CodemirrorComponent;

  messages: IMessage[];
  message!: IMessage;
  selectedMessage: IMessage = {};
  selectedHighlight!: string;
  allMessages: any;
  headers: any;
  headerKeys!: IHeader[];

  brokers: IBroker[] = [];
  brokerType!: string;
  endpointName!: string;
  endpointType!: string;
  targetEndpointName!: string;
  /** The Broker has no queue or topic of this name yet; it makes one once a Flow listens on it or sends to it. */
  endpointMissing = false;

  currentAccount: any;
  eventSubscriber!: Subscription;
  itemsPerPage: number;
  links: any;

  sortState: SortState = { predicate: 'name', order: 'asc' };
  totalItems = -1;

  page: any;
  numberOfMessages = 100;
  messagesCount!: number;
  fileExtension!: string;
  isLoading = false;
  finished = false;
  searchText = '';
  active = '0';
  descending = false;
  subtitle!: string;

  editorMode: any = 'text';

  objectKeys = Object.keys;

  modalRef!: NgbModalRef | null;

  private readonly changeDetector = inject(ChangeDetectorRef);

  constructor() {
    this.messages = [];
    this.itemsPerPage = ITEMS_PER_PAGE + 5;
    this.page = 1;
    this.links = {
      last: 0,
    };
  }

  ngOnInit() {
    this.accountService.identity().subscribe(account => {
      this.currentAccount = account;
    });

    this.route.queryParams.subscribe(params => {
      this.endpointType = params['endpointType'];
      this.endpointName = params['endpointName'];
      this.brokerType = params['brokerType'];
    });

    this.loadMessages();
    this.finished = true;
    this.registerChangeInFlows();
  }

  ngAfterViewInit() {
    this.finished = true;
  }

  ngOnDestroy() {
    this.eventManager.destroy(this.eventSubscriber);
  }

  onNavChange(changeEvent: NgbNavChangeEvent) {
    //this.selectedMessage.body = 'blabla';
    //this.showMessage(this.message);
    //document.getElementById("codemirror").click();
    //this.subContent.nativeElement.click();
    this.codeEditor.codeMirror!.refresh();
  }

  loadMessages() {
    this.isLoading = true;
    if (this.brokerType) {
      this.getMessages();
    } else {
      this.brokerService.getBrokers().subscribe(data => {
        if (data) {
          for (let i = 0; i < data.body!.length; i++) {
            this.brokers.push(data.body![i]);
          }
          this.brokerType = this.brokers[0].type!;
          if (this.brokerType != null) {
            this.getMessages();
          } else {
            this.brokerType = 'artemis';
            this.getMessages();
          }
        }
      });
    }
  }

  getMessages() {
    this.endpointMissing = false;
    this.brokerService.countMessages(this.brokerType, this.endpointName).subscribe(
      (res: HttpResponse<string>) => this.onSuccessCount(res.body!, res.headers),
      (res: HttpErrorResponse) => this.onLoadError(res),
    );

    this.brokerService.browseMessages(this.brokerType, this.endpointName, this.page, this.numberOfMessages, true).subscribe(
      (res: HttpResponse<IMessage[]>) => this.onSuccess(res.body, res.headers),
      (res: HttpErrorResponse) => this.onLoadError(res),
    );
  }

  /** A queue or topic that isn't on the Broker yet is said on the page, not alerted as an error. */
  private onLoadError(res: HttpErrorResponse) {
    if (!isMissingEndpoint(res)) {
      this.onError(res.message);
      return;
    }
    this.isLoading = false;
    this.endpointMissing = true;
    this.changeDetector.detectChanges();
  }

  private onSuccess(data: any, headers: HttpHeaders) {
    this.isLoading = false;
    this.messages = new Array<IMessage>();
    this.allMessages = data;

    if (data.messages.message) {
      let itemNumber = 0;

      if (this.page > 1) {
        itemNumber = (this.page - 1) * this.numberOfMessages;
      }

      for (let i = data.messages.message.length - 1; i > -1; i--) {
        this.message = {};

        itemNumber = itemNumber + 1;
        this.message.number = itemNumber;
        this.message.messageid = data.messages.message[i].messageid;
        if (this.brokerType === 'artemis') {
          this.message.timestamp = this.timeConverter(data.messages.message[i].timestamp);
        } else {
          this.message.timestamp = data.messages.message[i].timestamp;
        }

        this.messages.push(this.message);

        if (i === data.messages.message.length - 1) {
          this.showMessage(this.message);
        }
      }

      this.totalItems = this.numberOfMessages;
    }
    this.changeDetector.detectChanges();
  }

  private onSuccessCount(data: string, headers: HttpHeaders) {
    this.messagesCount = parseInt(data);

    if (this.messagesCount === 0) {
      this.subtitle = '0 messages on ' + this.endpointType + ' ' + this.endpointName;
    } else if (this.messagesCount === 1) {
      this.subtitle = '1 message on ' + this.endpointType + ' ' + this.endpointName;
    } else {
      this.subtitle = this.messagesCount.toString() + ' messages on ' + this.endpointType + ' ' + this.endpointName;
    }
    this.changeDetector.detectChanges();
  }

  private onSuccessBrowse(data: any, headers: HttpHeaders) {
    if (data.messages.message) {
      for (let i = 0; i < data.messages.message.length; i++) {
        const message = data.messages.message[i];

        this.selectedMessage = {};
        this.selectedMessage.messageid = message.messageid;
        this.selectedMessage.timestamp = message.timestamp;
        this.selectedMessage.headers = this.getHeaders(message);
        this.selectedMessage.header = [];
        this.selectedMessage.jmsHeaders = this.getJMSHeaders(message);
        this.selectedMessage.body = this.getBody(message);
        this.selectedMessage.fileType = this.getFileType(this.selectedMessage.body);
      }
      this.changeDetector.detectChanges();
    }
  }

  getBody(message: any) {
    let body = '';

    if (message.body) {
      body = message.body;
    } else if (message.BodyPreview) {
      // Convert to byte array
      const data = new Uint8Array(message.BodyPreview);
      // Decode with TextDecoder
      body = new TextDecoder('shift-jis').decode(data.buffer);
    }

    this.setEditorMode(body);

    return body;
  }

  getHeaders(message: any) {
    if (Object.keys(message.headers).length === 0) {
      return { '': '' };
    } else {
      return message.headers;
    }
  }

  getJMSHeaders(message: any) {
    if (Object.keys(message.jmsHeaders).length === 0) {
      return { '': '' };
    } else {
      return message.jmsHeaders;
    }
  }

  private onError(errorMessage: string) {
    this.isLoading = false;
    this.changeDetector.detectChanges();
    this.alertService.addAlert({
      type: 'danger',
      message: errorMessage,
    });
  }

  reset() {
    this.page = 0;
    this.messages = [];
    this.loadMessages();
  }

  registerChangeInFlows() {
    this.eventSubscriber = this.eventManager.subscribe('messageListModification', response => this.reset());
  }

  sortByTimestamp() {
    if (this.descending) {
      this.messages.sort((a, b) => b.timestamp!.localeCompare(a.timestamp!));
      this.descending = false;
    } else {
      this.messages.sort((a, b) => a.timestamp!.localeCompare(b.timestamp!));
      this.descending = true;
    }

    this.messages = [...this.messages];
  }

  trigerAction(selectedAction: string) {
    this.eventManager.broadcast(new EventWithContent('trigerAction', selectedAction));
  }

  refreshMessages() {
    this.loadMessages();
  }

  clearMessage(message: IMessage) {
    this.brokerService.deleteMessage(this.brokerType, this.endpointName, message.messageid!).subscribe(
      (res: HttpResponse<any>) => {
        this.loadMessages();
      },
      (res: HttpErrorResponse) => this.onError(res.message),
    );
  }

  /** Asks to remove every message from the queue or topic, as its row on the broker page does, and shows what's left. */
  clearAllMessages() {
    const dialog = this.endpointType === 'topic' ? TopicClearDialogComponent : QueueClearDialogComponent;
    const modalRef = this.modalService.open(dialog);
    modalRef.componentInstance.address = { name: this.endpointName };
    modalRef.componentInstance.brokerType = this.brokerType;
    modalRef.result.then(
      () => {
        this.page = 1;
        this.loadMessages();
      },
      (): void => undefined,
    );
  }

  moveMessage(message: IMessage) {
    this.brokerService.moveMessage(this.brokerType, this.endpointName, this.targetEndpointName, message.messageid!).subscribe(
      (res: HttpResponse<any>) => {
        this.loadMessages();
        this.cancelModal();
      },
      (res: HttpErrorResponse) => this.onError(res.message),
    );
  }

  saveMessage(message: IMessage, bodyOnly: boolean) {
    if (message.fileType) {
      this.fileExtension = message.fileType;
    } else {
      this.fileExtension = 'txt';
    }

    const today = new Date().toISOString().slice(0, 10);

    if (bodyOnly) {
      const blob = new Blob([message.body!], { type: 'application/' + this.fileExtension });
      saveAs(blob, `${today}-${this.endpointName}-${message.messageid}.${this.fileExtension}`);
    } else {
      this.brokerService.browseMessage(this.brokerType, this.endpointName, message.messageid!).subscribe(
        (res: HttpResponse<any>) => {
          const exportMessage = JSON.stringify(res.body);
          const blob = new Blob([exportMessage], { type: 'application/json' });
          saveAs(blob, `${today}-${this.endpointName}-${message.messageid}.json`);
        },
        (res: HttpErrorResponse) => this.onError(res.message),
      );
    }
  }

  saveAllMessages() {
    this.brokerService.browseMessages(this.brokerType, this.endpointName, this.page, this.numberOfMessages, false).subscribe(
      (res: HttpResponse<IMessage[]>) => {
        this.allMessages = res.body;
        const exportMessage = JSON.stringify(this.allMessages);
        const blob = new Blob([exportMessage], { type: 'application/json' });
        const today = new Date().toISOString().slice(0, 10);
        saveAs(blob, `${today}-${this.endpointName}.json`);
      },
      (res: HttpErrorResponse) => this.onError(res.message),
    );
  }

  showMessage(message: IMessage) {
    this.selectedHighlight = message.messageid!;
    this.brokerService.browseMessage(this.brokerType, this.endpointName, message.messageid!).subscribe(
      (res: HttpResponse<IMessage[]>) => this.onSuccessBrowse(res.body, res.headers),
      (res: HttpErrorResponse) => this.onError(res.message),
    );
  }

  previousPage() {
    this.page = this.page - 1;
    this.messages = new Array<IMessage>();
    this.loadMessages();
  }

  nextPage() {
    this.page = this.page + 1;
    this.messages = new Array<IMessage>();
    this.loadMessages();
  }

  openModal(templateRef: TemplateRef<any>) {
    this.modalRef = this.modalService.open(templateRef);
  }

  cancelModal(): void {
    if (this.modalRef) {
      this.modalRef.dismiss();
      this.modalRef = null;
    }
  }

  getFileType(doc: unknown) {
    if (typeof doc !== 'string' || !doc.trim()) {
      return 'txt';
    }
    try {
      JSON.parse(doc);
      return 'json';
    } catch (e) {
      const trimmed = doc.trim();
      if (!trimmed.startsWith('<')) {
        return 'txt';
      }
      try {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(doc, 'application/xml');
        if (xmlDoc.getElementsByTagName('parsererror').length > 0) return 'txt';
        return 'xml';
      } catch (e) {
        return 'txt';
      }
    }
  }

  setEditorMode(str: any) {
    if (str.startsWith('{') || str.startsWith('[')) {
      this.editorMode = 'javascript';
    } else if (str.startsWith('<') && str.endsWith('>')) {
      this.editorMode = 'xml';
    } else {
      this.editorMode = 'text';
    }
  }

  timeConverter(UNIX_timestamp: number | string) {
    const a = new Date(UNIX_timestamp);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const year = a.getFullYear();
    const month = months[a.getMonth()];
    const date = a.getDate();
    const hour = ('0' + a.getHours()).slice(-2); // add "0" prefix and take last 2 digits
    const min = ('0' + a.getMinutes()).slice(-2); // add "0" prefix and take last 2 digits
    const sec = ('0' + a.getSeconds()).slice(-2); // add "0" prefix and take last 2 digits
    const time = date + ' ' + month + ' ' + year + ' ' + hour + ':' + min + ':' + sec;
    return time;
  }
}
