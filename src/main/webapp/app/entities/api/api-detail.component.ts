import { Location } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  HostListener,
  Injector,
  OnInit,
  ViewEncapsulation,
  afterEveryRender,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbDropdownModule, NgbModal, NgbTooltipModule } from '@ng-bootstrap/ng-bootstrap';
import { Observable, distinctUntilChanged, filter, finalize, firstValueFrom, forkJoin, map, of, switchMap, tap } from 'rxjs';

import { confirmChoice, confirmOnProduction } from 'app/entities/flow/editor/confirm-dialog.component';
import { flowParam, flowPath, flowPathReader, pathMenus } from 'app/entities/flow/flow-path';
import { FlowStatusView, failureOfError, flowFailureOf, flowStatusView } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { GatewayStageService } from 'app/entities/integration/gateway-stage.service';
import { EditorMode } from 'app/shared/editor';
import { SaveShortcutDirective } from 'app/shared/keyboard';
import { StatusControls } from 'app/shared/table';
import { ApiEditorHeaderComponent } from './api-editor-header.component';
import { IApi, IApiHandler, IApiOperation, basePathOf, handlerFlowQueryParams } from './api.model';
import { ApiService, errorMessage } from './api.service';
import { ApiStatus, apiStatus } from './api-status';
import { HandlerFlowState, HandlerFlowsService } from './handler-flows.service';
import { OperationPanelComponent } from './operation-panel.component';
import { OperationTryComponent } from './operation-try.component';
import { operationUrl } from './operation-url';
import { downloadText } from './download';

/** The tabs of Design. */
type DesignTab = 'operations' | 'settings';

/**
 * The API editor, with the look of the Flow editor: the API's name and Save on top, and a Design and a Test mode.
 * Design has the Operations, each edited beside the list, and the API's Settings; one Save saves the API and the
 * Operation being edited. Test calls an Operation in the Test panel, starts and stops the Handler Flows, which answer
 * the Operations.
 */
@Component({
  selector: 'jhi-api-detail',
  templateUrl: './api-detail.component.html',
  styleUrl: './api.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [
    ReactiveFormsModule,
    RouterModule,
    FontAwesomeModule,
    NgbDropdownModule,
    NgbTooltipModule,
    ApiEditorHeaderComponent,
    OperationPanelComponent,
    OperationTryComponent,
    SaveShortcutDirective,
    StatusControls,
  ],
})
export class ApiDetailComponent implements OnInit {
  private readonly apiService = inject(ApiService);
  private readonly handlerFlows = inject(HandlerFlowsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly modalService = inject(NgbModal);
  private readonly flowService = inject(FlowService);
  private readonly gatewayStage = inject(GatewayStageService);
  private readonly location = inject(Location);
  private readonly readPath = flowPathReader();
  private readonly menus = pathMenus();
  private readonly header = viewChild(ApiEditorHeaderComponent);
  private readonly panel = viewChild(OperationPanelComponent);
  private readonly layoutBody = viewChild<ElementRef<HTMLElement>>('layoutBody');
  /** The Flow the designer was opened from, such as a Handler Flow on the canvas; its path then leads back to it. */
  private fromFlow?: number;

  readonly api = signal<IApi | undefined>(undefined);
  /**
   * Integrations / <Integration>, with / <Flow> after it when the designer was opened from one. Read once per
   * Integration: the API is read again after every save.
   */
  readonly path = toSignal(
    toObservable(this.api).pipe(
      filter(api => api !== undefined),
      map(api => api.integrationId),
      distinctUntilChanged(),
      switchMap(integrationId => this.readPath(this.fromFlow, integrationId)),
      map(({ integration, flow }) => flowPath(integration, flow, this.menus)),
    ),
    { initialValue: [] },
  );
  readonly states = signal<Map<number, HandlerFlowState>>(new Map());
  readonly status = signal<ApiStatus | undefined>(undefined);
  /** The Operation beside the list; `new` while one is being added. */
  readonly selected = signal<IApiOperation | 'new' | undefined>(undefined);
  readonly message = signal<string | undefined>(undefined);
  readonly notice = signal<string | undefined>(undefined);
  /** The Handler Flows by Flow id, for the runtime path of each Operation. */
  readonly handlers = signal<Record<number, IApiHandler>>({});
  readonly listenerUrl = signal<string | undefined>(undefined);
  readonly saving = signal(false);
  /** Whether the user tried to save, after which a missing name is an error rather than a hint. */
  readonly submitted = signal(false);
  /** Design edits the API; Test calls its Operations. The mode is in the URL (view=test), so a reload keeps it. */
  readonly mode = signal<EditorMode>('design');
  readonly tab = signal<DesignTab>('operations');
  /**
   * The open Operation, as a tab of the Flow editor: beside the list of Operations, in its place at full width, or
   * hidden until an Operation is clicked.
   */
  readonly panelLayout = signal<'panel' | 'full' | 'closed'>('panel');
  /** Whether the open Operation's panel shows, full page or beside the list. */
  readonly panelShown = computed(() => !!this.selected() && this.panelLayout() !== 'closed');
  /** The Handler Flows that are being started or stopped, by Flow id. */
  readonly busy = signal<ReadonlySet<number>>(new Set());

  readonly tabs: readonly { id: DesignTab; label: string; icon: string }[] = [
    { id: 'operations', label: 'Operations', icon: 'list' },
    { id: 'settings', label: 'Settings', icon: 'cogs' },
  ];

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    basePath: new FormControl('/', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^\/[^{}]*$/)] }),
    versionLabel: new FormControl('', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    afterEveryRender(() => this.fitLayoutToWindow());
  }

  get isNew(): boolean {
    return !this.api()?.id;
  }

  /** The list and its panel reach down to the bottom of the window, as the Flow editor's canvas and its panel do. */
  @HostListener('window:resize')
  fitLayoutToWindow(): void {
    const body = this.layoutBody()?.nativeElement;
    if (!body?.offsetParent) {
      return;
    }
    const setHeight = (height: number): void => {
      const value = `${Math.max(Math.floor(height), LAYOUT_MIN_HEIGHT)}px`;
      if (body.style.height !== value) {
        body.style.height = value;
      }
    };
    const top = body.getBoundingClientRect().top + window.scrollY;
    setHeight(window.innerHeight - top);
    // The page's own padding below the list would still make the window scroll; take that off too.
    setHeight(window.innerHeight - top - (document.documentElement.scrollHeight - window.innerHeight));
  }

  ngOnInit(): void {
    this.fromFlow = flowParam(this.router.parseUrl(this.location.path()).queryParams);
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');
      if (id && id !== 'new') {
        const queryParams = this.router.parseUrl(this.location.path()).queryParams;
        if (queryParams['view'] === 'test') {
          this.mode.set('test');
        }
        // The Operation to open, such as the one whose Handler Flow the user comes back from.
        const operationId = Number(queryParams['operationId']);
        this.load(Number(id), true, Number.isInteger(operationId) ? operationId : undefined);
      } else {
        // The name typed when the API was added from the Add a Flow dialog, if any.
        const name = this.router.parseUrl(this.location.path()).queryParams['name'] ?? '';
        this.api.set({ name: '', basePath: '/', operations: [] });
        this.form.reset({ name, basePath: basePathOf(name), versionLabel: '1.0', description: '' });
        this.mode.set('design');
        // a new API starts with its name; the field is there once the API is rendered
        afterNextRender(() => this.header()?.focusName(), { injector: this.injector });
      }
    });
    // A new API's base path follows its name, as /greetings for Greetings, until the user types one.
    this.form.controls.name.valueChanges.subscribe(name => {
      if (this.isNew && this.form.controls.basePath.pristine) {
        this.form.controls.basePath.setValue(basePathOf(name));
      }
    });
  }

  load(id: number, keepSelection = true, openOperationId?: number): void {
    this.apiService.find(id).subscribe({
      next: api => {
        this.api.set(api);
        this.form.reset({
          name: api.name,
          basePath: api.basePath,
          versionLabel: api.versionLabel ?? '',
          description: api.description ?? '',
        });
        const selected = this.selected();
        if (openOperationId !== undefined) {
          this.selected.set(api.operations?.find(o => o.id === openOperationId));
        } else if (keepSelection && selected && selected !== 'new') {
          this.selected.set(api.operations?.find(o => o.id === selected.id));
        }
        this.selectFirst();
        this.refreshStates();
      },
      error: error => this.message.set(errorMessage(error)),
    });
  }

  refreshStates(): void {
    const api = this.api();
    if (!api?.id) {
      return;
    }
    this.handlerFlows.states(api).subscribe(states => {
      this.states.set(states);
      this.status.set(apiStatus([...states.values()]));
    });
    // The runtime path has the tenant's prefix, so it comes from the Gateway.
    forkJoin([this.apiService.handlers(), this.apiService.listenerUrl()]).subscribe({
      next: ([handlers, listener]) => {
        this.handlers.set(handlers);
        this.listenerUrl.set(listener);
      },
      error: () => undefined,
    });
  }

  /**
   * Save, beside the name or with Ctrl+S: the API's name and Settings when they changed, and the Operation being
   * edited. `then` goes on once everything is saved.
   */
  save(then?: () => void): void {
    if (this.saving()) {
      return;
    }
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      if (this.form.controls.basePath.invalid) {
        this.tab.set('settings');
      }
      return;
    }
    const isNew = this.isNew;
    const pathChanged = !isNew && this.api()!.basePath !== this.form.controls.basePath.value;
    this.message.set(undefined);
    this.notice.set(undefined);
    this.saveAll().subscribe({
      next: ([api, operation]) => {
        if (isNew) {
          // In place of /rest-apis/new, as the Flow editor does: Back leaves the editor instead of offering a second new API.
          // The path keeps the Flow it was opened from.
          this.router.navigate(['/rest-apis', api!.id], { replaceUrl: true, queryParams: { flow: this.fromFlow } });
          return;
        }
        if (pathChanged) {
          this.notice.set('Saved. Each Handler Flow serves its new path once it is restarted.');
        }
        if (operation) {
          // The saved Operation stays open beside the list, which is read again to show it.
          this.selected.set(operation);
          this.load(this.api()!.id!);
        }
        then?.();
      },
      error: error => this.message.set(errorMessage(error)),
    });
  }

  /** Saves the API's own fields and the Operation in the panel, whichever has changes; a new API only has its own. */
  private saveAll(): Observable<[IApi | undefined, IApiOperation | undefined]> {
    const panel = this.panel();
    const header = this.isNew || this.form.dirty ? this.saveHeaderRequest() : of(undefined);
    const operation = !this.isNew && panel?.hasUnsavedChanges() ? panel.saveRequest() : of(undefined);
    this.saving.set(true);
    return forkJoin([header, operation]).pipe(finalize(() => this.saving.set(false)));
  }

  /** Saves the name, base path, version and description; the form is pristine once they are saved. */
  private saveHeaderRequest(): Observable<IApi> {
    const current = this.api()!;
    const api: IApi = { ...current, ...this.form.getRawValue(), operations: undefined };
    return (current.id ? this.apiService.update(api) : this.apiService.create(api)).pipe(
      tap(saved => {
        this.form.markAsPristine();
        if (current.id) {
          this.api.set(saved);
        }
      }),
    );
  }

  /** Whether the API form or the Operation in the panel has changes that are not saved yet. */
  get hasUnsavedChanges(): boolean {
    return this.form.dirty || !!this.panel()?.hasUnsavedChanges();
  }

  /** A reload or a closed tab can't show the app's dialog, so the browser asks, as in the Flow editor. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      event.preventDefault();
    }
  }

  /** Leaving with unsaved changes asks first, as the Flow editor does. */
  async canDeactivate(): Promise<boolean> {
    if (!this.hasUnsavedChanges) {
      return true;
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'This API has changes that are not saved yet.', [
      { value: 'stay', label: 'Keep editing', style: 'secondary' },
      { value: 'leave', label: 'Leave without saving', style: 'danger' },
      { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
    ]);
    if (choice === 'save') {
      return this.saveBeforeLeaving();
    }
    return choice === 'leave';
  }

  /** Saves the API form and the Operation in the panel, whichever has changes; true once both are saved. */
  private saveBeforeLeaving(): Promise<boolean> {
    if (this.form.dirty && this.form.invalid) {
      this.form.markAllAsTouched();
      return Promise.resolve(false);
    }
    return firstValueFrom(this.saveAll()).then(
      () => true,
      error => {
        this.message.set(errorMessage(error));
        return false;
      },
    );
  }

  deleteApi(): void {
    const api = this.api()!;
    const count = api.operations?.length ?? 0;
    const message = `Delete API '${api.name}'? Its ${count} ${count === 1 ? 'Operation and its Handler Flow are' : 'Operations and their Handler Flows are'} deleted too. This cannot be undone.`;
    void confirmChoice(this.modalService, 'Delete API', message, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice !== 'delete') {
        return;
      }
      this.apiService.delete(api.id!).subscribe({
        next: () => {
          // a deleted API has nothing left to save
          this.form.markAsPristine();
          this.selected.set(undefined);
          this.router.navigate(['/rest-apis']);
        },
        error: error => this.message.set(errorMessage(error)),
      });
    });
  }

  exportApi(format: 'yaml' | 'json'): void {
    this.apiService.exportDocument(this.api()!.id!, format).subscribe({
      next: ({ text, fileName }) => downloadText(text, fileName, format === 'json' ? 'application/json' : 'application/yaml'),
      error: error => this.message.set(errorMessage(error)),
    });
  }

  /** Clicking an Operation opens it, in the panel again when it was hidden. */
  select(operation: IApiOperation): Promise<void> {
    return this.open(operation);
  }

  newOperation(): Promise<void> {
    return this.open('new');
  }

  /**
   * Opens an Operation, or a new one, beside the list. That would lose the unsaved changes of the one that is open, so
   * the user is asked first, as on leaving the API; Save opens the other Operation once the open one is saved.
   */
  private async open(operation: IApiOperation | 'new'): Promise<void> {
    const selected = this.selected();
    const same = operation === 'new' ? selected === 'new' : selected !== 'new' && selected?.id === operation.id;
    if (!same && this.panel()?.hasUnsavedChanges()) {
      const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'The open Operation has changes that are not saved yet.', [
        { value: 'stay', label: 'Keep editing', style: 'secondary' },
        { value: 'discard', label: 'Discard changes', style: 'danger' },
        { value: 'save', label: 'Save', style: 'primary', icon: 'save' },
      ]);
      if (choice === 'save') {
        this.save(() => this.show(operation));
        return;
      }
      if (choice !== 'discard') {
        return;
      }
    }
    this.show(operation);
  }

  private show(operation: IApiOperation | 'new'): void {
    this.selected.set(operation);
    this.showPanel();
  }

  /** A click on a tab shows a hidden panel again, as in the Flow editor. */
  showTab(tab: DesignTab): void {
    this.tab.set(tab);
    this.showPanel();
  }

  private showPanel(): void {
    if (this.panelLayout() === 'closed') {
      this.panelLayout.set('panel');
    }
  }

  /** Escape hides the panel, as its hide button does, unless a control in it used the key, such as an open dropdown. */
  onPanelEscape(event: Event): void {
    if (!event.defaultPrevented) {
      this.panelLayout.set('closed');
    }
  }

  /**
   * Switches the mode. Test calls the saved API, so switching to it saves first when needed; an API that isn't valid,
   * such as one without a name, stays in Design.
   */
  setMode(mode: EditorMode): void {
    if (mode === this.mode()) {
      return;
    }
    if (mode === 'test' && this.hasUnsavedChanges) {
      this.save(() => this.applyMode('test'));
      return;
    }
    this.applyMode(mode);
  }

  private applyMode(mode: EditorMode): void {
    this.mode.set(mode);
    // Both modes open with the Operation's panel, still enlarged when it was, as in the Flow editor.
    this.showPanel();
    this.selectFirst();
    const url = this.router.parseUrl(this.location.path());
    url.queryParams = { ...url.queryParams };
    if (mode === 'test') {
      url.queryParams['view'] = 'test';
    } else {
      delete url.queryParams['view'];
    }
    // Not through the router: the page is the same one, only shown differently.
    this.location.replaceState(this.router.serializeUrl(url));
  }

  /**
   * The panel always has an Operation, as the Flow editor's has a Step: the selected one, or else the first. Test has
   * no new Operation to try, so it also takes the first.
   */
  private selectFirst(): void {
    const selected = this.selected();
    if (!selected || (selected === 'new' && this.mode() === 'test')) {
      this.selected.set(this.api()?.operations?.[0]);
    }
  }

  /** What the status controls of an Operation's Handler Flow show, once its status is known. */
  viewOf(operation: IApiOperation): FlowStatusView | undefined {
    const state = this.stateOf(operation);
    return state && flowStatusView(state.status, state.draft);
  }

  isBusy(operation: IApiOperation): boolean {
    return !!operation.handlerFlowId && this.busy().has(operation.handlerFlowId);
  }

  startHandler(operation: IApiOperation): void {
    this.runHandler(operation, id => this.flowService.configureAndStart(id));
  }

  pauseHandler(operation: IApiOperation): void {
    this.runHandler(operation, id => this.flowService.pause(id));
  }

  resumeHandler(operation: IApiOperation): void {
    this.runHandler(operation, id => this.flowService.resume(id));
  }

  /** Stops the Handler Flow; on stage Production after the user confirms it, as in the Flow editor. */
  stopHandler(operation: IApiOperation): void {
    confirmOnProduction(this.modalService, this.gatewayStage.production(), 'stop', operation.handlerFlowName ?? '', () =>
      this.runHandler(operation, id => this.flowService.stop(id)),
    );
  }

  restartHandler(operation: IApiOperation): void {
    confirmOnProduction(this.modalService, this.gatewayStage.production(), 'restart', operation.handlerFlowName ?? '', () =>
      this.runHandler(operation, id => this.flowService.configureAndRestart(id)),
    );
  }

  /** Starts or stops an Operation's Handler Flow, then reads the statuses again; a start that failed says why. */
  private runHandler(operation: IApiOperation, action: (flowId: number) => Observable<HttpResponse<string>>): void {
    const flowId = operation.handlerFlowId;
    if (!flowId || this.busy().has(flowId)) {
      return;
    }
    const done = (failure: { summary: string } | null): void => {
      this.busy.update(busy => new Set([...busy].filter(id => id !== flowId)));
      this.message.set(failure ? `${operation.handlerFlowName}: ${failure.summary}` : undefined);
      this.refreshStates();
    };
    this.busy.update(busy => new Set([...busy, flowId]));
    action(flowId).subscribe({
      next: response => done(flowFailureOf(response.body)),
      error: error => done(failureOfError(error?.error)),
    });
  }

  isSelected(operation: IApiOperation): boolean {
    const selected = this.selected();
    return selected !== 'new' && selected?.id === operation.id;
  }

  stateOf(operation: IApiOperation): HandlerFlowState | undefined {
    return operation.handlerFlowId ? this.states().get(operation.handlerFlowId) : undefined;
  }

  stateLabel(state: HandlerFlowState | undefined): string {
    return state ? flowStatusView(state.status, state.draft).label : '…';
  }

  /** The full URL the Operation is served on, once known. */
  urlOf(operation: IApiOperation): string | undefined {
    const listener = this.listenerUrl();
    const handler = operation.handlerFlowId ? this.handlers()[operation.handlerFlowId] : undefined;
    return listener && handler ? operationUrl(listener, handler.runtimePath) : undefined;
  }

  handlerFlowQueryParams(operation: IApiOperation): Record<string, unknown> {
    return handlerFlowQueryParams(operation, this.api()?.id);
  }

  /** APIs → Send with this API, and the Operation that is open, filled in. */
  sendQueryParams(): Record<string, unknown> {
    const selected = this.selected();
    return { apiId: this.api()?.id, operationId: selected && selected !== 'new' ? selected.id : undefined };
  }

  /** A deleted Operation leaves the list, which is read again; the first Operation left opens in its place. */
  onOperationDeleted(): void {
    this.selected.set(undefined);
    this.load(this.api()!.id!, false);
  }

  methodClass(method: string): string {
    return `api-method api-method--${method.toLowerCase()}`;
  }
}

/** As low as the Flow editor's canvas gets, so a short window still shows a few Operations. */
const LAYOUT_MIN_HEIGHT = 400;
