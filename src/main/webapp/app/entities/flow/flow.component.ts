import { ChangeDetectorRef, Component, OnInit, OnDestroy, QueryList, ViewChildren, inject } from '@angular/core';
import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { EMPTY, Subscription, concatMap, filter, forkJoin, interval } from 'rxjs';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';

import { SortState } from 'app/shared/sort';

import { EventManager } from 'app/core/util/event-manager.service';
import { ParseLinks } from 'app/core/util/parse-links.service';
import { AlertService } from 'app/core/util/alert.service';

import { EditorType, IFlow } from 'app/shared/model/flow.model';
import { AccountService } from 'app/core/auth/account.service';

import { FlowService } from './flow.service';
import { IIntegration, GatewayType, EnvironmentType } from 'app/shared/model/integration.model';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { EmptyState } from 'app/shared/empty-state';
import { OverviewMenu, SearchToolbar } from 'app/shared/filter';
import { DataTable, DataTableColumn } from 'app/shared/table';
import { isPlainKey, isTypingTarget } from 'app/shared/keyboard';
import { FlowRowComponent } from './flow-row.component';
import { FlowRuntime } from './flow-status';
import { FlowSearchByNamePipe } from './flow.searchbyname.pipe';
import { FlowTypeChoicesComponent } from './flow-type-choices.component';
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';
import { NewFlowDialogComponent } from './new-flow-dialog.component';
import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';

/** Every Flow of a Gateway at once: the list filters and sorts in the page, so a Flow that isn't loaded can't be found. */
const ALL_FLOWS = 1000;
const POLL_INTERVAL = 10000;
const INTEGRATION_FILTER_KEY = 'flowIntegrationFilter';
/** The Editor types the `editor` query parameter can narrow the list to, with what the list then says it shows. */
const EDITOR_FILTERS: Partial<Record<EditorType, string>> = { script: 'Script Flows' };

const COLUMNS: DataTableColumn[] = [
  { key: 'name', header: 'Name', sortable: true },
  { key: 'type', header: 'Type', sortable: true },
  { key: 'status', header: 'Status', sortable: true },
  { key: 'completed', header: 'Completed', numeric: true, sortable: true },
  { key: 'failed', header: 'Failed', numeric: true, sortable: true },
  { key: 'stats', header: 'Stats' },
  { key: 'actions', header: 'Actions', align: 'end' },
];
const INTEGRATION_COLUMN: DataTableColumn = { key: 'integration', header: 'Integration', sortable: true };

const idOf = (value: string | null): number | undefined => (value ? Number(value) : undefined);

@Component({
  selector: 'jhi-flow',
  templateUrl: './flow.component.html',
  imports: [
    RouterModule,
    FontAwesomeModule,
    EmptyState,
    SearchToolbar,
    OverviewMenu,
    DataTable,
    FlowRowComponent,
    FlowTypeChoicesComponent,
  ],
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class FlowComponent implements OnInit, OnDestroy {
  protected flowService = inject(FlowService);
  protected alertService = inject(AlertService);
  protected eventManager = inject(EventManager);
  protected parseLinks = inject(ParseLinks);
  protected accountService = inject(AccountService);
  protected integrationService = inject(IntegrationService);
  protected changeDetector = inject(ChangeDetectorRef);
  protected modalService = inject(NgbModal);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  integrations: IIntegration[] = [];
  integration!: IIntegration;
  /** The Integrations sorted by name, for the Integration filter. */
  integrationOptions: IIntegration[] = [];
  /** The Integration names by Integration id, for the Integration column. */
  integrationNames: Record<number, string> = {};
  /** The Integration whose Flows the list shows; undefined shows the Flows of every Integration. */
  integrationFilter?: number;
  /** The Editor type whose Flows the list shows, from the `editor` query parameter; undefined shows every Flow. */
  editorFilter?: EditorType;
  readonly editorFilters = EDITOR_FILTERS;
  flows: IFlow[] = [];
  flow!: IFlow;
  currentAccount: any;
  links: any;
  page: any;
  sortState: SortState = { predicate: 'name', order: 'asc' };
  queryCount: any;
  totalItems = -1;
  finished = false;

  flowActions = ['start', 'stop', 'pause', 'restart', 'resume'];
  selectedAction!: string;
  test: any;
  searchText = '';
  flowsLoading = true;
  flowsLoadFailed = false;
  columns = COLUMNS;
  /** The Handler Flows by Flow id, to mark them with their API and Operation. */
  handlers: Record<number, IApiHandler> = {};
  /** The runtime state of the Flows by Flow id, as their rows report it. */
  runtimes: Record<number, FlowRuntime> = {};
  private readonly apiService = inject(ApiService);
  readonly tutorialPanel = inject(TutorialPanelState);
  private readonly searchPipe = new FlowSearchByNamePipe();
  private readonly eventSubscriptions = new Subscription();
  private readonly polls = new Subscription();

  @ViewChildren(FlowRowComponent) private flowRows!: QueryList<FlowRowComponent>;

  constructor() {
    this.flows = [];
    this.page = 0;
    this.links = {
      last: 0,
    };
  }

  loadFlows() {
    this.flowService
      .query({
        page: this.page,
        size: ALL_FLOWS,
        // The list sorts in the page; the backend can't sort on Status, Completed or Failed, which no Flow holds.
        sort: ['name,asc'],
      })
      .subscribe(
        (res: HttpResponse<IFlow[]>) => this.onSuccess(res.body!, res.headers),
        (res: HttpErrorResponse) => this.onError(res.message),
      );
  }

  // The Flows shown stay until the new list arrives, so the toolbar doesn't flicker away on a refresh.
  reset() {
    this.page = 0;
    this.flowsLoading = true;
    this.flowsLoadFailed = false;
    this.loadFlows();
  }

  ngOnInit() {
    // A link to the Flows of one Integration wins over the Integration chosen on an earlier visit, and is remembered in its place.
    const linked = this.route.snapshot.queryParamMap.get('integration');
    if (linked) {
      localStorage.setItem(INTEGRATION_FILTER_KEY, linked);
    }
    this.integrationFilter = idOf(localStorage.getItem(INTEGRATION_FILTER_KEY));
    // Unlike the Integration, the Editor type is not remembered: it holds while the link has it, and a link to the list
    // without it, such as Flows beside Scripts in the sidebar, shows every Flow again in the same page.
    this.eventSubscriptions.add(
      this.route.queryParamMap.subscribe(params => {
        const editor = params.get('editor') as EditorType | null;
        this.editorFilter = editor && Object.hasOwn(EDITOR_FILTERS, editor) ? editor : undefined;
        this.changeDetector.markForCheck();
      }),
    );
    this.getIntegrations();
    this.loadHandlers();
    this.accountService.identity().subscribe(account => {
      this.currentAccount = account;
    });
    this.finished = true;
    this.registerChangeInFlows();
    this.registerChangeCreatedIntegration();
    this.registerDeletedFlows();
    // Every row reads its Flow again, but not while the browser tab is hidden: nobody sees it, and each row is a request.
    this.polls.add(
      interval(POLL_INTERVAL)
        .pipe(filter(() => !document.hidden))
        .subscribe(() =>
          this.flowRows?.forEach(row => {
            row.pollMessages();
            row.pollAlerts();
            row.pollStatus();
          }),
        ),
    );
  }

  loadHandlers(): void {
    this.apiService.handlers().subscribe(handlers => (this.handlers = handlers));
  }

  ngAfterViewInit() {
    this.finished = true;
  }

  ngOnDestroy() {
    this.eventSubscriptions.unsubscribe();
    this.polls.unsubscribe();
  }

  getIntegrations(): void {
    forkJoin(this.flowService.getIntegrationName(), this.integrationService.query())
      .pipe(
        concatMap(([integrationName, integrations]) => {
          this.setIntegrations(integrations.body!);

          // Every Flow belongs to an Integration, so a Gateway without one gets one.
          if (!this.integrations.length) {
            this.integration = new Object();
            this.integration.name = integrationName.body!;
            this.integration.type = GatewayType.FULL;
            this.integration.environmentName = 'Dev1';
            this.integration.stage = EnvironmentType.DEVELOPMENT;
            this.integration.defaultFromComponentType = 'file';
            this.integration.defaultToComponentType = 'file';
            this.integration.defaultErrorComponentType = 'file';
            return this.integrationService.create(this.integration);
          }

          this.loadFlows();
          return EMPTY;
        }),
      )
      .subscribe(integration => {
        this.integration = integration.body!;
        this.setIntegrations([this.integration]);
        this.loadFlows();
      });
  }

  /** The Integration column and filter only show when there is more than one Integration to tell apart. */
  get showIntegrations(): boolean {
    return this.integrations.length > 1;
  }

  /** The name of the Flow's Integration for its row; undefined when the list has no Integration column. */
  integrationNameOf(flow: IFlow): string | undefined {
    return this.showIntegrations ? (this.integrationNames[flow.integrationId!] ?? '') : undefined;
  }

  onIntegrationFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.integrationFilter = idOf(value);
    localStorage.setItem(INTEGRATION_FILTER_KEY, value);
    // The user chose another Integration, so a reload must not go back to the one of the link.
    if (this.route.snapshot.queryParamMap.has('integration')) {
      this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { integration: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  private setIntegrations(integrations: IIntegration[]): void {
    this.integrations = integrations;
    this.integrationNames = Object.fromEntries(integrations.map(integration => [integration.id!, integration.name ?? '']));
    this.integrationOptions = [...integrations].sort((a, b) =>
      (a.name ?? '').toLocaleLowerCase().localeCompare((b.name ?? '').toLocaleLowerCase()),
    );
    this.columns = this.showIntegrations ? [COLUMNS[0], INTEGRATION_COLUMN, ...COLUMNS.slice(1)] : COLUMNS;
    // An Integration that was deleted since it was chosen shows every Flow again.
    if (!integrations.some(integration => integration.id === this.integrationFilter)) {
      this.integrationFilter = undefined;
    }
  }

  /** An empty Gateway shows how to create the first Flow instead of the list. */
  get showEmptyState(): boolean {
    return !this.flowsLoading && !this.flowsLoadFailed && !this.flows.length;
  }

  /** Filter, Add and Refresh only make sense once there is a Flow; a failed load keeps Refresh to try again. */
  get hasFlows(): boolean {
    return this.flows.length > 0 || this.flowsLoadFailed;
  }

  get filteredFlows(): IFlow[] {
    const integrationId = this.showIntegrations ? this.integrationFilter : undefined;
    return this.searchPipe
      .transform(
        this.flows ?? [],
        this.searchText,
        this.sortState.order === 'asc',
        this.sortState.predicate,
        this.runtimes,
        this.integrationNames,
      )
      .filter(flow => integrationId === undefined || flow.integrationId === integrationId)
      .filter(flow => this.editorFilter === undefined || flow.editorType === this.editorFilter);
  }

  /** With an Editor type in the link but no Flow of that type at all, the list says there is none yet, not that the filter misses. */
  get emptyMessage(): string {
    if (this.flowsLoadFailed) {
      return 'The Flows could not be loaded. Click Refresh to try again.';
    }
    if (this.editorFilter !== undefined && !this.flows.some(flow => flow.editorType === this.editorFilter)) {
      return `No ${EDITOR_FILTERS[this.editorFilter]} yet. Click Add to make one.`;
    }
    return 'No Flows match this filter.';
  }

  /** A row reports its Flow's state when it changes, so the list can be sorted on it. */
  onRuntimeChange(id: number, runtime: FlowRuntime): void {
    this.runtimes = { ...this.runtimes, [id]: runtime };
  }

  /** A Flow made here is a Standalone Flow, so New Flow takes no Integration, not even the one the list is filtered on. */
  openNewFlow(): void {
    this.modalService.open(NewFlowDialogComponent, { size: 'lg', ariaLabelledBy: 'new-flow-title' });
  }

  /** N adds a Flow, unless the key is typed into a field or a dialog is open. */
  onKeydown(event: KeyboardEvent): void {
    if ((isPlainKey(event, 'n') || isPlainKey(event, 'N')) && !isTypingTarget(event.target) && !this.modalService.hasOpenModals()) {
      event.preventDefault();
      this.openNewFlow();
    }
  }

  openImport(): void {
    this.modalService.open(ImportDialogComponent, { size: 'lg', ariaLabelledBy: 'import-flow-title' });
  }

  registerChangeInFlows() {
    this.eventSubscriptions.add(this.eventManager.subscribe('flowListModification', () => this.reset()));
  }

  registerChangeCreatedIntegration() {
    this.eventSubscriptions.add(
      this.eventManager.subscribe(['integrationCreated', 'integrationListModification'], () => this.getIntegrations()),
    );
  }

  registerDeletedFlows() {
    this.eventSubscriptions.add(
      this.eventManager.subscribe('flowDeleted', () => {
        this.loadFlows();
      }),
    );
  }

  trigerAction(selectedAction: string) {
    this.eventManager.broadcast({ name: 'trigerAction', content: selectedAction });
  }

  private onSuccess(data: IFlow[], headers: HttpHeaders) {
    this.links = this.parseLinks.parse(headers.get('link')!);
    this.flows = new Array<IFlow>();
    for (let i = 0; i < data.length; i++) {
      this.flows.push(data[i]);
    }
    this.totalItems = Number(headers.get('X-Total-Count'));
    this.flowsLoading = false;
    if (!this.flows.length) {
      // A first-time user on an empty Gateway gets the Tutorials to start with.
      this.tutorialPanel.showOnFirstVisit();
    }
    this.changeDetector.detectChanges();
  }

  protected onError(errorMessage: string) {
    this.flowsLoading = false;
    this.flowsLoadFailed = true;
    this.changeDetector.detectChanges();
    this.alertService.addAlert({
      type: 'danger',
      message: errorMessage,
    });
  }
}
