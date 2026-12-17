import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
  ViewEncapsulation,
  inject,
} from '@angular/core';
import { Location, NgClass, NgTemplateOutlet } from '@angular/common';
import { AbstractControl, FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { NgbModal, NgbModalRef, NgbModule, NgbOffcanvas } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { AlertService } from 'app/core/util/alert.service';
import { FlowEditorStepComponent, StepEditorRegistry } from './flow-editor-step.component';
import { AlertError } from 'app/shared/alert';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { MessageDialogComponent } from 'app/entities/message/message-dialog.component';
import { MessagePopupService } from 'app/entities/message/message-popup.service';
import { RouteDialogComponent } from 'app/entities/route/route-dialog.component';
import { RoutePopupService } from 'app/entities/route/route-popup.service';
import { ConnectionDialogComponent } from 'app/entities/connection/connection-dialog.component';
import { ConnectionPopupService } from 'app/entities/connection/connection-popup.service';
import { Components } from 'app/shared/camel/component-type';
import { Connections } from 'app/shared/camel/connections';
import { notAnInteger, splitHttpUrl } from 'app/shared/camel/endpoint';
import { Step, StepType, IStep } from 'app/shared/model/step.model';
import { FLOW_ROLES, Flow, FlowRole, IFlow, LogLevelType } from 'app/shared/model/flow.model';
import { IIntegration, Integration } from 'app/shared/model/integration.model';
import { IMessage } from 'app/shared/model/message.model';
import { IRoute, Route } from 'app/shared/model/route.model';
import { Connection } from 'app/shared/model/connection.model';
import dayjs from 'dayjs/esm';
import { firstValueFrom, from, forkJoin, Observable, of, Subject, Subscription } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LinkService } from '../../link/link.service';
import { StepService } from '../../step/step.service';
import { MessageService } from '../../message/message.service';
import { IntegrationService } from '../../integration/integration.service';
import { isRouteFlow } from '../../integration/integration-graph';
import { RouteService } from '../../route/route.service';
import { ConnectionService } from '../../connection/connection.service';
import { FlowService, IFlowCounts } from '../flow.service';
import { FieldTabDirective } from 'app/shared/form/field-tab.directive';
import { SaveShortcutDirective, isTypingTarget } from 'app/shared/keyboard';
import { CodemirrorModule } from '@ctrl/ngx-codemirror';
import { ThemeService } from 'app/core/theme';
import { FlowCanvasComponent, DesignerSelection } from '../designer/flow-canvas.component';
import { DraftProblem, EditorMode, FlowEditorHeaderComponent, returnPath } from './flow-editor-header.component';
import { FlowFailure, failureProblems, firstRouteStepOf, routeSourceOf, sourceStepOf } from '../flow-status';
import { FlowTestPanelComponent } from '../test/flow-test-panel.component';
import { FlowRunStatsComponent } from '../stats/flow-run-stats.component';
import { FlowLogDrawerComponent } from '../flow-log-drawer.component';
import { CamelRouteDrawerComponent } from '../camel-route-drawer.component';
import { FlowTestRun, StepRun, StepRunMark, graphShape, runResultsByStepKey, shortDuration, stepRunsById } from '../test/flow-test-run';
import { automaticErrorHandlerPath, defaultErrorHandlerStep, errorHandlerPath, errorHandlerPathOnSave } from './error-handler';
import { chainLinks } from './step-links';
import { Option, encodeOptionValue, newStepFor, optionForm, parseOptions, stepForm } from './step-form';
import { isRouteConfiguration, isRouteStep, missingRouteFields, nextRouteName, routeToSave } from './route-step';
import { CdkDrag, CdkDragPlaceholder, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import {
  DEFAULT_RESULT_LOG,
  DEFAULT_SCRIPT_LANGUAGE,
  SCRIPT_LANGUAGES,
  SCRIPT_STARTER_SOURCE,
  ScriptFlowSummary,
  defaultResultLogStep,
  nextSchedulerName,
  scriptEditorMode,
  scriptFlowSummary,
  scriptLanguageLabel,
  starterScript,
} from './script-flow';
import { ComponentSchemas } from '../component-schemas.service';
import { FlowTemplate, flowTemplate, templateFlow } from '../templates/flow-templates';
import { MAPPER_FLOW, SCRIPT_FLOW, STARTER_FLOW, STARTER_ROUTE } from '../templates/starter-flow';
import { VariableKeysService } from 'app/entities/environment-variables/variable-keys.service';
import { duplicateVariableKeys, flowVariablesFrom, variableWarnings } from 'app/shared/camel/variables';
import { LinkEditorComponent } from '../designer/link-editor.component';
import { ResponseEditorComponent } from './response-editor.component';
import { CallFlowEditorComponent, CallFlowStep, callFlowKind, callableFlows, transportOption } from './call-flow-editor.component';
import { MapperStepEditorComponent, MapperStepSelection } from './mapper-step-editor.component';
import { ScriptStepEditorComponent } from './script-step-editor.component';
import { ScriptStepSelection, codeStepComponent, codeStepLanguage, ownCodeLanguage } from './code-step';
import { confirmChoice } from './confirm-dialog.component';
import { ApiService } from 'app/entities/api/api.service';
import { operationUrl } from 'app/entities/api/operation-url';
import { IApiHandler } from 'app/entities/api/api.model';
import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { IScript } from 'app/entities/script/script.model';
import { EditorReferenceData, FlowEditorDataService, OpenedFlow } from './flow-editor-data.service';
import { FlowGraphHistory } from '../designer/flow-graph-history';
import {
  addBranch,
  appendStep,
  autoArrange,
  canDeleteStep,
  COMPONENTS_WITH_CONNECTION,
  conditionBranch,
  deleteBranch,
  deleteStep,
  deleteSteps,
  renameStep,
  shownName,
  DesignLink,
  DesignStep,
  EditResult,
  editorParam,
  FlowGraph,
  hasModes,
  insertStep,
  isDraft,
  isResponse,
  LinkSettings,
  linksToSave,
  loadFlowGraph,
  moveSteps,
  opensOnCanvas,
  Problem,
  problemPlace,
  problems,
  routerTitle,
  StepMove,
  stepsToSave,
  updateLink,
  warnings,
} from '../designer/flow-graph';

@Component({
  selector: 'jhi-flow-editor-esb',
  templateUrl: './flow-editor-esb.component.html',
  styleUrl: '../designer/flow-designer.scss',
  encapsulation: ViewEncapsulation.None,
  providers: [StepEditorRegistry],
  imports: [
    ReactiveFormsModule,
    RouterModule,
    NgbModule,
    FontAwesomeModule,
    AlertError,
    FlowEditorStepComponent,
    FieldTabDirective,
    SaveShortcutDirective,
    CodemirrorModule,
    FlowCanvasComponent,
    LinkEditorComponent,
    FlowEditorHeaderComponent,
    ResponseEditorComponent,
    CallFlowEditorComponent,
    MapperStepEditorComponent,
    ScriptStepEditorComponent,
    FlowTestPanelComponent,
    FlowRunStatsComponent,
    FlowLogDrawerComponent,
    CamelRouteDrawerComponent,
    CdkDropList,
    CdkDrag,
    CdkDragPlaceholder,
    NgClass,
    NgTemplateOutlet,
  ],
})
export class FlowEditorEsbComponent implements OnInit, OnDestroy {
  private eventManager = inject(EventManager);
  private integrationService = inject(IntegrationService);
  private flowService = inject(FlowService);
  private stepService = inject(StepService);
  private linkService = inject(LinkService);
  private messageService = inject(MessageService);
  private routeService = inject(RouteService);
  private connectionService = inject(ConnectionService);
  private alertService = inject(AlertService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  connectionsList = inject(Connections);
  components = inject(Components);
  private modalService = inject(NgbModal);
  private messagePopupService = inject(MessagePopupService);
  private routePopupService = inject(RoutePopupService);
  private connectionPopupService = inject(ConnectionPopupService);
  private cdr = inject(ChangeDetectorRef);
  private stepEditorRegistry = inject(StepEditorRegistry);

  private readonly themeService = inject(ThemeService);
  private notesOptionsTheme = '';
  private notesOptionsCache: Record<string, unknown> | null = null;
  flow!: IFlow;

  notesEditorOptions(): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    if (this.notesOptionsCache && this.notesOptionsTheme === theme) {
      return this.notesOptionsCache;
    }
    this.notesOptionsTheme = theme;
    this.notesOptionsCache = {
      lineNumbers: true,
      gutters: ['CodeMirror-linenumbers'],
      lineWrapping: true,
      mode: 'text',
      theme,
    };
    return this.notesOptionsCache;
  }

  refreshCodeMirror(editor: { codeMirror?: { refresh: () => void } }): void {
    const codeMirror = editor?.codeMirror;
    if (!codeMirror) {
      return;
    }
    const refresh = () => codeMirror.refresh();
    requestAnimationFrame(() => {
      refresh();
      setTimeout(refresh);
    });
  }
  @ViewChild(FlowEditorHeaderComponent) header?: FlowEditorHeaderComponent;
  /** Set by Save & start or Save & restart: start or restart the Flow once it is saved. */
  /** What happens once the Flow is saved: stay in the editor, start the Flow, or go back to Manage. */
  private afterSaveAction: AfterSave = 'stay';
  /** The Flow's name as it was last saved, which a default Error Handler path follows. */
  private savedFlowName?: string | null;
  private readonly location = inject(Location);
  private readonly schemas = inject(ComponentSchemas);
  private readonly variableKeys = inject(VariableKeysService);
  /** The keys of the Variables, to warn about Steps that refer to one that doesn't exist; null until loaded. */
  private knownVariables: string[] | null = null;
  /** The Flow's own Variables by key, as edited in Settings; the Step editors offer them before the global ones. */
  flowVariables: Record<string, string> = {};
  /** The Example Flow a new Flow starts from, from the `template` query parameter. */
  private template?: FlowTemplate;
  private readonly apiService = inject(ApiService);
  private readonly editorData = inject(FlowEditorDataService);
  private readonly offcanvas = inject(NgbOffcanvas);

  /** The API and Operation this Flow handles, when it is a Handler Flow: its Source is that Operation. */
  handler?: IApiHandler;
  /** The full URL a Handler Flow's Operation is served on; the Operation links to it. */
  operationUrl?: string;
  /** The Flows a Call Flow Step can call: those with a Call Flow Source. */
  callableFlows: IFlow[] = [];
  /** Saved Visual Data Mapper definitions that a Mapper Step can choose from. */
  availableMappings: IDataMapping[] = [];
  /** The Scripts a code Step can choose from. */
  availableScripts: IScript[] = [];
  /** False when the Scripts could not be read: a code Step's Script then can't be called gone. */
  scriptsLoaded = true;
  routes!: Route[];
  messages!: IMessage[];
  connections!: Connection[];

  URIList: Array<Array<Step>> = [[]];
  allsteps: IStep[] = new Array<Step>();
  stepsOptions: Array<Array<Option>> = [[]];
  steps: IStep[] = new Array<Step>();
  stepsToDelete: IStep[] = new Array<Step>();
  step!: IStep;

  public stepTypes = ['SOURCE', 'ACTION', 'SINK', 'ROUTE', 'SCRIPT', 'CONNECTION', 'ERROR'];
  public languageComponentsNames = SCRIPT_LANGUAGES;
  public componentsWithConnection: readonly string[] = COMPONENTS_WITH_CONNECTION;

  panelCollapsed: any = 'uno';
  public isCollapsed = true;
  active!: string;
  disabled = true;
  activeStep: any;
  activeEditor!: string;

  private saving = false;
  /** Tells, when a save is over, whether it saved the Flow. */
  private readonly saveFinished = new Subject<boolean>();

  get isSaving(): boolean {
    return this.saving;
  }

  // Every save ends here, whichever way it went; a save that worked has set savingFlowSuccess by then.
  set isSaving(saving: boolean) {
    const finished = this.saving && !saving;
    this.saving = saving;
    if (finished) {
      this.saveFinished.next(this.savingFlowSuccess);
    }
  }

  savingFlowFailed = false;
  savingFlowFailedMessage = SAVING_FAILED;
  savingFlowSuccess = false;
  savingFlowSuccessMessage = 'Flow successfully saved';
  savingCheckSteps = true;

  finished = false;
  nameFieldReady = false;
  formSubmitted = false;

  integrations!: Integration[];
  integrationName!: string;
  singleIntegration = false;
  indexIntegration!: number;
  /** The `integration` query parameter: the Integration a new Flow goes to. */
  private newFlowIntegrationId?: number;
  /** The name typed when the new Flow was added, if any; it goes before an Example Flow's title. */
  private newFlowName?: string;
  /** The `role` query parameter: the role chosen for the new Flow on an Integration's canvas, if any. */
  private newFlowRole?: FlowRole;

  createRoute!: number;
  predicate: any;
  reverse: any;

  connectionCreated!: boolean;
  messageCreated!: boolean;
  errorStep: boolean = true;

  namePopoverMessage!: string;
  logLevelPopoverMessage!: string;
  errorHandlerPopoverMessage!: string;
  notesPopoverMessage!: string;

  componentPopoverMessage!: string;
  optionsPopoverMessage!: string;
  messagePopoverMessage!: string;
  routePopoverMessage!: string;
  connectionPopoverMessage!: string;
  popoverMessage!: string;

  selectedComponentType!: string;
  selectedOptions: Array<Array<any>> = [[]];
  componentOptions: Array<any> = [];
  customOptions: Array<any> = [];

  componentTypeAssimblyLinks: Array<string> = new Array<string>();
  componentTypeCamelLinks: Array<string> = new Array<string>();
  uriPlaceholders: Array<string> = new Array<string>();
  uriPopoverMessages: Array<string> = new Array<string>();

  sourceComponentsNames: Array<any> = [];
  actionComponentsNames: Array<any> = [];
  sinkComponentsNames: Array<any> = [];

  editFlowForm!: FormGroup;
  invalidUriMessage!: string;
  notUniqueUriMessage!: string;

  filterConnection: Array<Array<Connection>> = [[]];
  connectionType: Array<string> = [];
  selectedConnection: Connection = new Connection();

  enableConnection: Array<boolean> = [];
  enableMessage: Array<boolean> = [];

  numberOfSteps = 0;

  modalRef!: NgbModalRef | null;
  modalRefPromise!: Promise<NgbModalRef> | null;

  testConnectionForm!: FormGroup;
  testConnectionMessage!: string;
  connectionHost: any;
  connectionPort: any;
  connectionTimeout: any;
  hostnamePopoverMessage!: string;
  portPopoverMessage!: string;
  timeoutPopoverMessage!: string;

  private subscription!: Subscription;
  private eventSubscriber!: Subscription;
  private wikiDocUrl!: string;
  private camelDocUrl!: string;

  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.variableKeys
      .keys()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(keys => {
        this.knownVariables = keys;
        this.checkCanvas();
      });

    this.isSaving = false;
    this.createRoute = 0;

    this.setPopoverMessages();

    this.setComponents();

    this.subscription = this.route.queryParams.subscribe(params => {
      // A Script Flow is designed on the canvas; links from before still open it, or a new one, with editor=script.
      const scriptLink = params['editor'] === 'script';
      const nextEditor = scriptLink ? 'flow' : params['editor'];
      const nextTemplate = params['id'] ? undefined : flowTemplate(scriptLink ? SCRIPT_FLOW.id : params['template']);
      const editorChanged =
        !params['id'] && !!this.activeEditor && (this.activeEditor !== nextEditor || this.template?.id !== nextTemplate?.id);

      this.activeStep = params['stepid'];
      this.activeEditor = nextEditor;
      // Every Flow the editor opens starts on its first tab, with its side panel open.
      this.tabLayout = 'panel';
      this.applyMode(params['id'] && hasModes(nextEditor) && params['view'] === 'test' ? 'test' : 'design');
      this.template = nextTemplate;
      this.newFlowName = params['id'] ? undefined : params['name'];
      this.newFlowRole = params['id'] ? undefined : FLOW_ROLES.find(role => role === params['role']);
      // Kept until the Integrations arrive; another Flow type or Example Flow for the new Flow keeps its Integration.
      if (params['integration'] || !editorChanged) {
        this.newFlowIntegrationId = params['integration'] ? Number(params['integration']) : undefined;
      }

      if (editorChanged) {
        this.resetNewFlowEditor();
      }

      if (params['mode'] === 'clone') {
        this.load(params['id'], true);
      } else {
        this.load(params['id'], false);
      }
    });

    this.registerChangeInFlows();
  }

  private resetNewFlowEditor(): void {
    this.finished = false;
    this.nameFieldReady = false;
    this.formSubmitted = false;
    this.resetSteps();
  }

  /**
   * Forgets the Steps and what is kept per Step, before they are (re)loaded into a new form: after a save the Flow is
   * loaded again, and Options left from before would no longer match the rows of the new form.
   */
  private resetSteps(): void {
    this.steps = [];
    this.stepsOptions = [[]];
    this.componentOptions = [];
    this.selectedOptions = [[]];
    this.numberOfSteps = 0;
    this.errorStep = true;
    this.componentTypeCamelLinks = [];
    this.componentTypeAssimblyLinks = [];
    this.uriPlaceholders = [];
    this.uriPopoverMessages = [];
    this.enableConnection = [];
    this.enableMessage = [];
    this.URIList = [[]];
    this.filterConnection = [[]];
  }

  load(id: number | string, isCloning?: boolean): void {
    this.editorData.load(id ? Number(id) : undefined).subscribe(({ reference, opened, flows }) => {
      this.applyReferenceData(reference);
      this.callableFlows = callableFlows(flows, opened?.flow.id);

      if (opened) {
        this.openFlow(opened, isCloning);
      } else {
        if (!this.finished) {
          this.startNewFlow();
        }
        this.active = '0';
      }
    });
  }

  private applyReferenceData(reference: EditorReferenceData): void {
    this.wikiDocUrl = reference.wikiDocUrl;
    this.camelDocUrl = reference.camelDocUrl;

    this.messages = reference.messages;
    this.messageCreated = this.messages.length > 0;

    this.routes = reference.routes;

    this.connections = reference.connections;
    this.connectionCreated = this.connections.length > 0;

    this.integrations = reference.integrations;
    this.singleIntegration = this.integrations.length === 1;
    this.integrationName = reference.integrationName;

    this.allsteps = reference.allsteps;
    this.availableMappings = reference.mappers;
    this.availableScripts = reference.scripts ?? [];
    this.scriptsLoaded = reference.scripts !== undefined;

    this.indexIntegration = this.singleIntegration
      ? 0
      : this.integrations.findIndex(integration => integration.name === this.integrationName);
  }

  private openFlow({ flow, handler }: OpenedFlow, isCloning?: boolean): void {
    this.flow = flow;
    // A clone is an ordinary Flow: its Source becomes a placeholder (see clone()).
    this.handler = isCloning ? undefined : handler;
    this.clonedHandler = isCloning ? handler : undefined;
    this.loadOperationUrl();
    if (this.singleIntegration) {
      this.flow.integrationId = this.integrations[this.indexIntegration].id;
    }
    // A Camel route Flow is a Standalone Flow (ADR 0007): its clone goes to the Default Integration, wherever the original is.
    if (isCloning && isRouteFlow(this.flow)) {
      this.flow.integrationId = this.defaultIntegration?.id;
    }

    this.initializeForm(this.flow);

    if (this.useCanvas) {
      this.loadDesigner(this.flow);
    } else {
      this.loadSteps();
    }

    if (this.activeStep) {
      const activeIndex = this.steps.findIndex(item => item.id!.toString() === this.activeStep);
      if (activeIndex === -1) {
        this.active = '0';
      } else {
        this.active = activeIndex.toString();
      }
    } else {
      this.active = '0';
    }

    if (isCloning) {
      this.clone();
    }

    this.finished = true;
    this.cdr.detectChanges();
    this.focusFlowNameIfEmpty();
  }

  /** The Integration of the Standalone Flows; the first, the oldest, from a backend that doesn't mark it. */
  private get defaultIntegration(): Integration {
    return this.integrations.find((integration: IIntegration) => integration.standalone) ?? this.integrations[0];
  }

  private startNewFlow(): void {
    // create new flow object
    this.flow = new Flow();
    // `type` is the Flow's role in an Integration: a new Flow has one only when it was added for one on the canvas.
    if (this.newFlowRole) {
      this.flow.type = this.newFlowRole;
    }
    const editor = editorParam(this.activeEditor);
    this.flow.editorType =
      editor !== 'flow' ? editor : this.template === MAPPER_FLOW ? 'mapper' : this.template === SCRIPT_FLOW ? 'script' : 'visual';
    this.flow.notes = '';
    this.flow.autoStart = false;
    this.flow.parallelProcessing = false;
    this.flow.maximumRedeliveries = 0;
    this.flow.redeliveryDelay = 3000;
    this.flow.logLevel = LogLevelType.OFF;
    // The Integration whose canvas the new Flow was added on, otherwise the Default Integration: it is a Standalone Flow.
    // A Camel route Flow always is one (ADR 0007), whatever Integration the link names.
    const named = isRouteFlow(this.flow) ? undefined : this.integrations.find(candidate => candidate.id === this.newFlowIntegrationId);
    const integration = named ?? this.defaultIntegration;
    this.indexIntegration = this.integrations.indexOf(integration);
    this.flow.integrationId = integration?.id;

    this.initializeForm(this.flow);
    if (this.newFlowName) {
      this.nameControl.setValue(this.newFlowName);
    }

    this.numberOfSteps = 1;

    // every new Flow starts from the starter Source, or from the Example Flow it was made from
    if (this.useCanvas) {
      this.loadDesigner(this.flow, this.template ?? STARTER_FLOW);
      if (this.template && !this.nameControl.value) {
        this.nameControl.setValue(this.template.title);
      }
    } else if (this.activeEditor === 'script') {
      this.createNewStep(StepType.SOURCE, SCRIPT_STARTER_SOURCE.componentType, 0);
      this.createNewStep(StepType.SCRIPT, DEFAULT_SCRIPT_LANGUAGE, 1);
      this.addStepForm(defaultResultLogStep());
      this.addStepForm(defaultErrorHandlerStep());
      this.applyScriptFlowDefaults();
    } else if (this.activeEditor === 'route') {
      this.createNewStep(StepType.ROUTE, '', 0);
      this.createNewStep(StepType.ERROR, '', 1);
      this.stepFormAt(0).patchValue({ routeName: nextRouteName([]), routeContent: STARTER_ROUTE });
    }

    this.finished = true;
    this.cdr.detectChanges();
    this.focusFlowNameIfEmpty();
  }

  loadSteps() {
    this.resetSteps();

    if (this.flow.steps!.length > 0) {
      let startStep = this.flow.steps!.find(step => step.stepType === 'SOURCE');

      if (!startStep) {
        startStep = this.flow.steps!.reduce((min, step) => (step.id! < min.id! ? step : min), this.flow.steps![0]);
      }

      this.loadStep(startStep, 0);
    }
  }

  loadStep(step: IStep, index: number) {
    this.numberOfSteps = this.numberOfSteps + 1;

    if (typeof this.stepsOptions[index] === 'undefined') {
      this.stepsOptions.push([]);
    }

    this.steps.push(step);

    const formgroup = stepForm(step, this.routeOf(step.routeId));

    (<FormArray>this.editFlowForm.controls.stepsData).insert(index, formgroup);

    this.setTypeLinks(step, index);

    this.getOptions(step, this.editFlowForm.controls.stepsData.get(index.toString()), this.stepsOptions[index], index);

    this.enableConnection[index] = this.showsConnection(step);

    if (step.messageId) {
      this.enableMessage[index] = true;
    } else {
      this.enableMessage[index] = false;
    }

    const nextStep = this.findNextStep(step);
    if (nextStep) {
      index = index + 1;
      //recursively call itself when nextStep is found
      this.loadStep(nextStep, index);
    }

    // Add error step as last step
    if (this.errorStep) {
      this.errorStep = false;
      const lastStep = this.flow.steps!.find(step => step.stepType === 'ERROR');
      this.loadStep(lastStep!, index + 1);
    }
  }

  findNextStep(current: IStep): IStep | undefined {
    const loadedIds = new Set((this.steps || []).map(s => s.id));
    const links = current?.links || [];
    const outLinkName = links.filter(l => l.bound === 'out').map(l => l.name);

    // Primary: follow SOURCE/ACTION out → next in
    let next = this.flow.steps!.find(
      s => !loadedIds.has(s.id) && s.stepType !== 'ERROR' && (s.links || []).some(l => l.bound === 'in' && outLinkName.includes(l.name)),
    );

    // Fallback: expected link name {flowId}-{currentId} on any link (legacy / partial link data)
    if (!next && current?.id != null && this.flow?.id != null) {
      const expectedName = this.flow.id + '-' + current.id;
      next = this.flow.steps!.find(
        s => !loadedIds.has(s.id) && s.stepType !== 'ERROR' && (s.links || []).some(l => l.name === expectedName),
      );
    }

    // Fallback: orphaned steps with missing links — continue by id among remaining non-ERROR
    if (!next) {
      const remaining = this.flow
        .steps!.filter(s => !loadedIds.has(s.id) && s.stepType !== 'ERROR')
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
      next = remaining[0];
    }

    return next;
  }

  createNewStep(stepType: StepType, defaultComponentType: string, index: number) {
    this.steps.splice(index, 0, new Step());
    this.stepsOptions.splice(index, 0, [new Option()]);
    this.componentOptions.splice(index, 0, []);

    this.numberOfSteps = this.numberOfSteps + 1;

    const newStep = this.steps.find((e, i) => i === index);

    newStep!.stepType = stepType;
    newStep!.componentType = defaultComponentType;

    (<FormArray>this.editFlowForm.controls.stepsData).insert(index, stepForm(newStep!, this.routeOf(newStep!.routeId)));

    // Pass component type as change event so options load for the default component
    this.setTypeLinks(newStep, index, defaultComponentType as any);

    const optionArray: Array<string> = [];
    optionArray.splice(0, 0, '');
    this.selectedOptions.splice(index, 0, optionArray);

    this.enableConnection[index] = false;
    this.enableMessage[index] = false;

    this.active = index.toString();
  }

  /**
   * A new Script Flow runs as created: its once Source sends the script a body when the Flow starts, and its Script
   * Step starts with an example. Runs after the Steps are created, as creating a Step clears these fields.
   */
  private applyScriptFlowDefaults(): void {
    const source = this.steps[0];
    source.uri = SCRIPT_STARTER_SOURCE.uri;
    this.stepFormAt(0).patchValue({ uri: source.uri });
    this.fillOptions(0, SCRIPT_STARTER_SOURCE.options);

    this.stepFormAt(1).patchValue({ uri: starterScript(DEFAULT_SCRIPT_LANGUAGE) });
  }

  /** Gives a new Step these options (`key=value&key=value`), in the Step, its form rows and the rows the Step editor shows. */
  private fillOptions(index: number, options: string): void {
    const pairs = options.split('&').map(pair => pair.split('='));
    const formOptions = <FormArray>this.stepFormAt(index).controls.options;
    while (formOptions.length < pairs.length) {
      formOptions.push(optionForm());
    }
    // The Step editor holds this array, so it is refilled rather than replaced.
    const stepOptions = this.stepsOptions[index];
    stepOptions.length = 0;
    pairs.forEach(([key, value], i) => {
      formOptions.at(i).patchValue({ key, value });
      stepOptions.push(new Option(key, value));
    });
    this.selectedOptions[index] = pairs.map(([key]) => key);
    this.steps[index].options = options;
  }

  setTypeLinks(step: any, stepFormIndex?: number, e?: Event): void {
    const stepForm = <FormGroup>(<FormArray>this.editFlowForm.controls.stepsData).controls[stepFormIndex!];

    if (typeof e !== 'undefined') {
      // set componenttype to selected component and clear other fields
      step.componentType = e;
      step.uri = null;
      step.messageId = '';
      step.routeId = '';
      step.connectionId = '';

      if (Object.keys(step.stepType).length === 0) {
        step.stepType = 'SOURCE';
      }

      let i;
      const numberOfOptions = this.stepsOptions[stepFormIndex!].length - 1;
      for (i = numberOfOptions; i > 0; i--) {
        this.stepsOptions[stepFormIndex!][i] = null!;
        this.removeOption(this.stepsOptions[stepFormIndex!], this.stepsOptions[stepFormIndex!][i], stepFormIndex!);
      }

      stepForm.controls.uri.patchValue(step.uri);
      stepForm.controls.message.patchValue(step.messageId);
      stepForm.controls.route.patchValue(step.routeId);
      stepForm.controls.connection.patchValue(step.connectionId);

      (<FormArray>stepForm.controls.options).controls[0].patchValue({
        key: null,
        value: null,
      });
    }

    this.selectedComponentType = step.componentType.toString();

    const componentType = step.componentType.toString().toLowerCase();
    const camelComponentType = this.components.getCamelComponentType(componentType);

    if (
      step.stepType === 'SOURCE' ||
      step.stepType === 'ACTION' ||
      step.stepType === 'SINK' ||
      step.stepType === 'ROUTER' ||
      step.stepType === 'ERROR'
    ) {
      const type = this.components.types.find(component => component.name === componentType);

      if (type) {
        this.componentTypeAssimblyLinks[stepFormIndex!] = this.wikiDocUrl + '/component-' + componentType;
        this.componentTypeCamelLinks[stepFormIndex!] = this.camelDocUrl + '/' + camelComponentType + '-component.html';

        this.uriPlaceholders[stepFormIndex!] = type.syntax;
        this.uriPopoverMessages[stepFormIndex!] = type.description;

        // set options keys
        if (typeof e !== 'undefined' && camelComponentType) {
          this.setComponentOptions(step, camelComponentType, stepFormIndex).subscribe(data => {
            // add custom options if available
            this.customOptions.forEach(customOption => {
              if (customOption.componentType === camelComponentType) {
                this.componentOptions[stepFormIndex!].push(customOption);
              }
            });
          });
        }

        if (componentType === 'setheaders' || componentType === 'setmessage') {
          this.enableMessage[stepFormIndex!] = true;
        } else {
          this.enableMessage[stepFormIndex!] = false;
        }

        if (this.componentsWithConnection.includes(componentType)) {
          this.enableConnection[stepFormIndex!] = true;
          this.filterConnections(componentType, stepFormIndex!);
          // a newly chosen Component takes the one Connection there is for it, such as the Gateway broker for JMS
          const [onlyConnection, ...others] = this.filterConnection[stepFormIndex!];
          if (typeof e !== 'undefined' && onlyConnection && others.length === 0) {
            step.connectionId = onlyConnection.id;
            stepForm?.controls.connection.patchValue(onlyConnection.id);
          }
        } else {
          this.enableConnection[stepFormIndex!] = false;
        }
      }
    }

    if (stepForm) {
      stepForm.patchValue({ string: componentType });
    }

    this.setURIlist(stepFormIndex!);
  }

  /** The user chose a Step's Component. A Call Flow Source gets the transport of its Channel kind: the runtime starts none without. */
  onComponentTypeChange(step: IStep, index: number, componentType: string): void {
    this.setTypeLinks(step, index, componentType as any);
    const kind = callFlowKind(componentType);
    if (kind && step.stepType === StepType.SOURCE) {
      this.fillOptions(index, transportOption(kind));
    } else if (kind) {
      // The Call Flow panel keeps the options a Step holds, so those of the Component it had must not stay.
      step.options = '';
    }
  }

  setComponents(): void {
    const sourceComponents = this.components.types.filter(function (component) {
      return component.producerOnly === false;
    });

    this.sourceComponentsNames = sourceComponents.map(component => component.name);
    this.sourceComponentsNames.sort();

    const sinkComponents = this.components.types.filter(function (component) {
      return component.consumerOnly === false;
    });

    this.sinkComponentsNames = sinkComponents.map(component => component.name);
    this.sinkComponentsNames.sort();

    const actionComponents = this.components.types.filter(function (component) {
      return component.kind === 'action';
    });

    this.actionComponentsNames = actionComponents.map(component => component.name);
    this.actionComponentsNames = [...this.actionComponentsNames, ...this.sinkComponentsNames];
    this.actionComponentsNames.sort();
  }

  clone(): void {
    // A clone of a Handler Flow doesn't claim its Operation: its Source is a placeholder, so the clone is a Draft, and a Visual Flow.
    if (this.clonedHandler) {
      const sourceIndex = this.steps.findIndex(step => step.stepType === StepType.SOURCE);
      if (sourceIndex >= 0) {
        const source = this.steps[sourceIndex];
        source.componentType = '';
        source.uri = '';
        source.options = '';
        this.stepFormAt(sourceIndex).patchValue({ componentType: '', uri: '' });
      }
      this.clonedHandler = undefined;
      this.flow.editorType = 'visual';
    }

    // The copy of a Script Flow gets its own scheduler.
    if (this.activeEditor === 'script') {
      const sourceIndex = this.steps.findIndex(step => step.stepType === StepType.SOURCE && step.componentType === 'scheduler');
      if (sourceIndex >= 0) {
        this.steps[sourceIndex].uri = nextSchedulerName(this.allsteps);
        this.stepFormAt(sourceIndex).patchValue({ uri: this.steps[sourceIndex].uri });
      }
    }

    // The copy logs to its own name and id once it is saved.
    this.steps
      .filter(step => this.followsFlowWhenLogging(step) && step.uri && step.uri === errorHandlerPath(this.flow.name, this.flow.id))
      .forEach(step => (step.uri = ''));

    // reset id and flow name to null
    this.flow.id = null!;
    this.flow.name = null!;
    this.flow.steps = null!;

    this.steps.forEach(step => {
      step.id = null!;
    });

    this.updateForm();

    const scrollToTop = window.setInterval(() => {
      const pos = window.pageYOffset;
      if (pos > 0) {
        window.scrollTo(0, pos - 20); // how far to scroll on each step
      } else {
        window.clearInterval(scrollToTop);
      }
    }, 16);
  }

  private focusFlowNameIfEmpty(): void {
    setTimeout(() => {
      if (!this.editFlowForm?.controls.name.value) {
        this.header?.focusName();
      }
      this.editFlowForm?.controls.name.markAsPristine();
      this.editFlowForm?.controls.name.markAsUntouched();
      this.nameFieldReady = true;
      this.cdr.detectChanges();
    });
  }

  private refreshStepEditors(): void {
    this.stepEditorRegistry.refresh();
  }

  setStepComponent(step: IStep, stepFormIndex: number, stepType: string): void {
    const stepForm = <FormGroup>(<FormArray>this.editFlowForm.controls.stepsData).controls[stepFormIndex];

    if (stepType === 'SCRIPT') {
      step.componentType = 'groovy';
      stepForm.controls.componentType.patchValue(step.componentType);
    } else if (stepType === 'ACTION') {
      step.componentType = 'log';
      stepForm.controls.componentType.patchValue(step.componentType);
    } else {
      // if(integration.get)
      step.componentType = 'file';
      stepForm.controls.componentType.patchValue(step.componentType);
    }
  }

  setPopoverMessages(): void {
    this.namePopoverMessage = `Name of the flow. Usually the name of the message type like <i>order</i>.<br/><br>Displayed on the <i>flows</i> page.`;
    this.errorHandlerPopoverMessage = `The Camel route that gets a message when a Step fails.`;
    this.logLevelPopoverMessage = `Logs messages for each step to the console/log file`;
    this.notesPopoverMessage = `Notes to document the flow.`;

    this.componentPopoverMessage = `The component to use (scheme). Click on the docs icon for online documentation.`;
    this.optionsPopoverMessage = `Extra settings for this Step. Add only the ones you need: the rest keep their default.`;
    this.messagePopoverMessage = `A group of key/value pairs to add to the message header.<br/><br/> Use the button on the right to create or edit a header.`;
    this.routePopoverMessage = `A Camel route defined in XML.<br/><br/>`;
    this.connectionPopoverMessage = `If available then a connection can be selected. For example a database connection that sets up a connection.<br/><br/>
                                     Use the button on the right to create or edit connections.`;
    this.popoverMessage = `Destination`;

    this.hostnamePopoverMessage = `URL, IP-address or DNS Name. For example camel.apache.org or 127.0.0.1`;
    this.portPopoverMessage = `Number of the port. Range between 1 and 65535.`;
    this.timeoutPopoverMessage = `Timeout in seconds to wait for connection.`;
  }

  setURIlist(index: number): void {
    this.URIList[index] = [];
    const updatedList: Step[] = [];

    const tStepsUnique = this.allsteps.filter((v, i, a) => a.findIndex(t => t.uri === v.uri) === i);

    tStepsUnique.forEach(step => {
      if (step.stepType === 'SOURCE' || step.stepType === 'ACTION' || step.stepType === 'ROUTER' || step.stepType === 'SINK') {
        if (step.componentType && this.selectedComponentType === step.componentType.toLowerCase()) {
          updatedList.push(step);
        }
      }
    });

    this.URIList[index].push(...updatedList);

    this.URIList[index].sort();
  }

  initializeForm(flow: Flow): void {
    this.editFlowForm = new FormGroup({
      id: new FormControl(flow.id),
      name: new FormControl(flow.name, Validators.required),
      notes: new FormControl(flow.notes),
      autoStart: new FormControl(flow.autoStart),
      parallelProcessing: new FormControl(flow.parallelProcessing),
      maximumRedeliveries: new FormControl(flow.maximumRedeliveries),
      redeliveryDelay: new FormControl(flow.redeliveryDelay),
      logLevel: new FormControl(flow.logLevel),
      integration: new FormControl(flow.integrationId),
      stepsData: new FormArray([]),
      variables: new FormArray(
        Object.entries(flow.variables ?? {})
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => this.flowVariableRow(key, value)),
      ),
    });
    this.flowVariables = flowVariablesFrom(this.flowVariableRows.value);
    this.flowVariableRows.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(rows => {
      this.flowVariables = flowVariablesFrom(rows);
      this.checkCanvas();
    });
  }

  get flowVariableRows(): FormArray<FormGroup> {
    return this.editFlowForm.get('variables') as FormArray<FormGroup>;
  }

  /** The keys more than one Flow variable has; only the last of each is kept. */
  get duplicateFlowVariableKeys(): string[] {
    return duplicateVariableKeys(this.flowVariableRows?.value ?? []);
  }

  private flowVariableRow(key = '', value = ''): FormGroup {
    return new FormGroup({ key: new FormControl(key), value: new FormControl(value) });
  }

  addFlowVariable(): void {
    this.flowVariableRows.push(this.flowVariableRow());
    this.flowVariableRows.markAsDirty();
    setTimeout(() => document.getElementById(`field_flowVariable_key_${this.flowVariableRows.length - 1}`)?.focus());
  }

  removeFlowVariable(index: number): void {
    this.flowVariableRows.removeAt(index);
    this.flowVariableRows.markAsDirty();
  }

  stepFormAt(index: number): FormGroup {
    return (this.editFlowForm.get('stepsData') as FormArray).at(index) as FormGroup;
  }

  initializeTestConnectionForm(): void {
    this.testConnectionForm = new FormGroup({
      connectionHost: new FormControl(null, Validators.required),
      connectionPort: new FormControl(80),
      connectionTimeout: new FormControl(10),
    });
  }

  updateForm(): void {
    this.updateFlowData(this.flow);

    const stepsData = this.editFlowForm.controls.stepsData as FormArray;

    this.steps.forEach((step, i) => {
      this.updateStepData(step, stepsData.controls[i] as FormControl);
    });
  }

  updateFlowData(flow: Flow): void {
    this.editFlowForm.patchValue({
      id: flow.id,
      name: flow.name,
      notes: flow.notes,
      autoStart: flow.autoStart,
      parallelProcessing: flow.parallelProcessing,
      maximumRedeliveries: flow.maximumRedeliveries,
      redeliveryDelay: flow.redeliveryDelay,
      logLevel: flow.logLevel,
      integration: flow.integrationId,
    });
  }

  updateStepData(step: IStep, stepData: FormControl): void {
    stepData.patchValue({
      id: step.id,
      componentType: step.componentType,
      stepType: step.stepType,
      uri: step.uri,
      message: step.messageId,
      route: step.routeId,
      routeName: this.routeOf(step.routeId)?.name ?? '',
      routeContent: this.routeOf(step.routeId)?.content ?? '',
      connection: step.connectionId,
      links: new FormControl(step.links),
    });
  }

  addStep(step: Step, index: number, stepType?: StepType): void {
    let newIndex = index + 1;

    //keep connections or message enabled if true
    for (let i = this.numberOfSteps - 1; i > index; i--) {
      let j = i + 1;

      if (this.enableConnection[i] === true) {
        this.enableConnection[j] = true;
      } else {
        this.enableConnection[j] = false;
      }

      if (this.enableMessage[i] === true) {
        this.enableMessage[j] = true;
      } else {
        this.enableMessage[j] = false;
      }
    }

    const newStep = newStepFor(this.activeEditor, stepType);
    this.steps.splice(newIndex, 0, newStep);
    this.stepsOptions.splice(newIndex, 0, [new Option()]);
    this.componentOptions.splice(newIndex, 0, []);

    this.numberOfSteps = this.numberOfSteps + 1;

    // Named before it joins the form, so it takes the first name the other Routes don't use.
    const routeName = newStep.stepType === StepType.ROUTE ? nextRouteName(this.typedRouteNames()) : '';

    (<FormArray>this.editFlowForm.controls.stepsData).insert(newIndex, stepForm(newStep, this.routeOf(newStep.routeId)));
    if (routeName) {
      this.stepFormAt(newIndex).patchValue({ routeName });
    }

    // Pass component type as change event so options load for the default component (e.g. log)
    this.setTypeLinks(newStep, newIndex, newStep.componentType as any);

    if (newStep.stepType === StepType.SCRIPT) {
      this.stepFormAt(newIndex).patchValue({ uri: starterScript(newStep.componentType) });
    }

    this.enableConnection[newIndex] = false;
    this.enableMessage[newIndex] = false;

    const optionArray: Array<string> = [];
    optionArray.splice(0, 0, '');
    this.selectedOptions.splice(newIndex, 0, optionArray);

    if (newStep.stepType === StepType.SINK && this.activeEditor === 'script') {
      newStep.uri = '';
      this.fillOptions(newIndex, DEFAULT_RESULT_LOG.options);
    }

    this.active = newIndex.toString();
  }

  // Script editor
  //
  // Code edits the Scripts, the Source and where the result goes, the Error handler and the Notes, each on a tab. Test
  // shows the Scripts read-only, each with what it made of the test message, beside the Test panel and the stats.

  scriptTab: ScriptTab = 'scripts';

  readonly scriptTabs = [
    { id: 'scripts', label: 'Scripts', icon: 'code' },
    { id: 'source', label: 'Source & result', icon: 'sign-in-alt' },
    { id: 'errorHandler', label: 'Error handler', icon: 'exclamation-triangle' },
    { id: 'notes', label: 'Notes', icon: 'file-alt' },
  ] as const;

  showScriptTab(tab: ScriptTab): void {
    this.scriptTab = tab;
    this.openTabLayout();
    this.scrollCodeToTop();
    this.cdr.markForCheck();
  }

  /** The indices of the Scripts of a Script Flow, in their order. */
  get scriptIndices(): number[] {
    return this.steps.flatMap((step, index) => (step.stepType === StepType.SCRIPT ? [index] : []));
  }

  get scriptCount(): number {
    return this.scriptIndices.length;
  }

  /** The Steps on the Source & result tab: the Source and, when the Flow has one, the Sink. */
  get scriptEndIndices(): number[] {
    return this.steps.flatMap((step, index) => (step.stepType === StepType.SOURCE || step.stepType === StepType.SINK ? [index] : []));
  }

  get hasResultStep(): boolean {
    return this.steps.some(step => step.stepType === StepType.SINK);
  }

  /** Where a new Script or the Log of the result goes after: the last Script, or the Source of a Flow without Scripts. */
  private get lastScriptIndex(): number {
    const last = this.steps.map(step => step.stepType).lastIndexOf(StepType.SCRIPT);
    return last >= 0 ? last : this.steps.findIndex(step => step.stepType === StepType.SOURCE);
  }

  /** The Steps the Scripts tab sums up, as the user has them in the form. */
  get scriptSummary(): ScriptFlowSummary {
    return scriptFlowSummary(
      this.steps.map((step, index) => {
        const form = this.stepFormAt(index)?.getRawValue();
        const options = ((form?.options ?? []) as { key?: string; value?: string }[])
          .filter(option => option.key && option.value)
          .map(option => `${option.key}=${option.value}`)
          .join('&');
        return { stepType: step.stepType, componentType: form?.componentType, uri: form?.uri, options };
      }),
    );
  }

  /** Whether a Step the Scripts tab sums up needs the user's attention after a save attempt. */
  summaryItemInvalid(index: number | undefined): boolean {
    return this.formSubmitted && index !== undefined && !!this.stepFormAt(index)?.invalid;
  }

  /** Shows the tab of a Step the Scripts tab sums up, with the Step in view. */
  showSummaryStep(index: number): void {
    this.showScriptTab(this.steps[index]?.stepType === StepType.ERROR ? 'errorHandler' : 'source');
    this.cdr.detectChanges();
    document.getElementById(`step-card-${index}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  /** Adds a Script after the last one, before the Sink, and puts its code in view. */
  addScript(): void {
    const last = this.lastScriptIndex;
    this.addStep(this.steps[last], last);
    this.cdr.detectChanges();
    const card = document.getElementById(`step-card-${last + 1}`);
    card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // The code editor of the new Script is made after the view is.
    setTimeout(() => card?.querySelector<HTMLElement & { CodeMirror?: { focus: () => void } }>('.CodeMirror')?.CodeMirror?.focus());
  }

  /** Adds a Log Step after the last Script for the result, from the Source & result tab. */
  addResultLog(): void {
    const index = this.lastScriptIndex;
    if (index >= 0) {
      this.addStep(this.steps[index], index, StepType.SINK);
      this.cdr.markForCheck();
    }
  }

  /** The saved id of the Step a test message goes into: the first Script, past the Source; or the Sink of a Flow without Scripts. */
  get scriptEntryStepId(): string | undefined {
    const entry = this.steps.find(step => step.stepType === StepType.SCRIPT) ?? this.steps.find(step => step.stepType === StepType.SINK);
    return entry?.id != null ? String(entry.id) : undefined;
  }

  /** What the Script at this index did with the last test message; undefined when it didn't run or there is no run. */
  scriptRun(index: number): StepRun | undefined {
    const id = this.steps[index]?.id;
    return id != null ? this.stepRuns?.get(String(id)) : undefined;
  }

  /** Whether the last test message never got to the Script at this index. */
  scriptUnreached(index: number): boolean {
    return !!this.stepRuns && !this.scriptRun(index);
  }

  /** The language the Script at this index is written in, by its name. */
  scriptLanguage(index: number): string {
    return scriptLanguageLabel(this.stepFormAt(index)?.value.componentType);
  }

  readonly duration = shortDuration;

  /** The read-only editor options of a Script in Test, in its language and the editor's theme. */
  readOnlyScriptOptions(language: string | null | undefined): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    const key = `${language}|${theme}`;
    let options = this.readOnlyScriptOptionsCache.get(key);
    if (!options) {
      options = {
        mode: scriptEditorMode(language),
        theme,
        lineNumbers: true,
        lineWrapping: true,
        readOnly: true,
        viewportMargin: Infinity,
      };
      this.readOnlyScriptOptionsCache.set(key, options);
    }
    return options;
  }

  private readonly readOnlyScriptOptionsCache = new Map<string, Record<string, unknown>>();

  removeStep(step: Step, index: number): void {
    // The first Step stays, except a Route while the Flow has other Routes.
    if (index === 0 && !(step.stepType === StepType.ROUTE && this.routeCount > 1)) {
      return;
    }

    this.stepsToDelete.push(step);

    this.numberOfSteps = this.numberOfSteps - 1;

    for (let i = index + 1; i <= this.numberOfSteps; i++) {
      let j = i - 1;

      if (this.enableConnection[i] === true) {
        this.enableConnection[j] = true;
      } else {
        this.enableConnection[j] = false;
      }

      if (this.enableMessage[i] === true) {
        this.enableMessage[j] = true;
      } else {
        this.enableMessage[j] = false;
      }
    }

    const i = this.steps.indexOf(step);
    this.steps.splice(i, 1);
    this.stepsOptions.splice(i, 1);
    this.componentOptions.splice(i, 1);
    this.selectedOptions.splice(i, 1);
    [
      this.uriPlaceholders,
      this.uriPopoverMessages,
      this.URIList,
      this.componentTypeCamelLinks,
      this.filterConnection,
      this.connectionType,
    ].forEach(perStep => perStep.splice(i, 1));
    this.editFlowForm.removeControl(String(index));
    (<FormArray>this.editFlowForm.controls.stepsData).removeAt(i);
    this.editFlowForm.markAsDirty();
  }

  /** The indices of the Routes of a Route Flow, in their order; the Error handler comes after them. */
  get routeIndices(): number[] {
    return this.steps.flatMap((step, index) => (step.stepType === StepType.ROUTE ? [index] : []));
  }

  get routeCount(): number {
    return this.routeIndices.length;
  }

  /** In the lists of the Route and Script editors, a Route or Script can be moved and removed while the Flow has another. */
  isMovableListStep(index: number): boolean {
    const stepType = this.steps[index]?.stepType;
    return (stepType === StepType.ROUTE && this.routeCount > 1) || (stepType === StepType.SCRIPT && this.scriptCount > 1);
  }

  /** The names typed in the Routes, read from the form, which also has a Route that is being added. */
  private typedRouteNames(): string[] {
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    return stepsData.controls.filter(form => form.value.stepType === StepType.ROUTE).map(form => form.value.routeName);
  }

  /** Adds a Route after the last one, before the Error handler, and puts its name in view. */
  addRoute(): void {
    const indices = this.routeIndices;
    const last = indices.length ? indices[indices.length - 1] : -1;
    this.addStep(this.steps[last], last);
    const added = last + 1;
    this.cdr.detectChanges();
    const name = document.getElementById(`field_routeName_${added}`) as HTMLInputElement | null;
    name?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    name?.focus({ preventScroll: true });
  }

  /** Moves the Route at one place in the list to another. */
  moveRoute(from: number, to: number): void {
    this.moveListedStep(this.routeIndices, from, to);
  }

  /** Moves the Script at one place in the list to another. */
  moveScript(from: number, to: number): void {
    this.moveListedStep(this.scriptIndices, from, to);
  }

  /**
   * Moves the Step at one place in a list of the Route or Script editor, which has the Steps at these indices, to
   * another. Each Step's per-index state moves along with it; the order is saved as the links between the Steps,
   * which follow `steps`.
   */
  private moveListedStep(indices: number[], from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= indices.length || to >= indices.length) {
      return;
    }
    const fromIndex = indices[from];
    const toIndex = indices[to];
    [
      this.steps,
      this.stepsOptions,
      this.componentOptions,
      this.selectedOptions,
      this.enableConnection,
      this.enableMessage,
      this.filterConnection,
      this.connectionType,
      this.uriPlaceholders,
      this.uriPopoverMessages,
      this.URIList,
      this.componentTypeCamelLinks,
    ].forEach(perStep => {
      // A sparse array is filled up first, so every Step keeps its own entry.
      while (perStep.length <= Math.max(fromIndex, toIndex)) {
        perStep.push(undefined);
      }
      moveItemInArray(perStep, fromIndex, toIndex);
    });
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    const form = stepsData.at(fromIndex);
    stepsData.removeAt(fromIndex, { emitEvent: false });
    stepsData.insert(toIndex, form);
    this.editFlowForm.markAsDirty();
    this.cdr.markForCheck();
    // The moved editors measured themselves in their old place.
    setTimeout(() =>
      document
        .querySelectorAll<HTMLElement & { CodeMirror?: { refresh: () => void } }>('.code-flow-list .CodeMirror')
        .forEach(el => el.CodeMirror?.refresh()),
    );
  }

  /** A Step shows its Connection when it has one, or when its Component needs one. */
  private showsConnection(step: IStep): boolean {
    return !!step.connectionId || this.componentsWithConnection.includes(step.componentType?.toLowerCase()!);
  }

  addConnection(step: Step, index: number): void {
    this.enableConnection[index] = true;
  }

  /** A Connection added to a Step is no longer needed: it is hidden again and the Step is saved without it. */
  removeConnection(step: Step, index: number): void {
    this.enableConnection[index] = false;
    step.connectionId = null!;
    const connection = this.stepFormAt(index).controls.connection;
    connection.setValue(null);
    connection.markAsDirty();
  }

  addMessage(step: Step, index: number): void {
    this.enableMessage[index] = true;
  }

  setComponentOptions(step: Step, componentType: string, stepFormIndex?: number): Observable<any> {
    return from(
      new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          this.getComponentOptions(componentType, step.stepType).subscribe((data: any) => {
            const componentOptions = data.properties;
            const stepIndex = typeof stepFormIndex === 'number' ? stepFormIndex : this.steps.indexOf(step);

            this.componentOptions[stepIndex] = Object.keys(componentOptions).map(key => ({
              ...componentOptions[key],
              ...{ name: key },
            }));
            this.componentOptions[stepIndex].sort(function (a: any, b: any) {
              return a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase());
            });

            this.cdr.detectChanges();
            this.refreshStepEditors();
            resolve();
          });
        }, 10);
      }),
    );
  }

  getComponentOptions(componentType: string, stepType?: string | StepType): any {
    const type = stepType != null ? stepType.toString().toLowerCase() : undefined;
    return this.flowService.getComponentOptions(componentType, type).pipe(map(options => options.body));
  }

  getOptions(step: Step, stepForm: any, stepOptions: Array<Option>, index: number): void {
    const optionArray: Array<string> = [];

    if (!step.options) {
      step.options = '';
    }

    const componentType = step.componentType!.toLowerCase();
    const camelComponentType = this.components.getCamelComponentType(componentType);

    // set options keys
    if (camelComponentType) {
      this.setComponentOptions(step, camelComponentType, index).subscribe(data => {
        parseOptions(step.options!).forEach((o, optionIndex) => {
          if (typeof stepForm.controls.options.controls[optionIndex] === 'undefined') {
            stepForm.controls.options.push(optionForm());
          }

          optionArray.splice(optionIndex, 0, o.key!);

          stepForm.controls.options.controls[optionIndex].patchValue({
            key: o.key,
            value: o.value,
          });

          if (this.componentOptions[index]) {
            const optionNameExist = this.componentOptions[index].some((el: any) => el.name === o.key);

            if (!optionNameExist && o.key) {
              this.componentOptions[index].push({
                name: o.key,
                displayName: o.key,
                description: 'Custom option',
                group: 'custom',
                type: 'string',
                componentType: camelComponentType,
              });
              this.customOptions.push({
                name: o.key,
                displayName: o.key,
                description: 'Custom option',
                group: 'custom',
                type: 'string',
                componentType: camelComponentType,
              });
            }
          }

          stepOptions.push(o);
        });

        this.cdr.detectChanges();
        this.refreshStepEditors();
      });
    }

    this.selectedOptions.splice(index, 0, optionArray);
  }

  setOptions(): void {
    this.steps.forEach((step, i) => {
      // The Operation (a Handler Flow's Source), Responses and Call Flows keep their options in the Step itself.
      if (this.editsOwnOptions(i)) {
        return;
      }
      step.options = '';
      this.setStepOptions(this.stepsOptions[i], step, this.selectOptions(i));
    });
  }

  setStepOptions(stepOptions: Array<Option>, step: Step, formOptions: FormArray): void {
    let index = 0;

    stepOptions.forEach((option, i) => {
      option.key = (<FormGroup>formOptions.controls[i]).controls.key.value;
      option.value = (<FormGroup>formOptions.controls[i]).controls.value.value;

      if (option.key && option.value) {
        // A switch or number row gives its value as a boolean or number
        const value = encodeOptionValue(String(option.value));
        step.options += index > 0 ? `&${option.key}=${value}` : `${option.key}=${value}`;
        index++;
      }
    });
  }

  removeOption(options: Array<Option>, option: Option, stepIndex: number): void {
    const optionIndex = options.indexOf(option);
    const formOptions: FormArray = this.selectOptions(stepIndex);

    // remove from form
    formOptions.removeAt(optionIndex);
    formOptions.updateValueAndValidity();

    // remove from arrays
    options.splice(optionIndex, 1);
    this.selectedOptions[stepIndex].splice(optionIndex, 1);
  }

  selectOptions(stepIndex: number): FormArray {
    const stepData = (<FormArray>this.editFlowForm.controls.stepsData).controls[stepIndex];
    return <FormArray>(<FormGroup>stepData).controls.options;
  }

  // this filters connections not of the correct type
  filterConnections(componentType: string, index: number): void {
    const mappedType = this.connectionsList.getConnectionType(componentType);

    const filteredConnections: Connection[] = this.connections.filter(
      connection => connection.type!.toLowerCase() === mappedType.toLowerCase(),
    );

    this.filterConnection[index] = filteredConnections;
  }

  createOrEditMessage(step: Step, formMessage: AbstractControl): void {
    step.messageId = formMessage.value;

    let modalRef;

    if (typeof step.messageId === 'undefined' || step.messageId === null || !step.messageId) {
      modalRef = this.messagePopupService.open(MessageDialogComponent as Component);
    } else {
      modalRef = this.messagePopupService.open(MessageDialogComponent as Component, step.messageId);
    }

    modalRef.then(res => {
      res.result.then(
        result => {
          this.setMessage(step, result.id, formMessage);
        },
        reason => {
          this.setMessage(step, reason.id, formMessage);
        },
      );
    });
  }

  setMessage(step: Step, id: number, formMessage: AbstractControl): void {
    this.messageService.getAllMessages().subscribe(
      res => {
        this.messages = res.body!;
        this.messageCreated = this.messages.length > 0;
        step.messageId = id;
        formMessage.patchValue(id);
        step = null!;
      },
      res => this.onError(res.body),
    );
  }

  /**
   * Opens the large Route editor with the Route as typed in the Step. A Route saved there is the Step's Route from
   * then on; closing it without saving keeps what the Step has.
   */
  createOrEditRoute(step: IStep, form: FormGroup): void {
    const typed: IRoute = {
      ...this.routeOf(form.value.route),
      name: form.value.routeName ?? '',
      content: form.value.routeContent ?? '',
    };
    const modalRef = this.routePopupService.routeModalRef(RouteDialogComponent, typed);
    modalRef.result.then(
      (route: IRoute) => this.setRoute(step, form, route),
      (route: IRoute | string) => this.setRoute(step, form, route),
    );
  }

  private setRoute(step: IStep, form: FormGroup, route: IRoute | string | undefined): void {
    if (typeof route !== 'object' || !route?.id) {
      return;
    }
    if (form.value.route !== route.id) {
      form.markAsDirty();
    }
    step.routeId = route.id;
    form.patchValue({ route: route.id, routeName: route.name, routeContent: route.content });
    this.routeService.getAllRoutes().subscribe({
      next: res => (this.routes = res.body!),
      error: res => this.onError(res.body),
    });
  }

  private routeOf(id: number | null | undefined): IRoute | undefined {
    return id ? this.routes?.find(route => route.id === id) : undefined;
  }

  /** Saves the Routes as typed in the Flow's Route Steps, and gives each Step the id of its Route. */
  private saveRoutes$(): Observable<unknown> {
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    const saves = this.steps.map((step, index) => {
      const form = stepsData.at(index) as FormGroup;
      if (!isRouteStep(step.stepType, this.activeEditor)) {
        return of(null);
      }
      const fields = { name: form.value.routeName, content: form.value.routeContent };
      if (!fields.name?.trim() && !fields.content?.trim()) {
        // An Error handler left empty has no Route.
        step.routeId = null!;
        form.patchValue({ route: null });
        return of(null);
      }
      const route = routeToSave(fields, this.routeOf(step.routeId));
      if (!route) {
        return of(null);
      }
      return (route.id ? this.routeService.update(route) : this.routeService.create(route)).pipe(
        map(saved => {
          step.routeId = saved.body!.id;
          form.patchValue({ route: saved.body!.id });
          return saved;
        }),
      );
    });
    return forkJoin(saves).pipe(
      switchMap(() => this.routeService.getAllRoutes()),
      map(res => (this.routes = res.body!)),
    );
  }

  createOrEditConnection(step: Step, connectionType: string, formConnection: AbstractControl): void {
    const previousConnectionId = formConnection.value;
    step.connectionId = previousConnectionId;

    // A Route Step has no Component, so the dialog lets the user pick the type
    connectionType = this.connectionsList.getConnectionType(step.componentType) || connectionType;

    const modalRef = this.connectionPopupService.open(ConnectionDialogComponent as Component, step.connectionId || null, connectionType);

    modalRef.then(res => {
      // Save hands back the Connection; Cancel or close keeps the one that was selected
      const done = (outcome: any) => this.setConnection(step, outcome?.id ?? previousConnectionId, formConnection);
      res.result.then(done, done);
    });
  }

  setConnection(step: Step, id: number, formConnection: AbstractControl): void {
    this.connectionService.getAllConnections().subscribe(
      res => {
        this.connections = res.body!;
        this.connectionCreated = this.connections.length > 0;
        step.connectionId = id;
        const addedConnectionType = step.componentType;
        this.steps.forEach((step, index) => {
          if (step.componentType === addedConnectionType) {
            this.filterConnections(addedConnectionType!, index);
          }
        });
        formConnection.patchValue(id);
        this.cdr.markForCheck();
      },
      res => this.onError(res.body),
    );
  }

  handleErrorWhileCreatingFlow(flowId?: number, stepId?: number): void {
    if (flowId !== null) {
      this.flowService.delete(flowId!);
    }
    if (stepId !== null) {
      this.stepService.delete(stepId!);
    }
    this.savingFlowFailed = true;
    this.isSaving = false;
  }

  private focusFirstInvalid(switchedTab = false): void {
    setTimeout(() => {
      const form = document.querySelector('form.form-fx-validate');
      if (!form) {
        return;
      }
      const invalid = Array.from(
        form.querySelectorAll<HTMLElement>(
          'input.ng-invalid, textarea.ng-invalid, select.ng-invalid, ng-select.ng-invalid, ngx-codemirror.ng-invalid',
        ),
      ).find(element => {
        let node: HTMLElement | null = element;
        while (node && node !== form) {
          if (node.hasAttribute('hidden')) {
            return false;
          }
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden') {
            return false;
          }
          node = node.parentElement;
        }
        return true;
      });
      if (!invalid) {
        if (!switchedTab && !this.useCanvas) {
          this.showInvalidCodeTab();
          this.focusFirstInvalid(true);
        }
        return;
      }
      const target =
        (invalid.matches('ng-select') ? invalid.querySelector('input') : null) ??
        (invalid.matches('ngx-codemirror') ? invalid.querySelector('textarea') : null) ??
        invalid;
      const rect = target.getBoundingClientRect();
      const inView = rect.top >= 0 && rect.bottom <= window.innerHeight && rect.height > 0;
      if (!inView) {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      target.focus();
    });
  }

  save(then: AfterSave = 'stay'): any {
    // A double click or a repeated Ctrl+S can come in before Save is drawn disabled; one save at a time.
    if (this.isSaving) {
      return;
    }

    // Save & close always ends where the editor was opened from: a Flow without unsaved changes has nothing to save first.
    if (then === 'return' && this.flow?.id && !this.hasUnsavedChanges) {
      this.router.navigateByUrl(this.returnPath);
      return;
    }

    this.afterSaveAction = then;
    this.savedFlowName = this.flow.name;
    this.formSubmitted = true;
    this.savingFlowFailed = false;
    // A check below may give its own reason; without one, a failed save shows the general message, not an earlier reason.
    this.savingFlowFailedMessage = SAVING_FAILED;
    this.savingFlowSuccess = false;

    this.setDataFromForm();
    this.setOptions();
    this.setVersion();
    this.checkForm();

    if (!this.editFlowForm.valid || this.savingFlowFailed) {
      this.editFlowForm.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }

    if (this.useCanvas) {
      this.saveDesigner();
      return;
    }

    // Disables Save and its shortcuts until the save is done, so a second click doesn't save the Flow twice.
    this.isSaving = true;
    if (this.steps.some(step => isRouteStep(step.stepType, this.activeEditor))) {
      this.saveRoutes$()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => (this.flow.id ? this.updateFlow() : this.createFlow()),
          error: () => {
            this.savingFlowFailedMessage = 'The Routes could not be saved. Give each Route a name no other Route has.';
            this.savingFlowFailed = true;
            this.isSaving = false;
          },
        });
    } else if (this.flow.id) {
      this.updateFlow();
    } else {
      this.createFlow();
    }
  }

  updateFlow() {
    this.steps.forEach(step => {
      step.flowId = this.flow.id;
    });

    const stepDeletes = this.stepsToDelete.filter(step => step.id != null).map(step => this.stepService.delete(step.id!));

    this.flowService
      .update(this.flow)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap(flow => {
          this.flow = flow.body!;
          this.fillLogPaths();
          return stepDeletes.length ? forkJoin(stepDeletes) : of([]);
        }),
        switchMap(() => this.stepService.updateMultiple(this.steps)),
        switchMap(results => {
          this.steps = results.body.concat();
          this.updateForm();
          return this.updateLinks$();
        }),
        switchMap(() => this.stepService.findByFlowId(this.flow.id!)),
      )
      .subscribe({
        next: () => this.afterSave(),
        error: () => {
          this.savingFlowFailed = true;
          this.isSaving = false;
        },
      });
  }

  createFlow() {
    // A new Flow and a clone come with their Integration; only a Flow without one goes to the Default Integration.
    this.flow.integrationId ??= this.defaultIntegration?.id;

    this.flowService
      .create(this.flow)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap(flowUpdated => {
          this.flow = flowUpdated.body!;
          this.fillLogPaths();
          this.steps.forEach(step => {
            step.flowId = this.flow.id;
          });
          return this.stepService.createMultiple(this.steps);
        }),
        switchMap(toRes => {
          this.steps = toRes.body;
          return this.createLinks$();
        }),
      )
      .subscribe({
        next: () => {
          this.updateForm();
          this.finished = true;
          this.afterSave();
        },
        error: () => {
          this.handleErrorWhileCreatingFlow(this.flow.id, this.step.id);
        },
      });
  }

  /** Saves the Links between the Steps, in the order the Steps run. */
  private createLinks$(): Observable<unknown> {
    const requests = chainLinks(this.flow.id, this.steps).map(link => this.linkService.create(link));
    return requests.length ? forkJoin(requests) : of(null);
  }

  private updateLinks$(): Observable<unknown> {
    return this.deleteLinks$().pipe(switchMap(() => this.createLinks$()));
  }

  private deleteLinks$(): Observable<unknown> {
    const requests = [
      ...this.stepsToDelete.filter(step => step.id != null).map(step => this.linkService.deleteByStepId(step.id!)),
      ...this.steps.filter(step => step.id != null).map(step => this.linkService.deleteByStepId(step.id!)),
    ];
    return requests.length ? forkJoin(requests) : of(null);
  }

  setDataFromForm(): void {
    const flowControls = this.editFlowForm.controls;

    flowControls.name.markAsTouched();
    flowControls.name.updateValueAndValidity();

    this.flow.id = flowControls.id.value;
    this.flow.name = flowControls.name.value;
    this.flow.logLevel = flowControls.logLevel.value;
    this.flow.notes = flowControls.notes.value;
    this.flow.autoStart = flowControls.autoStart.value;
    this.flow.integrationId = flowControls.integration.value;
    this.flow.variables = flowVariablesFrom(this.flowVariableRows.value);

    (<FormArray>flowControls.stepsData).controls.forEach((step, index) => {
      this.setDataFromFormOnStep(this.steps[index], (<FormGroup>step).controls, index);
    });
  }

  setDataFromFormOnStep(step: Step, formStepData: any, index: number) {
    const split = splitHttpUrl(formStepData.componentType.value, formStepData.uri.value);
    if (split) {
      formStepData.uri.setValue(split.uri);
      if (split.componentType !== formStepData.componentType.value) {
        formStepData.componentType.setValue(split.componentType);
        step.componentType = split.componentType;
        this.setTypeLinks(step, index);
      }
    }
    step.id = formStepData.id.value;
    step.componentType = formStepData.componentType.value;
    step.stepType = formStepData.stepType.value;
    step.uri = formStepData.uri.value;
    step.messageId = formStepData.message.value;
    step.routeId = formStepData.route.value;
    step.connectionId = formStepData.connection.value;
  }

  setVersion(): void {
    const now = dayjs();

    if (this.flow.id) {
      this.flow.version = this.flow.version! + 1;
      this.flow.lastModified = now;
    } else {
      this.flow.version = 1;
      this.flow.created = now;
      this.flow.lastModified = now;
    }
  }

  checkForm() {
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    this.steps.forEach((step: Step, index) => {
      if (!isRouteStep(step.stepType, this.activeEditor)) {
        return;
      }
      const form = stepsData.at(index).value;
      const missing = missingRouteFields(step.stepType, { name: form.routeName, content: form.routeContent });
      if (missing.name || missing.content) {
        this.savingFlowFailedMessage = missing.name ? 'Name each Route.' : 'Routes cannot be empty.';
        this.savingFlowFailed = true;
      }
    });
    this.checkIntegerOptions();
  }

  /** Marks each integer Option whose value isn't one, so the Flow isn't saved or started. Deleted canvas Steps are skipped. */
  private checkIntegerOptions(): void {
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    const onCanvas = this.useCanvas ? new Set([...(this.designer?.current.steps ?? []).map(s => s.key), ERROR_STEP_KEY]) : undefined;
    stepsData.controls.forEach((stepForm, index) => {
      if (onCanvas && !onCanvas.has(this.stepKeys[index])) {
        return;
      }
      ((stepForm.get('options') as FormArray)?.controls ?? []).forEach(row => {
        const schema = this.componentOptions[index]?.find((option: any) => option.name === row.get('key')?.value);
        const value = row.get('value')!;
        if (notAnInteger(schema, value.value)) {
          value.setErrors({ integer: true });
          value.markAsTouched();
          this.savingFlowFailedMessage = `${schema.displayName ?? schema.name} must be an integer.`;
          this.savingFlowFailed = true;
        }
      });
    });
  }

  private subscribeToSaveResponse(result: Observable<Flow>): void {
    result.subscribe(
      (res: Flow) => this.onSaveSuccess(res),
      (res: Response) => this.onSaveError(),
    );
  }

  private onSaveSuccess(result: Flow): void {
    this.eventManager.broadcast(new EventWithContent('flowListModification', 'OK'));
    this.isSaving = false;
  }

  private onSaveError(): void {
    this.isSaving = false;
  }

  private onError(error: { message: string }): void {
    this.alertService.addAlert({ type: 'danger', message: error.message });
  }

  openModal(templateRef: TemplateRef<any>): void {
    this.modalRef = this.modalService.open(templateRef);
  }

  cancelModal(): void {
    this.modalRef!.dismiss();
    this.modalRef = null;
  }

  openTestConnectionModal(templateRef: TemplateRef<any>) {
    this.initializeTestConnectionForm();
    this.testConnectionMessage = '';
    this.modalRef = this.modalService.open(templateRef);
  }

  testConnection(): void {
    this.testConnectionMessage = '<i class="fa fa-refresh fa-spin fa-fw"></i><span class="sr-only"></span>Testing...';
    this.connectionHost = <FormGroup>this.testConnectionForm.controls.connectionHost.value;
    this.connectionPort = <FormGroup>this.testConnectionForm.controls.connectionPort.value;
    this.connectionTimeout = <FormGroup>this.testConnectionForm.controls.connectionTimeout.value;

    this.flowService
      .testConnection(this.flow.integrationId!, this.connectionHost, this.connectionPort, this.connectionTimeout)
      .subscribe(result => {
        this.testConnectionMessage = result.body!;
      });
  }

  // Visual designer
  //
  // The Flow graph (in `designer`) holds the shape of the Flow: its Steps, Links, Branches and positions.
  // Each Step keeps its configuration in the Step forms; `stepKeys[i]` is the graph key of `steps[i]`.
  // Forms are never removed while editing, so undo can bring a deleted Step back with its settings;
  // only the Steps still in the graph are saved.

  designer?: FlowGraphHistory;
  canvasGraph?: FlowGraph;
  canvasProblems: Problem[] = [];
  selection: DesignerSelection = { type: 'flow' };
  stepKeys: string[] = [];
  designerNotice?: string;
  designerMessage?: string;

  canvasWarnings: Problem[] = [];
  draftProblems: DraftProblem[] = [];
  draftWarnings: DraftProblem[] = [];

  @ViewChild(FlowCanvasComponent) flowCanvas?: FlowCanvasComponent;

  /** Set while a Handler Flow is being cloned: the clone's Source becomes a placeholder. */
  private clonedHandler?: IApiHandler;

  /** The Operation's URL is the runtime's REST listener and the Operation's runtime path. */
  private loadOperationUrl(): void {
    const handler = this.handler;
    this.operationUrl = undefined;
    if (!handler) {
      return;
    }
    this.apiService.listenerUrl().subscribe({
      next: listener => {
        this.operationUrl = operationUrl(listener, handler.runtimePath);
        this.cdr.markForCheck();
      },
      error: () => undefined,
    });
  }

  /** What the side panel edits the Step at this index with. */
  panelFor(index: number): 'operation' | 'response' | 'callFlow' | 'mapper' | 'script' | 'step' {
    const step = this.steps[index];
    if (this.handler && step?.stepType === StepType.SOURCE) {
      return 'operation';
    }
    const design = this.canvasGraph?.steps.find(s => s.key === this.stepKeys[index]);
    if (design && this.canvasGraph && isResponse(this.canvasGraph, design)) {
      return 'response';
    }
    const componentType = this.scriptFieldsAt(index).componentType;
    if (componentType === 'mapper') {
      return 'mapper';
    }
    if (this.scriptLanguageAt(index)) {
      return 'script';
    }
    return callFlowKind(componentType) && (step?.stepType === StepType.ACTION || step?.stepType === StepType.SINK) ? 'callFlow' : 'step';
  }

  /** The language of the Script panel of the Step at this index: of the Script it uses, or of the code it still holds itself. */
  scriptLanguageAt(index: number): string | undefined {
    const kind = this.steps[index]?.stepType;
    const fields = this.scriptFieldsAt(index);
    return codeStepLanguage(kind, fields) ?? (this.holdsOwnCodeAt(index) ? ownCodeLanguage(kind, fields) : undefined);
  }

  /**
   * Whether the Step at this index still holds its code itself. Its saved path must hold code too: a location being
   * retyped is code for a moment, and keeps its Path field meanwhile.
   */
  holdsOwnCodeAt(index: number): boolean {
    const kind = this.steps[index]?.stepType;
    const fields = this.scriptFieldsAt(index);
    return !!ownCodeLanguage(kind, fields) && !!ownCodeLanguage(kind, { ...fields, uri: this.steps[index]?.uri });
  }

  private scriptFieldsAt(index: number): { componentType: string; uri?: string | null; options?: string | null } {
    const step = this.steps[index];
    const form = this.stepFormAt(index)?.value;
    return {
      componentType: (form?.componentType ?? step?.componentType ?? '').toLowerCase(),
      uri: form?.uri ?? step?.uri,
      options: step?.options,
    };
  }

  /** Whether a Step's options are edited by its own panel rather than by option rows. */
  private editsOwnOptions(index: number): boolean {
    return this.panelFor(index) !== 'step';
  }

  get selectedProblem(): string | undefined {
    const selection = this.selection;
    return selection.type === 'step' ? this.canvasProblems.find(p => p.stepKey === selection.key)?.message : undefined;
  }

  get selectedWarning(): string | undefined {
    const selection = this.selection;
    return selection.type === 'step' ? this.canvasWarnings.find(p => p.stepKey === selection.key)?.message : undefined;
  }

  /** A Response's settings changed in its panel: the body is the Step's uri, the rest its options. */
  onResponseChange(index: number, settings: { uri: string | undefined; options: string }): void {
    this.steps[index].options = settings.options;
    const uri = this.stepFormAt(index).controls.uri;
    uri.setValue(settings.uri ?? '');
    uri.markAsDirty();
  }

  /** A Call Flow changed in its panel: the Flow it calls sets its Component along with its options. */
  onCallFlowChange(index: number, change: CallFlowStep): void {
    const form = this.stepFormAt(index);
    this.steps[index].options = change.options;
    this.steps[index].componentType = change.componentType;
    form.controls.componentType.setValue(change.componentType);
    form.markAsDirty();
    this.refreshCanvas();
  }

  onMapperStepChange(index: number, selection: MapperStepSelection): void {
    this.steps[index].options = selection.options;
    const uri = this.stepFormAt(index).controls.uri;
    uri.setValue(selection.uri);
    uri.markAsDirty();
    this.refreshCanvas();
  }

  onScriptStepChange(index: number, selection: ScriptStepSelection): void {
    if (this.steps[index].stepType === StepType.SCRIPT) {
      // Moved to a Script, a Step of the old type SCRIPT becomes the code Step of its language.
      const componentType = codeStepComponent(this.scriptFieldsAt(index).componentType);
      this.steps[index].stepType = StepType.ACTION;
      this.steps[index].componentType = componentType;
      this.stepFormAt(index).patchValue({ stepType: StepType.ACTION, componentType });
    }
    this.steps[index].options = selection.options;
    // The reference replaces the option rows too: a Set body Step that drops its Script starts again from an empty expression.
    this.selectOptions(index)?.clear();
    this.stepsOptions[index]?.splice(0);
    this.selectedOptions[index] = [];
    const uri = this.stepFormAt(index).controls.uri;
    uri.setValue(selection.uri);
    uri.markAsDirty();
    this.refreshCanvas();
  }

  /** A code Step made a new Script: it is one to choose from now, also for the other code Steps. */
  onScriptCreated(script: IScript): void {
    this.availableScripts = [...this.availableScripts, script];
  }

  /** The ids of the Scripts there are, so a code Step whose Script is gone keeps the Flow a Draft. */
  private get scriptIds(): ReadonlySet<string> | undefined {
    return this.scriptsLoaded ? new Set(this.availableScripts.map(script => String(script.id))) : undefined;
  }

  private designerBody?: HTMLElement;

  /** The canvas and its panel reach down to the bottom of the window. */
  @ViewChild('designerBody') set designerBodyRef(ref: ElementRef<HTMLElement> | undefined) {
    this.designerBody = ref?.nativeElement;
    this.fitDesignerToWindow();
  }

  @HostListener('window:resize')
  fitDesignerToWindow(): void {
    const body = this.designerBody;
    if (body) {
      const setHeight = (height: number) => (body.style.height = `${Math.max(Math.floor(height), DESIGNER_MIN_HEIGHT)}px`);
      const top = body.getBoundingClientRect().top + window.scrollY;
      setHeight(window.innerHeight - top);
      // The page's own padding below the designer would still make the window scroll; take that off too.
      setHeight(window.innerHeight - top - (document.documentElement.scrollHeight - window.innerHeight));
    }
  }

  /** Route Flows keep the form editor; every other Flow is designed on the canvas. */
  get useCanvas(): boolean {
    return opensOnCanvas(this.activeEditor);
  }

  /** The visual editor and the Route editor switch between Design (Code) and Test. */
  get hasModes(): boolean {
    return hasModes(this.activeEditor);
  }

  private get selectedRouter(): DesignStep | undefined {
    const selection = this.selection;
    return selection.type === 'step' ? this.canvasGraph?.steps.find(s => s.key === selection.key && s.kind === 'ROUTER') : undefined;
  }

  /** What the selected Router is called, shown read-only as its component. */
  get selectedRouterTitle(): string | undefined {
    const router = this.selectedRouter;
    return router ? routerTitle(router) : undefined;
  }

  /** The Branch of the selected Router that holds its Condition, such as `split`; the Router's panel points there. */
  get selectedConditionBranch(): string | undefined {
    const router = this.selectedRouter;
    return router ? conditionBranch(router) : undefined;
  }

  /** Selects the Branch that holds the selected Router's Condition, which opens its editor in the panel. */
  editConditionBranch(): void {
    const router = this.selectedRouter;
    const branch = router ? conditionBranch(router) : undefined;
    const link = branch ? this.canvasGraph?.links.find(l => l.from === router!.key && l.rule === branch) : undefined;
    if (link) {
      this.onSelectionChange({ type: 'link', to: link.to });
      this.flowCanvas?.reveal(link.to);
    }
  }

  get selectedStepDeletable(): boolean {
    const selection = this.selection;
    return (
      selection.type === 'step' &&
      !!this.designer &&
      !this.designer.current.readOnlyReason &&
      canDeleteStep(this.designer.current, selection.key)
    );
  }

  get selectedStepIndex(): number {
    return this.selection.type === 'step' ? this.stepKeys.indexOf(this.selection.key) : -1;
  }

  get errorStepIndex(): number {
    return this.stepKeys.indexOf(ERROR_STEP_KEY);
  }

  get selectedLink(): DesignLink | undefined {
    const selection = this.selection;
    return selection.type === 'link' ? this.canvasGraph?.links.find(l => l.to === selection.to) : undefined;
  }

  get selectedLinkProblem(): string | undefined {
    const selection = this.selection;
    return selection.type === 'link' ? this.canvasProblems.find(p => p.linkTo === selection.to)?.message : undefined;
  }

  /** Trace is the Flow's log level switched between TRACE and OFF. */
  get traceOn(): boolean {
    return this.editFlowForm?.controls.logLevel.value === LogLevelType.TRACE;
  }

  setTrace(on: boolean): void {
    const logLevel = this.editFlowForm.controls.logLevel;
    logLevel.setValue(on ? LogLevelType.TRACE : LogLevelType.OFF);
    logLevel.markAsDirty();
  }

  get flowIsDraft(): boolean {
    return this.canvasProblems.length > 0;
  }

  /** Puts a Flow on the canvas; a new Flow made from an Example Flow starts with that example's Steps and Links. */
  private loadDesigner(flow: IFlow, template?: FlowTemplate): void {
    const example = template ? templateFlow(template) : undefined;
    const graph = example?.graph ?? loadFlowGraph(flow, this.handler);

    this.resetSteps();
    this.stepKeys = [];
    (<FormArray>this.editFlowForm.controls.stepsData).clear();

    graph.steps.forEach(designStep => {
      const saved = example?.steps.get(designStep.key) ?? (flow.steps ?? []).find(step => step.id != null && step.id === designStep.id);
      if (saved) {
        this.addSavedStepForm(saved, designStep.key);
      } else {
        this.addNewStepForm(
          designStep.kind as StepType,
          this.defaultComponentType(designStep.kind, designStep.componentType),
          designStep.key,
        );
      }
    });

    if (graph.errorStep) {
      this.addSavedStepForm(graph.errorStep, ERROR_STEP_KEY);
    } else {
      this.addSavedStepForm(defaultErrorHandlerStep(), ERROR_STEP_KEY);
    }

    this.designer = new FlowGraphHistory(graph);
    this.selection = { type: 'flow' };
    this.designerNotice =
      graph.readOnlyReason ??
      (graph.repaired ? 'The Links of this Flow were incomplete. They are shown as a chain and will be saved that way.' : undefined);
    this.refreshCanvas();

    this.editFlowForm.controls.stepsData.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshCanvas());
  }

  private addSavedStepForm(step: IStep, key: string): void {
    this.stepKeys.push(key);
    this.addStepForm(step);
  }

  /** Adds a form for a Step that already has its settings, after the Steps there are. */
  private addStepForm(step: IStep): void {
    const index = this.steps.length;
    this.numberOfSteps = this.numberOfSteps + 1;

    if (typeof this.stepsOptions[index] === 'undefined') {
      this.stepsOptions.push([]);
    }
    this.steps.push(step);
    (<FormArray>this.editFlowForm.controls.stepsData).insert(index, stepForm(step, this.routeOf(step.routeId)));
    this.setTypeLinks(step, index);
    this.getOptions(step, this.editFlowForm.controls.stepsData.get(index.toString()), this.stepsOptions[index], index);
    this.enableConnection[index] = this.showsConnection(step);
    this.enableMessage[index] = !!step.messageId;
  }

  private addNewStepForm(stepType: StepType, componentType: string, key: string): void {
    this.stepKeys.push(key);
    this.createNewStep(stepType, componentType, this.steps.length);
  }

  private defaultComponentType(kind: string, componentType?: string): string {
    const integration = this.integrations?.[this.indexIntegration ?? 0] ?? this.integrations?.[0];
    switch (kind) {
      case 'SOURCE':
        return componentType || integration?.defaultFromComponentType || '';
      case 'SINK':
        return componentType || integration?.defaultToComponentType || '';
      case 'ERROR':
        return componentType || integration?.defaultErrorComponentType || '';
      default:
        return componentType || 'log';
    }
  }

  /**
   * The Flow graph with each Step's component and settings taken from its form, and its id from the saved Step: a save
   * gives new Steps their id, and a clone drops the ids of the Flow it copies. Test and the counts on the canvas find
   * the Steps by that id.
   */
  private syncedGraph(): FlowGraph {
    const graph = this.designer!.current;
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    return {
      ...graph,
      steps: graph.steps.map(step => {
        const index = this.stepKeys.indexOf(step.key);
        const form = (stepsData.at(index) as FormGroup)?.getRawValue();
        return form
          ? {
              ...step,
              id: this.steps[index]?.id ?? undefined,
              // A Step of the old type SCRIPT keeps it until it is moved to a Script.
              stepType: form.stepType === StepType.SCRIPT ? StepType.SCRIPT : undefined,
              componentType: form.componentType || undefined,
              uri: form.uri || undefined,
              options: this.steps[index]?.options,
              connectionId: form.connection || undefined,
              messageId: form.message || undefined,
              routeId: form.route || undefined,
            }
          : step;
      }),
    };
  }

  private refreshCanvas(): void {
    if (!this.designer) {
      return;
    }
    this.canvasGraph = this.syncedGraph();
    if (this.testRun && graphShape(this.canvasGraph) !== this.testedShape) {
      // The Flow changed since the test ran, so what the Steps show of it would mislead.
      this.clearTestRun();
    }
    this.checkCanvas();
    // Required path parts are known once a Component's schema is read; check again when new ones arrive.
    this.schemas.load(this.canvasGraph.steps.map(step => step.componentType)).subscribe(() => this.checkCanvas());
  }

  private checkCanvas(): void {
    if (this.canvasGraph) {
      this.canvasProblems = problems(this.canvasGraph, this.schemas.pathRule, this.scriptIds);
      this.canvasWarnings = [
        ...warnings(this.canvasGraph),
        ...variableWarnings(this.canvasGraph.steps, this.knownVariables && [...this.knownVariables, ...Object.keys(this.flowVariables)]),
      ];
      this.draftProblems = this.draftListOf(this.canvasProblems);
      this.draftWarnings = this.draftListOf(this.canvasWarnings);
      // A Draft can't be tested, also not when it was opened in Test: show the first thing to finish instead.
      if (this.viewMode === 'test' && this.draftProblems.length) {
        this.onProblemSelected(this.draftProblems[0]);
      }
      this.cdr.markForCheck();
    }
  }

  /** The problems or warnings as the Draft badge lists them: where each is, and what to select to fix it. */
  private draftListOf(list: Problem[]): DraftProblem[] {
    const graph = this.canvasGraph!;
    return list.map(problem => ({
      where: problemPlace(graph, problem),
      message: problem.message,
      selection: problem.linkTo
        ? { type: 'link', to: problem.linkTo }
        : problem.stepKey
          ? { type: 'step', key: problem.stepKey }
          : { type: 'flow' },
    }));
  }

  /** A problem in the Draft list selects its Step or Branch, in Design, with the side panel showing how to fix it. */
  onProblemSelected(problem: DraftProblem): void {
    const selection = problem.selection;
    this.setMode('design');
    this.designTab = 'flow';
    this.onSelectionChange(selection);
    // A Branch is shown by the Step it leads to.
    const key = selection.type === 'step' ? selection.key : selection.type === 'link' ? selection.to : undefined;
    if (key) {
      this.flowCanvas?.reveal(key);
    }
  }

  /** Applies an edit of the Flow graph; a rejected edit is explained to the user and changes nothing. */
  private edit(result: EditResult): void {
    if (!this.designer || this.designer.current.readOnlyReason) {
      return;
    }
    this.designer.apply(result);
    this.designerMessage = result.outcome === 'rejected' ? result.reason : undefined;
    this.addFormsForNewSteps();
    this.refreshCanvas();
  }

  private addFormsForNewSteps(): void {
    this.designer!.current.steps.filter(step => !this.stepKeys.includes(step.key)).forEach(step => {
      this.addNewStepForm(step.kind as StepType, this.defaultComponentType(step.kind, step.componentType), step.key);
      // A new Response starts with its status, which the graph gave it.
      if (step.options) {
        this.steps[this.stepKeys.indexOf(step.key)].options = step.options;
      }
    });
  }

  // Tab layout
  //
  // A tab shows in a side panel beside the canvas (or the Routes or Scripts), full page, or not at all, leaving just the
  // canvas. On the Visual flow the panel holds the Editor in Design and the Tester in Test; the Routes and Scripts of
  // Code have no panel. The buttons at the right of the tabs enlarge it to full page, take it back to the panel, or hide
  // it; a click on a tab shows a hidden panel again. The layout is the same for every tab, in Design and in Test.

  tabLayout: TabLayout = 'panel';

  /** The tab whose canvas, or list of Routes or Scripts, the other tabs show beside. */
  get firstTab(): string {
    if (this.viewMode === 'test' || this.useCanvas) {
      return 'flow';
    }
    return this.activeEditor === 'script' ? 'scripts' : 'routes';
  }

  /** Whether the open tab has something to show beside the canvas: every tab but the Routes or Scripts of Code. */
  get hasPanel(): boolean {
    return this.activeTab !== this.firstTab || this.viewMode === 'test' || this.useCanvas;
  }

  /** Whether the canvas (or the Routes or Scripts) shows. Behind a full-page tab it is hidden, not removed. */
  get canvasShown(): boolean {
    return !this.hasPanel || this.tabLayout !== 'full';
  }

  /** Whether the open tab's panel shows, full page or beside the canvas. */
  get tabShown(): boolean {
    return this.hasPanel && this.tabLayout !== 'closed';
  }

  setTabLayout(layout: TabLayout): void {
    if (layout !== this.tabLayout && layout !== 'full') {
      // The canvas shows again, or gets narrower or wider: keep its Steps in view.
      this.flowCanvas?.keepInView();
    }
    this.tabLayout = layout;
    this.cdr.markForCheck();
  }

  /**
   * Escape hides the panel, as its hide button does and as in the API editor, unless a control in the panel used the
   * key. An open dropdown only takes the key once the event reaches the document, so that is looked at afterwards.
   */
  onPanelEscape(event: Event): void {
    setTimeout(() => {
      if (!event.defaultPrevented) {
        this.setTabLayout('closed');
      }
    });
  }

  /** Opening a tab while the panel is hidden shows it in the panel. */
  private openTabLayout(): void {
    if (this.tabLayout === 'closed') {
      this.setTabLayout('panel');
    }
  }

  /** A double-click on a Step opens it in the Editor full page. In Test it goes back to Design, with the Step in the side panel. */
  openStepEditor(key: string): void {
    const fromTest = this.viewMode === 'test';
    this.setMode('design');
    this.onSelectionChange({ type: 'step', key });
    this.setTabLayout(fromTest ? 'panel' : 'full');
  }

  // Design tabs
  //
  // Design shows the Visual flow, with the selected Step in the Editor beside it, the Error handler, the Flow's Settings
  // and its Notes, each on a tab, as Test shows its own tabs.

  designTab: DesignTab = 'flow';

  showDesignTab(tab: DesignTab): void {
    this.designTab = tab;
    this.openTabLayout();
    this.scrollCodeToTop();
    this.cdr.markForCheck();
  }

  /** The tabs above the editor: what Design (or Code) shows, or what Test shows. */
  get toolbarTabs(): readonly EditorTab[] {
    if (this.viewMode === 'test') {
      return this.testTabs;
    }
    if (this.useCanvas) {
      return CANVAS_DESIGN_TABS;
    }
    return this.activeEditor === 'script' ? this.scriptTabs : this.routeTabs;
  }

  get activeTab(): string {
    if (this.viewMode === 'test') {
      return this.testView;
    }
    if (this.useCanvas) {
      return this.designTab;
    }
    return this.activeEditor === 'script' ? this.scriptTab : this.routeTab;
  }

  showTab(id: string): void {
    if (this.viewMode === 'test') {
      this.showTestView(id as TestView);
    } else if (this.useCanvas) {
      this.showDesignTab(id as DesignTab);
    } else if (this.activeEditor === 'script') {
      this.showScriptTab(id as ScriptTab);
    } else {
      this.showRouteTab(id as 'routes' | 'errorHandler' | 'notes');
    }
    // A tab shows as the one before it did: beside the canvas, or full page once one was enlarged. The Visual flow is the
    // canvas itself, so an enlarged Step goes back to the side panel, as its "Show in a side panel" button does.
    if (this.viewMode === 'design' && id === 'flow' && this.tabLayout === 'full') {
      this.setTabLayout('panel');
    }
    this.openTabLayout();
  }

  // Modes
  //
  // Design edits the Flow on the canvas. Test runs the saved Flow: the canvas is read-only and shows the messages each
  // Step completed and failed, and the Tester beside it what a clicked Step did in the last test run. The stats, the
  // Flow's Log and its Camel route each have a tab. The mode is in the URL (view=test), so a reload keeps it.

  viewMode: EditorMode = 'design';
  /** The open tab of Test. */
  testView: TestView = 'flow';
  /** The completed and failed messages of each Step, while the Flow runs. */
  runCounts?: Map<string, IFlowCounts>;

  /** What Test shows: the Flow (on the canvas, or its Routes or Scripts) with the Tester, the stats, its Log and the Camel route. */
  get testTabs(): readonly EditorTab[] {
    if (this.useCanvas) {
      return CANVAS_TEST_TABS;
    }
    return this.activeEditor === 'script' ? SCRIPT_TEST_TABS : ROUTE_TEST_TABS;
  }

  // Route editor
  //
  // Code edits the Routes, the Error handler and the Notes, each on a tab. Test shows the Routes read-only where the
  // visual editor shows its canvas, with the Tester beside them and the same Stats, Log and Camel route tabs.

  routeTab: 'routes' | 'errorHandler' | 'notes' = 'routes';

  readonly routeTabs = [
    { id: 'routes', label: 'Routes', icon: 'list' },
    { id: 'errorHandler', label: 'Error handler', icon: 'exclamation-triangle' },
    { id: 'notes', label: 'Notes', icon: 'file-alt' },
  ] as const;

  showRouteTab(tab: 'routes' | 'errorHandler' | 'notes'): void {
    this.routeTab = tab;
    this.openTabLayout();
    this.scrollCodeToTop();
    this.cdr.markForCheck();
  }

  /** A tab opens at its top, not where the last tab was scrolled to; the canvas, Routes or Scripts beside it stay put. */
  private scrollCodeToTop(): void {
    document.querySelector('.flow-designer-tab .code-flow-pane')?.scrollTo?.({ top: 0 });
  }

  /** The saved id of the Route a test message goes into: the first one that is a route, not a routeConfiguration. */
  get routeEntryStepId(): string | undefined {
    const index = this.routeIndices.find(i => !isRouteConfiguration(this.stepFormAt(i)?.value.routeContent));
    const id = index === undefined ? undefined : this.steps[index].id;
    return id != null ? String(id) : undefined;
  }

  /** The read-only editor options of the Routes in Test, in the editor's theme. */
  readOnlyRouteOptions(): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    if (this.readOnlyRouteOptionsCache?.['theme'] !== theme) {
      this.readOnlyRouteOptionsCache = { mode: 'xml', theme, lineNumbers: true, readOnly: true, viewportMargin: Infinity };
    }
    return this.readOnlyRouteOptionsCache;
  }

  private readOnlyRouteOptionsCache?: Record<string, unknown>;

  /** After a failed save, Code with the tab that has the first invalid Step, so its field can be focused. */
  private showInvalidCodeTab(): void {
    this.setMode('design');
    const stepsData = this.editFlowForm.controls.stepsData as FormArray;
    const firstInvalid = stepsData.controls.findIndex(form => form.invalid);
    const stepType = this.steps[firstInvalid]?.stepType;
    if (this.activeEditor === 'script') {
      this.scriptTab =
        stepType === StepType.ERROR ? 'errorHandler' : stepType === StepType.SOURCE || stepType === StepType.SINK ? 'source' : 'scripts';
    } else {
      this.routeTab = stepType === StepType.ERROR ? 'errorHandler' : 'routes';
    }
    this.openTabLayout();
    this.cdr.detectChanges();
  }

  showTestView(view: TestView): void {
    this.testView = view;
    this.openTabLayout();
    this.cdr.markForCheck();
  }

  /** Where back and Save & close lead: the page the editor was opened from, such as an API, or else the Flows. */
  get returnPath(): string {
    return returnPath(this.returnToParam);
  }

  /** The Integration the Flow belongs to, or a new Flow goes to; undefined until the Integrations arrive. */
  get flowIntegration(): Integration | undefined {
    return this.integrations?.find(integration => integration.id === this.flow?.integrationId);
  }

  /** The Handler Flow's API opens at its Operation, with a path that leads back to this Flow. */
  get apiQuery(): Record<string, unknown> {
    return { operationId: this.handler?.operationId, flow: this.flow?.id };
  }

  /** The `returnTo` query parameter of the current URL, which a switch of mode keeps. */
  private get returnToParam(): string | undefined {
    return this.router.parseUrl(this.location.path()).queryParams['returnTo'];
  }

  /** Switches the mode; a Draft cannot be tested until it is complete, and switching to Test saves automatically when needed. */
  setMode(mode: EditorMode): void {
    if (mode === this.viewMode || (mode === 'test' && this.draftReason !== null)) {
      return;
    }
    if (mode === 'test' && (!this.flow?.id || this.hasUnsavedChanges)) {
      this.save('test');
      return;
    }
    this.applyMode(mode);
    const url = this.router.parseUrl(this.location.path());
    url.queryParams = { ...url.queryParams };
    if (mode === 'test') {
      url.queryParams['view'] = 'test';
    } else {
      delete url.queryParams['view'];
    }
    // Not through the router: its query params would load the Flow again and drop the unsaved changes.
    this.location.replaceState(this.router.serializeUrl(url));
    this.cdr.markForCheck();
  }

  private applyMode(mode: EditorMode): void {
    this.viewMode = mode;
    // Both modes open on the Visual flow with its panel, the Editor in Design and the Tester in Test, still enlarged
    // when a tab was.
    this.designTab = 'flow';
    this.testView = 'flow';
    if (this.tabLayout === 'closed') {
      this.tabLayout = 'panel';
    }
    if (mode === 'test') {
      this.selection = { type: 'flow' };
    } else {
      this.runCounts = undefined;
    }
  }

  onRunCountsChange(counts: Map<string, IFlowCounts> | undefined): void {
    this.runCounts = counts;
    this.cdr.markForCheck();
  }

  @ViewChild(FlowTestPanelComponent) testPanel?: FlowTestPanelComponent;

  /**
   * Run, in the header or the Tester, or Ctrl+Enter: saves the Flow when it is new or changed, then tests it. A Draft
   * can't run.
   */
  runFlow(): void {
    if (this.draftReason !== null || this.isSaving) {
      return;
    }
    if (!this.flow?.id || this.hasUnsavedChanges) {
      this.save('run');
      return;
    }
    this.runSaved();
  }

  /**
   * Opens Test, makes the runtime run the saved Flow (it starts a stopped Flow and restarts one saved since it started)
   * and then sends the Tester's message through it.
   */
  private runSaved(): void {
    this.openTest();
    // The Tester only exists in Test: draw it before it is asked to send.
    this.cdr.detectChanges();
    this.header?.ensureCurrent(this.flow.id, () => this.testPanel?.send());
  }

  // Test panel
  //
  // The Tester beside the Visual flow sends the message; clicking a Step on the canvas shows in it what that Step did in
  // the last test run. The run is kept here, so the canvas can mark each Step, until the Flow changes.

  testRun?: FlowTestRun;
  testMarks?: Map<string, StepRunMark>;
  /** What each Step did in the last test run, by its saved id, in an editor without a canvas. */
  private stepRuns?: Map<string, StepRun>;
  private testedShape?: string;

  /** The Test button of the header opens Test on the Visual flow, with the Tester beside it. */
  openTest(): void {
    this.setMode('test');
    if (this.viewMode === 'test') {
      this.testView = 'flow';
      this.openTabLayout();
    }
  }

  onTestRan(run: FlowTestRun): void {
    this.testRun = run;
    if (!this.canvasGraph) {
      // A Route or Script Flow has no canvas to mark; the Script editor shows each Script's run.
      this.stepRuns = stepRunsById(run);
      this.cdr.markForCheck();
      return;
    }
    this.testMarks = runResultsByStepKey(this.canvasGraph, run);
    this.testedShape = graphShape(this.canvasGraph);
    this.showFailedStep(run);
    this.cdr.markForCheck();
  }

  /**
   * A failed run selects the Step the failure came from, so the Tester shows its In and its error. A Step that fails
   * also fails the Steps before it that were waiting for it, so it is the failed Step that started last.
   */
  private showFailedStep(run: FlowTestRun): void {
    const failed = run.steps.filter(step => step.status === 'failed').at(-1);
    const key = failed && this.canvasGraph?.steps.find(step => step.id != null && String(step.id) === failed.stepId)?.key;
    if (key) {
      this.onSelectionChange({ type: 'step', key });
      this.flowCanvas?.reveal(key);
    }
  }

  /** Edit Step in the Test panel goes back to Design with the Step's settings, beside the Visual flow. */
  editStepFromTest(key: string): void {
    this.setMode('design');
    this.designTab = 'flow';
    this.onSelectionChange({ type: 'step', key });
  }

  get selectedStepKey(): string | undefined {
    return this.selection.type === 'step' ? this.selection.key : undefined;
  }

  private clearTestRun(): void {
    this.testRun = undefined;
    this.testMarks = undefined;
    this.stepRuns = undefined;
    this.testedShape = undefined;
  }

  private failedStart?: { failure: FlowFailure | null; problems: Problem[]; graph?: FlowGraph; base: Problem[] };

  /** The canvas problems, with the Steps a failed start named; kept while neither changes, so the canvas isn't redrawn. */
  problemsWithFailure(failure: FlowFailure | null): Problem[] {
    const last = this.failedStart;
    if (!last || last.failure !== failure || last.graph !== this.canvasGraph || last.base !== this.canvasProblems) {
      const named = this.canvasGraph ? failureProblems(this.canvasGraph.steps, failure) : [];
      this.failedStart = {
        failure,
        graph: this.canvasGraph,
        base: this.canvasProblems,
        problems: named.length ? [...this.canvasProblems, ...named] : this.canvasProblems,
      };
    }
    return this.failedStart!.problems;
  }

  /**
   * Selecting a Step, Steps or a Branch shows them in the side panel, also when it was hidden: in Design in the Editor
   * beside the Visual flow, in Test in the open tab, such as the Tester with what a Step did.
   */
  onSelectionChange(selection: DesignerSelection): void {
    this.selection = selection;
    if (selection.type !== 'flow') {
      if (this.viewMode === 'design' && this.useCanvas) {
        this.designTab = 'flow';
      }
      this.openTabLayout();
    }
    this.cdr.markForCheck();
  }

  onInsertStep(event: { linkTo: string; kind: 'ACTION' | 'ROUTER'; componentType: string }): void {
    const before = new Set(this.designer!.current.steps.map(s => s.key));
    this.edit(insertStep(this.designer!.current, event.linkTo, event.kind, event.componentType));
    const inserted = this.designer!.current.steps.find(s => !before.has(s.key) && s.kind === event.kind);
    if (inserted) {
      // Selected as a click would: its settings show, also when the panel was hidden or another tab was open.
      this.onSelectionChange({ type: 'step', key: inserted.key });
      this.flowCanvas?.reveal(inserted.key);
    }
  }

  onAppendStep(event: { after: string; kind: 'ACTION' | 'ROUTER' | 'SINK'; componentType: string }): void {
    const before = new Set(this.designer!.current.steps.map(s => s.key));
    this.edit(appendStep(this.designer!.current, event.after, event.kind, event.componentType));
    const appended = this.designer!.current.steps.find(s => !before.has(s.key) && s.kind === event.kind);
    if (appended) {
      // Selected as a click would: its settings show, also when the panel was hidden or another tab was open.
      this.onSelectionChange({ type: 'step', key: appended.key });
      this.flowCanvas?.reveal(appended.key);
    }
  }

  onAddBranch(routerKey: string): void {
    this.edit(addBranch(this.designer!.current, routerKey));
  }

  async onDeleteStep(key: string): Promise<void> {
    const step = this.designer!.current.steps.find(s => s.key === key);
    if (
      step?.kind === 'ROUTER' &&
      this.hasBranches([key]) &&
      !(await this.confirmDelete(
        `Delete this ${routerTitle(step)} Router? Its Default branch takes its place and its other Branches are deleted.`,
      ))
    ) {
      return;
    }
    this.edit(deleteStep(this.designer!.current, key));
    if (!this.designer!.current.steps.some(s => s.key === key)) {
      this.selection = { type: 'flow' };
    }
    this.cdr.markForCheck();
  }

  /** Deletes the selected Steps as one edit, so one undo brings them all back. */
  async onDeleteSteps(keys: string[]): Promise<void> {
    if (
      this.hasBranches(keys) &&
      !(await this.confirmDelete(
        'Delete the selected Steps? Each Router among them is replaced by its Default branch, and its other Branches are deleted.',
      ))
    ) {
      return;
    }
    this.edit(deleteSteps(this.designer!.current, keys));
    const left = keys.filter(key => this.designer!.current.steps.some(s => s.key === key));
    this.selection = left.length === 1 ? { type: 'step', key: left[0] } : left.length ? { type: 'steps', keys: left } : { type: 'flow' };
    this.cdr.markForCheck();
  }

  /** The name of the selected Step, for the Name field of the side panel. */
  get selectedStepName(): string {
    const selection = this.selection;
    const step = selection.type === 'step' ? this.canvasGraph?.steps.find(s => s.key === selection.key) : undefined;
    return (step && shownName(step)) ?? '';
  }

  onRenameStep(key: string, name: string): void {
    this.edit(renameStep(this.designer!.current, key, name));
    this.cdr.markForCheck();
  }

  /** Whether any of these Steps is a Router with more than one Branch, which a delete takes with it. */
  private hasBranches(keys: string[]): boolean {
    const graph = this.designer!.current;
    return graph.steps.some(s => keys.includes(s.key) && s.kind === 'ROUTER' && graph.links.filter(l => l.from === s.key).length > 1);
  }

  private async confirmDelete(message: string): Promise<boolean> {
    const choice = await confirmChoice(this.modalService, 'Delete Router', message, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]);
    return choice === 'delete';
  }

  onDeleteBranch(linkTo: string): void {
    this.edit(deleteBranch(this.designer!.current, linkTo));
    if (!this.designer!.current.links.some(l => l.to === linkTo)) {
      this.selection = { type: 'flow' };
    }
  }

  onMoveSteps(moves: StepMove[]): void {
    this.edit(moveSteps(this.designer!.current, moves));
  }

  onLinkChange(settings: Partial<LinkSettings>): void {
    const selection = this.selection;
    if (selection.type === 'link') {
      this.edit(updateLink(this.designer!.current, selection.to, settings));
    }
  }

  autoArrangeCanvas(): void {
    this.edit({ outcome: 'accepted', graph: autoArrange(this.designer!.current) });
    this.flowCanvas?.keepInView();
  }

  undo(): void {
    this.designer?.undo();
    this.refreshCanvas();
  }

  redo(): void {
    this.designer?.redo();
    this.addFormsForNewSteps();
    this.refreshCanvas();
  }

  @HostListener('document:keydown', ['$event'])
  onDesignerKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (!this.designer || isTypingTarget(target) || this.viewMode !== 'design') {
      return;
    }
    // A dialog or drawer on top of the canvas has the keys; Ctrl+S is the form's own shortcut (jhiSaveShortcut).
    const covered = this.modalService.hasOpenModals() || this.offcanvas.hasOpenOffcanvas();
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
      // Always kept from the browser: its own undo would take back text typed earlier in a field of the editor.
      event.preventDefault();
      if (covered) {
        return;
      }
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) {
        this.undo();
      } else {
        this.redo();
      }
      return;
    }
    if (covered) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && this.flowCanvas && !this.canvasGraph?.readOnlyReason) {
      event.preventDefault();
      this.flowCanvas.selectAllSteps();
      return;
    }
    // Space adds a Step, like the + that fits the selection. On a focused button or link, Space keeps its usual meaning.
    if (event.key === ' ' && !event.ctrlKey && !event.metaKey && !event.altKey && !target.closest('button, a')) {
      if (this.flowCanvas?.openStepPicker(this.selection)) {
        event.preventDefault();
      }
      return;
    }
    if (event.key === 'F2' && this.selection.type === 'step' && !this.canvasGraph?.readOnlyReason) {
      event.preventDefault();
      this.flowCanvas?.editName(this.selection.key);
      return;
    }
    // Backspace too: a Mac keyboard's delete key sends it.
    if ((event.key === 'Delete' || event.key === 'Backspace') && !event.ctrlKey && !event.metaKey) {
      const selection = this.selection;
      if (selection.type === 'step') {
        this.onDeleteStep(selection.key);
      } else if (selection.type === 'steps') {
        this.onDeleteSteps(selection.keys);
      } else if (selection.type === 'link') {
        this.onDeleteBranch(selection.to);
      }
    }
  }

  /**
   * Saves the Flow before the editor is left, and tells whether it was saved. A Flow that can't be saved, such as one
   * with a field left empty, shows why and keeps the user in the editor.
   */
  saveBeforeLeaving(): Promise<boolean> {
    const finished = firstValueFrom(this.saveFinished);
    this.save('stay');
    return this.isSaving ? finished : Promise.resolve(false);
  }

  /** True while the Flow has edits that are not saved; used to warn before leaving the designer. */
  get hasUnsavedChanges(): boolean {
    return !!this.designer?.hasUnsavedChanges || !!this.editFlowForm?.dirty;
  }

  /**
   * Save & close goes back to Manage. Otherwise the editor stays: the URL gets the Flow's id (a new Flow only has
   * one now). A Visual Flow keeps its Steps and undo history (they already have their saved ids); other Flows are
   * loaded again so every Step has its saved id. Save & start then starts it, Save & restart restarts the running
   * Flow, and Run goes on to test it; a failed start shows as Error.
   */
  private afterSave(): void {
    this.savingFlowSuccess = true;
    this.isSaving = false;
    this.editFlowForm.markAsPristine();
    const then = this.afterSaveAction;
    this.afterSaveAction = 'stay';
    if (then === 'return') {
      this.router.navigateByUrl(this.returnPath);
      return;
    }
    const url = this.router.createUrlTree(['/flow/editor', this.flow.id], {
      queryParams: {
        mode: 'edit',
        editor: this.activeEditor,
        id: this.flow.id,
        view: this.viewMode === 'test' ? 'test' : undefined,
        returnTo: this.returnToParam,
      },
    });
    this.location.replaceState(this.router.serializeUrl(url));
    this.header?.markSaved();
    // Switching to Test when unsaved, or Save & start / restart: go on to Test once saved.
    if (this.hasModes && (then === 'test' || then === 'start' || then === 'restart')) {
      this.openTest();
    }
    if (this.activeEditor === 'script') {
      // What each Script made of the last test message was made by the Scripts as they were.
      this.clearTestRun();
    }
    if (this.useCanvas && this.designer) {
      this.refreshCanvas();
    } else {
      this.load(this.flow.id!);
    }
    if (then === 'start') {
      this.header?.start(this.flow.id);
    } else if (then === 'restart') {
      this.header?.restart(this.flow.id);
    } else if (then === 'run') {
      this.runSaved();
    }
  }

  /**
   * A logging Error Handler, and the Log Step of a Script Flow's result, log to FlowName/FlowID; the path is set once
   * the Flow has its id.
   */
  private fillLogPaths(): void {
    this.steps
      .filter(step => this.followsFlowWhenLogging(step))
      .forEach(step => (step.uri = errorHandlerPathOnSave(step, this.flow, this.savedFlowName)!));
  }

  /** The Steps whose path follows the Flow while they log to an empty path: the Error Handler and a Script Flow's Sink. */
  private followsFlowWhenLogging(step: IStep | undefined): boolean {
    return step?.stepType === StepType.ERROR || (step?.stepType === StepType.SINK && this.activeEditor === 'script');
  }

  get nameControl(): FormControl<string> {
    return this.editFlowForm.controls.name as FormControl<string>;
  }

  /** Why the Flow is a Draft, or null. Only a Visual Flow can be a Draft. */
  get draftReason(): string | null {
    return this.useCanvas && this.canvasProblems.length > 0 ? this.canvasProblems[0].message : null;
  }

  /** The path the Step at this index logs to automatically, while the user leaves it to the Flow. */
  autoLogPath(index: number): string | undefined {
    const form = this.followsFlowWhenLogging(this.steps[index]) ? this.stepFormAt(index)?.getRawValue() : undefined;
    return form
      ? automaticErrorHandlerPath(
          { componentType: form.componentType, uri: form.uri },
          { name: this.nameControl.value, id: this.flow?.id },
          this.flow?.name,
        )
      : undefined;
  }

  /** The Component a test message goes to: the Source's, or in a Route Flow that of the first Route's `<from>`. */
  get sourceComponent(): string | undefined {
    const source = sourceStepOf(this.steps)?.componentType;
    if (source) {
      return source;
    }
    const route = firstRouteStepOf(this.steps);
    return route ? routeSourceOf(this.stepFormAt(this.steps.indexOf(route))?.value.routeContent)?.componentType : undefined;
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      event.preventDefault();
    }
  }

  /**
   * Saves the whole Flow: the Flow itself, then the Steps still in the graph, then all Links again
   * (named after the Step they lead to), and finally deletes the Steps that were removed.
   */
  private saveDesigner(): void {
    const graph = this.syncedGraph();
    if (graph.readOnlyReason) {
      this.savingFlowFailedMessage = graph.readOnlyReason;
      this.savingFlowFailed = true;
      return;
    }

    const keys = [...graph.steps.map(s => s.key), ERROR_STEP_KEY];
    const stepsInGraph = keys.map(key => this.steps[this.stepKeys.indexOf(key)]);
    const removedSteps = this.steps.filter((step, i) => step.id != null && !keys.includes(this.stepKeys[i]));

    stepsToSave(graph, this.flow.id ?? 0).forEach(({ key, step }) => {
      const target = this.steps[this.stepKeys.indexOf(key)];
      target.name = step.name;
      target.options = step.options;
      target.coordinateX = step.coordinateX;
      target.coordinateY = step.coordinateY;
    });

    // A Draft can't run, so it is never started automatically; the setting can be switched on again once it is complete.
    if (isDraft(graph, this.schemas.pathRule, this.scriptIds)) {
      this.flow.autoStart = false;
    }

    this.isSaving = true;
    let savedIds = new Map<string, number>();
    const flowSaved$ = this.flow.id ? this.flowService.update(this.flow) : this.flowService.create(this.flow);

    flowSaved$
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap(flow => {
          this.flow = flow.body!;
          this.fillLogPaths();
          stepsInGraph.forEach(step => (step.flowId = this.flow.id));
          return this.stepService.updateMultiple(stepsInGraph);
        }),
        switchMap(saved => {
          const stepIds = new Map<string, number>(keys.map((key, i) => [key, saved.body[i].id]));
          savedIds = stepIds;
          const linkDeletes = [...saved.body, ...removedSteps].map(step => this.linkService.deleteByStepId(step.id));
          return forkJoin(linkDeletes).pipe(map(() => stepIds));
        }),
        switchMap(stepIds => {
          const stepDeletes = removedSteps.map(step => this.stepService.delete(step.id!));
          return (stepDeletes.length ? forkJoin(stepDeletes) : of([])).pipe(map(() => stepIds));
        }),
        switchMap(stepIds => {
          const links = linksToSave(graph, this.flow.id!, stepIds).map(link => this.linkService.create(link));
          return links.length ? forkJoin(links) : of([]);
        }),
      )
      .subscribe({
        next: () => {
          this.designer!.markSaved();
          this.adoptSavedIds(savedIds);
          this.afterSave();
        },
        error: () => {
          this.savingFlowFailed = true;
          this.isSaving = false;
        },
      });
  }

  /**
   * Gives the Flow and every Step, and their forms, the id they were saved with, so editing goes on with the same undo
   * history. A Step that isn't in the graph has been deleted (or was never saved) and loses its id: undoing its
   * deletion saves it as a new Step.
   */
  private adoptSavedIds(stepIds: Map<string, number>): void {
    this.editFlowForm.controls.id.setValue(this.flow.id, { emitEvent: false });
    this.stepKeys.forEach((key, index) => {
      const id = stepIds.get(key);
      this.steps[index].id = id;
      this.stepFormAt(index)?.controls.id.setValue(id ?? null, { emitEvent: false });
    });
    this.cdr.markForCheck();
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
    this.eventManager.destroy(this.eventSubscriber);
  }

  registerChangeInFlows(): void {
    this.eventSubscriber = this.eventManager.subscribe('flowListModification', response => {
      this.load(this.flow.id!);
    });
  }

  getElementByXpath(xml: Node, path: string) {
    return document.evaluate(path, xml, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
  }
}

type AfterSave = 'stay' | 'test' | 'start' | 'restart' | 'run' | 'return';

/** What a failed save shows when no check gave a reason of its own. */
const SAVING_FAILED = 'The Flow could not be saved. Try again. If it keeps failing, look for the cause under Administration → Log viewer.';

/** The graph key of a Flow's Error Step, which has its own Error handler panel rather than a place on the canvas. */
const ERROR_STEP_KEY = 'error';

/** A tab above the editor, in Design (or Code) or in Test. */
interface EditorTab {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
}

type DesignTab = 'flow' | 'errorHandler' | 'settings' | 'notes';

/** How the open tab shows: in a side panel beside the canvas, full page, or not at all. */
type TabLayout = 'full' | 'panel' | 'closed';

type TestView = 'flow' | 'stats' | 'log' | 'route';

const CANVAS_DESIGN_TABS: readonly EditorTab[] = [
  { id: 'flow', label: 'Visual flow', icon: 'sitemap' },
  { id: 'errorHandler', label: 'Error handler', icon: 'exclamation-triangle' },
  { id: 'settings', label: 'Settings', icon: 'cogs' },
  { id: 'notes', label: 'Notes', icon: 'file-alt' },
];

const CANVAS_TEST_TABS = [
  { id: 'flow', label: 'Visual flow', icon: 'sitemap' },
  { id: 'stats', label: 'Stats', icon: 'chart-bar' },
  { id: 'log', label: 'Log', icon: 'file-alt' },
  { id: 'route', label: 'Camel route', icon: 'code' },
] as const;

/** The Route editor shows its Routes where the visual editor shows its canvas. */
const ROUTE_TEST_TABS = [{ id: 'flow', label: 'Routes', icon: 'list' }, ...CANVAS_TEST_TABS.slice(1)] as const;

/** The Script editor shows its Scripts there. */
const SCRIPT_TEST_TABS = [{ id: 'flow', label: 'Scripts', icon: 'code' }, ...CANVAS_TEST_TABS.slice(1)] as const;

/** What the Script editor shows in Code. */
type ScriptTab = 'scripts' | 'source' | 'errorHandler' | 'notes';

/** The height in pixels the designer never shrinks below, however small the window. */
const DESIGNER_MIN_HEIGHT = 400;
