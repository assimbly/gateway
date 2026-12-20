import {
  afterNextRender,
  ChangeDetectorRef,
  Component,
  ElementRef,
  inject,
  Injectable,
  Injector,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  TemplateRef,
  ViewChild,
  output,
  input,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AbstractControl, FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

import { optionForm } from './step-form';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgbModal, NgbModalRef, NgbModule } from '@ng-bootstrap/ng-bootstrap';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';
import { CodemirrorComponent, CodemirrorModule } from '@ctrl/ngx-codemirror';
import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { Components } from 'app/shared/camel/component-type';
import {
  COMMON_GROUP,
  CatalogueEntry,
  EndpointRole,
  NO_MATCH,
  OTHER_GROUP,
  closestFirst,
  commonFirst,
  essentialsFirst,
  isCommon,
  matchRank,
  roleMismatch,
  searchCatalogue,
} from 'app/shared/camel/catalogue';
import {
  DEFAULT_LANGUAGE,
  EXPRESSION_OPTIONS,
  LANGUAGE_OPTION,
  OptionSchema,
  PathPart,
  ValueField,
  groupOptions,
  notAnInteger,
  pathLabel,
  commonOptions,
  defaultLabelOf,
  pathFormat,
  pathRule,
  closestOptionsFirst,
  matchesOption,
  valueLabelOf,
  requiredOptions,
  splitHttpUrl,
  suggestedOptions,
  valueChoicesOf,
  valueFieldOf,
} from 'app/shared/camel/endpoint';
import {
  describeVariables,
  flowAndGlobalVariables,
  insertVariable,
  unknownVariables,
  unknownVariablesMessage,
} from 'app/shared/camel/variables';
import { IStep, StepType } from 'app/shared/model/step.model';
import { IMessage } from 'app/shared/model/message.model';
import { Connection } from 'app/shared/model/connection.model';
import { ThemeService } from 'app/core/theme';
import { KnownVariable, VariableKeysService } from 'app/entities/environment-variables/variable-keys.service';
import { QUEUE_COMPONENTS } from 'app/entities/integration/integration-edit';
import { isRouteStep, missingRouteFields } from './route-step';
import { Subscription } from 'rxjs';
import { FlowService } from '../flow.service';
import { ContentStepInfo, contentStep } from './script-flow';
import {
  ScriptLanguageInfo,
  ScriptTrial,
  isStarterScript,
  scriptEditorMode,
  scriptHint,
  starterScript,
} from 'app/entities/script/script-language';
import { CODE_STEP_LANGUAGES, ScriptStepSelection } from './code-step';
import { ScriptPickerComponent } from './script-picker.component';
import { IScript } from 'app/entities/script/script.model';

import 'codemirror/mode/javascript/javascript';
import 'codemirror/mode/groovy/groovy';
import 'codemirror/mode/clike/clike';
import 'codemirror/mode/python/python';
import 'codemirror/mode/xml/xml';
import 'codemirror/addon/display/placeholder';
import 'codemirror/addon/edit/closetag';

/** The Options that make up a Condition. */
const CONDITION_OPTIONS: readonly string[] = [LANGUAGE_OPTION, 'expression'];

/** No component runs it: the runtime's error handler reads it as "log the failed message", with redelivery from its Options. */
const FAILED_EXCHANGE = 'failedexchange';

@Injectable()
export class StepEditorRegistry {
  readonly editors: FlowEditorStepComponent[] = [];

  refresh(): void {
    this.editors.forEach(editor => editor.refreshView());
  }
}

@Component({
  selector: 'jhi-flow-editor-step',
  templateUrl: './flow-editor-step.component.html',
  styleUrl: './flow-editor-step.component.scss',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    NgbModule,
    FontAwesomeModule,
    NgSelectModule,
    CodemirrorModule,
    CdkDragHandle,
    NgTemplateOutlet,
    ScriptPickerComponent,
  ],
})
export class FlowEditorStepComponent implements OnChanges, OnDestroy {
  private modalService = inject(NgbModal);
  private components = inject(Components);
  private cdr = inject(ChangeDetectorRef);
  private stepEditorRegistry = inject(StepEditorRegistry);

  readonly step = input.required<IStep>();
  readonly index = input.required<number>();
  readonly stepForm = input.required<FormGroup>();
  readonly activeEditor = input.required<string>();
  /** On the visual designer's canvas, Steps are added there instead of through this form. */
  readonly onCanvas = input(false);
  /** On the canvas, the kind of the Router being edited; it is shown as its component and can't be changed here. */
  readonly routerTitle = input<string>();
  /**
   * On the canvas, the named Branch of the Router being edited that holds its Condition, such as `split`. The Router's
   * own `language` and `expression` Options then do nothing, so they aren't offered and point to that Branch.
   */
  readonly conditionBranch = input<string>();
  /**
   * On the canvas, whether the Flow keeps a valid shape without this Step; the canvas decides which Steps can go. In the
   * Route editor, whether the Flow has another Route.
   */
  readonly deletable = input(false);
  /** The Route editor lets each Route be dragged to another place by its handle. */
  readonly draggable = input(false);
  readonly formSubmitted = input(false);

  readonly sourceComponentsNames = input<Array<any>>([]);
  readonly sinkComponentsNames = input<Array<any>>([]);
  readonly actionComponentsNames = input<Array<any>>([]);
  readonly languageComponentsNames = input<readonly ScriptLanguageInfo[]>([]);

  readonly messages = input<IMessage[]>([]);
  readonly connections = input<Connection[]>([]);
  readonly messageCreated = input(false);
  readonly connectionCreated = input(false);

  readonly uriPlaceholder = input<string>();
  /** The path an Error Handler gets automatically while the user leaves it to the Flow, shown as a hint. */
  readonly autoPath = input<string>();
  readonly uriPopoverMessage = input.required<string>();
  readonly uriList = input<IStep[]>([]);
  readonly componentOptions = input<Array<any>>([]);
  readonly stepOptions = input<
    Array<{
      key?: string;
      value?: string;
    }>
  >([]);
  readonly selectedOptions = input<Array<any>>([]);
  readonly componentTypeCamelLink = input.required<string>();
  readonly enableMessage = input(false);
  readonly enableConnection = input(false);
  readonly filterConnection = input<Connection[]>([]);
  readonly connectionType = input.required<string>();
  readonly errorHandlerPopoverMessage = input.required<string>();
  readonly optionsPopoverMessage = input.required<string>();
  readonly customOptions = input<Array<any>>([]);
  /** The Scripts a Set body Step with the language Simple can use in place of its expression. */
  readonly scripts = input<IScript[]>([]);
  /** A new Script is named after the Flow. */
  readonly flowName = input<string | null>();
  /** A queue Source listens on the queue named after the Flow; a new Flow has no id yet. */
  readonly flowId = input<number>();

  readonly removeStep = output<{ step: IStep; index: number }>();
  readonly addStep = output<{ step: IStep; index: number; stepType?: StepType }>();
  readonly addConnection = output<{ step: IStep; index: number }>();
  readonly removeConnection = output<{ step: IStep; index: number }>();
  readonly componentTypeChange = output<{ step: IStep; index: number; componentType: any }>();
  /** The Component changed between HTTP and HTTPS to match a pasted URL, keeping the path and Options. */
  readonly schemeChange = output<{ step: IStep; index: number }>();
  /** Opens the large Route editor on the Step's form, which holds its Route as `route`, `routeName` and `routeContent`. */
  readonly createOrEditRoute = output<{ step: IStep; form: FormGroup }>();
  readonly createOrEditMessage = output<{ step: IStep; control: AbstractControl }>();
  readonly createOrEditConnection = output<{ step: IStep; connectionType: string; control: AbstractControl }>();
  /** Opens the Router's `conditionBranch`, where its Condition is set. */
  readonly editBranch = output<void>();
  /** A Set body Step chose a Simple Script, which makes it a code Step. */
  readonly scriptChange = output<ScriptStepSelection>();
  readonly scriptCreated = output<IScript>();

  readonly themeService = inject(ThemeService);
  private readonly flowService = inject(FlowService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);

  /** The body "Try it" runs the script on; empty sends none. */
  readonly sampleBody = new FormControl('', { nonNullable: true });
  /** Whether the user asked for the sample body; until then "Try it" runs on an empty body. */
  sampleBodyOpen = false;
  /** What the last "Try it" gave, until the language changes. */
  trial: ScriptTrial | null = null;
  trying = false;
  private trialSubscription?: Subscription;
  private scriptOptionsKey = '';
  private scriptOptionsCache: Record<string, unknown> | null = null;
  private pathOptionsKey = '';
  private pathOptionsCache: Record<string, unknown> | null = null;
  private routeOptionsTheme = '';
  private routeOptionsCache: Record<string, unknown> | null = null;

  @ViewChild('scriptEditor')
  set scriptEditor(editor: CodemirrorComponent | undefined) {
    const codeMirror = editor?.codeMirror;
    if (!codeMirror) {
      return;
    }
    setTimeout(() => {
      codeMirror.refresh();
      codeMirror.scrollTo(0, 0);
      if (!codeMirror.getValue()) {
        codeMirror.setCursor({ line: 0, ch: 0 });
      }
    });
  }

  hoveredOption: any;
  modalRef!: NgbModalRef | null;

  private readonly injector = inject(Injector);

  constructor() {
    this.stepEditorRegistry.editors.push(this);
    inject(VariableKeysService)
      .known()
      .pipe(takeUntilDestroyed())
      .subscribe(variables => {
        this.variables = variables;
        this.variableKeys = variables ? variables.map(variable => variable.key) : null;
        this.cdr.markForCheck();
      });
  }

  /** The global Variables a Path or Option can refer to, to pick from; null while unknown. */
  variables: KnownVariable[] | null = null;
  /** The keys of the global Variables; null while unknown, so nothing is reported as missing. */
  variableKeys: string[] | null = null;
  /** The Flow's own Variables by key, which win over a global Variable with the same key. */
  readonly flowVariables = input<Record<string, string>>({});
  /** What is typed in the Insert Variable menu to narrow its keys. */
  variableFilter = '';

  /** The Variables a Path or Option can refer to: the Flow's own, then the global ones; null while unknown. */
  get allVariables(): KnownVariable[] | null {
    return flowAndGlobalVariables(this.flowVariables(), this.variables);
  }

  get hasFlowVariables(): boolean {
    return Object.keys(this.flowVariables()).length > 0;
  }

  get filteredFlowVariables(): KnownVariable[] {
    return this.matchingFilter(Object.entries(this.flowVariables()).map(([key, value]) => ({ key, value, encrypted: false })));
  }

  get filteredVariables(): KnownVariable[] {
    return this.matchingFilter(this.variables ?? []);
  }

  private matchingFilter(variables: KnownVariable[]): KnownVariable[] {
    const filter = this.variableFilter.trim().toLowerCase();
    return variables.filter(variable => variable.key.toLowerCase().includes(filter));
  }

  /** What the Variables a Path or Option value refers to stand for, shown when hovering it; null when it refers to none. */
  variablesTitle(text: unknown): string | null {
    return describeVariables(text == null ? '' : `${text}`, this.allVariables) ?? null;
  }

  /** Puts a reference to the Variable in a Path or Option value at the cursor, and leaves the cursor after it. */
  insertVariableInto(control: AbstractControl | null | undefined, input: HTMLInputElement | null, key: string): void {
    if (!control) {
      return;
    }
    const { text, cursor } = insertVariable(`${control.value ?? ''}`, key, input?.selectionStart ?? undefined);
    control.setValue(text);
    control.markAsDirty();
    this.variableFilter = '';
    setTimeout(() => {
      input?.focus();
      input?.setSelectionRange(cursor, cursor);
    });
  }

  /**
   * Puts a reference to the Variable in an Option's value, at the cursor of its text field. A switch, list or number
   * field has no cursor, so the reference becomes its value, which turns it into a text field.
   */
  insertVariableIntoOption(idx: number, key: string): void {
    const field = this.host.nativeElement.querySelector(`#field_options-value-${this.index()}-${idx}`);
    const input = field instanceof HTMLInputElement && field.type === 'text' && field.inputMode !== 'numeric' ? field : null;
    const control = this.optionGroup(idx)?.get('value');
    if (!input) {
      control?.setValue('');
    }
    this.insertVariableInto(control, input, key);
  }

  /** What the Step says about the Variables its Path and Options refer to that don't exist, or nothing. */
  get unknownVariablesWarning(): string | undefined {
    const known = this.allVariables;
    if (!known) {
      return undefined;
    }
    const values = ((this.stepForm().get('options') as FormArray)?.controls ?? []).map(option => `${option.get('value')?.value ?? ''}`);
    const unknown = unknownVariables(
      [`${this.stepForm().get('uri')?.value ?? ''}`, ...values],
      known.map(variable => variable.key),
    );
    return unknown.length ? unknownVariablesMessage(unknown) : undefined;
  }

  private choicesCache?: { options: unknown[]; length: number; role: EndpointRole; branch?: string; choices: OptionSchema[] };
  private pathPartsCache?: { syntax: string; options: unknown[]; parts: PathPart[] };
  private componentChoicesCache?: { names: unknown[]; role: EndpointRole; search: string; choices: ComponentChoice[] };
  private errorNamesCache?: { sinks: unknown[]; names: string[] };

  /** What is typed in the component list; while searching it also shows the components this Step can't use. */
  componentSearch = '';

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['componentOptions'] && this.componentOptions()?.length) {
      this.addSuggestedOptions();
    }
  }

  /** A Source receives messages; every other Step sends them. */
  get role(): EndpointRole {
    return this.stepType === 'SOURCE' ? 'consumer' : 'producer';
  }

  /** Whether the key lists also offer the Advanced and Security Options; they leave those out until asked for. */
  showAdvancedOptions = false;
  /** What is typed in the open key list: a search looks through every Option. */
  optionSearch = '';
  private readonly rowChoicesCache = new Map<number, { all: OptionSchema[]; held: string; choices: OptionSchema[] }>();
  private searchedOptions?: { all: OptionSchema[]; search: string; choices: OptionSchema[] };

  /** How many Options the key lists leave out until asked for. None when there is no Common Option to start with. */
  get advancedOptionCount(): number {
    const all = this.optionChoices as Array<OptionSchema & { heading?: string }>;
    const advanced = all.filter(option => option.heading !== 'Common').length;
    return advanced === all.length ? 0 : advanced;
  }

  /**
   * The Options the key list of a row offers: the Common ones and the one the row holds, or all of them once Show
   * advanced options is chosen or something is typed, the closest match first. Cached so the list keeps its items.
   */
  optionChoicesFor(idx: number): OptionSchema[] {
    const all = this.optionChoices;
    if (this.optionSearch) {
      // ng-select only filters, so the closest match is put on top here, as in the Component list.
      if (this.searchedOptions?.all !== all || this.searchedOptions.search !== this.optionSearch) {
        this.searchedOptions = { all, search: this.optionSearch, choices: closestOptionsFirst(all, this.optionSearch) };
      }
      return this.searchedOptions.choices;
    }
    if (this.showAdvancedOptions || !this.advancedOptionCount) {
      return all;
    }
    const held = `${this.optionGroup(idx)?.get('key')?.value ?? ''}`;
    const cached = this.rowChoicesCache.get(idx);
    if (cached?.all === all && cached.held === held) {
      return cached.choices;
    }
    const choices = commonOptions(all, held);
    this.rowChoicesCache.set(idx, { all, held, choices });
    return choices;
  }

  toggleAdvancedOptions(): void {
    this.showAdvancedOptions = !this.showAdvancedOptions;
    this.cdr.detectChanges();
  }

  readonly matchesOptionTerm = (term: string, option: OptionSchema): boolean => matchesOption(option, term);

  /** Typing in a key list looks through every Option and puts the closest match on top, in view. */
  onOptionSearch(term: string, select?: NgSelectComponent): void {
    this.optionSearch = term?.trim() ?? '';
    this.cdr.detectChanges();
    if (select && this.optionSearch) {
      this.showClosest(select);
    }
  }

  /** What the hovered Option's value is and defaults to, in plain words. */
  optionValueLabel(option: OptionSchema): string {
    return valueLabelOf(option);
  }

  optionDefaultLabel(option: OptionSchema): string {
    return defaultLabelOf(option);
  }

  /** The Options this Step can set, under Common, Advanced and Security. Cached so the key list keeps its items. */
  get optionChoices(): OptionSchema[] {
    const options = this.componentOptions() ?? [];
    const branch = this.conditionBranch();
    const cache = this.choicesCache;
    if (!cache || cache.options !== options || cache.length !== options.length || cache.role !== this.role || cache.branch !== branch) {
      const settable = branch ? options.filter(option => !this.isConditionKey(option.name)) : options;
      this.choicesCache = { options, length: options.length, role: this.role, branch, choices: groupOptions(settable, this.role) };
    }
    return this.choicesCache!.choices;
  }

  /** The Component's path parts, from its syntax, for the Path field's hint. */
  get pathParts(): PathPart[] {
    const syntax = this.uriPlaceholder() ?? '';
    const options = this.componentOptions() ?? [];
    if (this.pathPartsCache?.syntax !== syntax || this.pathPartsCache.options !== options) {
      this.pathPartsCache = { syntax, options, parts: syntax ? pathRule(syntax, options).parts : [] };
    }
    return this.pathPartsCache.parts;
  }

  /** What the Path field is called for this Component, such as Directory Name for File. */
  get pathFieldLabel(): string {
    return pathLabel(this.pathParts);
  }

  /** The format shown under a path of several values; the info icon by the label shows the full syntax of any path. */
  get pathFormat(): string {
    return pathFormat(this.uriPlaceholder() ?? '', this.pathParts);
  }

  get pathRequired(): boolean {
    return this.pathParts.some(part => part.required);
  }

  /**
   * The components this Step can use, with the catalogue's title and description; while searching, also the ones
   * it can't use, disabled with the reason, so every component Camel offers can be found. Until then, a list other
   * than an Action's opens with the Common group, so a first-time user finds File without knowing to type it.
   */
  get componentChoices(): ComponentChoice[] {
    const names =
      this.stepType === 'SOURCE'
        ? this.sourceComponentsNames()
        : this.stepType === 'ACTION'
          ? this.actionComponentsNames()
          : this.stepType === 'ERROR'
            ? this.errorComponentsNames()
            : this.sinkComponentsNames();
    const cache = this.componentChoicesCache;
    if (cache && cache.names === names && cache.role === this.role && cache.search === this.componentSearch) {
      return cache.choices;
    }
    const usable = new Set<string>(names ?? []);
    const usableChoices = [...usable].map(name => this.componentChoice(this.catalogueEntry(name)));
    // Actions list Assimbly's own Actions first, as the step picker does.
    let choices: ComponentChoice[] = this.stepType === 'ACTION' ? essentialsFirst(usableChoices) : usableChoices;
    if (this.componentSearch.trim()) {
      const others = this.components.types.filter(type => !usable.has(type.name));
      searchCatalogue(others, this.componentSearch).forEach(entry =>
        choices.push(
          this.componentChoice(entry, roleMismatch(entry, this.role) ?? `${entry.title ?? entry.name} isn't available for this Step.`),
        ),
      );
      // ng-select only filters, so the closest match is put on top here; at equal closeness usable components stay first.
      choices = closestFirst(choices, this.componentSearch);
    } else if (this.stepType !== 'ACTION') {
      choices = commonFirst(choices, this.role).map(choice => ({
        ...choice,
        group: isCommon(choice, this.role) ? COMMON_GROUP : OTHER_GROUP,
      }));
    }
    this.componentChoicesCache = { names, role: this.role, search: this.componentSearch, choices };
    return choices;
  }

  /** The Sink components plus the failed exchange; kept while the Sinks stay the same, as the choices cache compares them by identity. */
  private errorComponentsNames(): string[] {
    const sinks = this.sinkComponentsNames();
    if (this.errorNamesCache?.sinks !== sinks) {
      this.errorNamesCache = { sinks, names: [...sinks, FAILED_EXCHANGE].sort() };
    }
    return this.errorNamesCache.names;
  }

  readonly matchesComponent = (term: string, item: ComponentChoice): boolean => matchRank(item, term) < NO_MATCH;

  /**
   * Searching puts the closest match on top, but ng-select keeps its scroll position when its items change, which
   * leaves that match out of sight. Once the new order is rendered, it is marked and scrolled into view.
   */
  onComponentSearch(term: string, select: NgSelectComponent): void {
    this.componentSearch = term;
    this.showClosest(select);
  }

  /** Marks the first item a list can select once its new order is rendered, and scrolls it into view. */
  private showClosest(select: NgSelectComponent): void {
    afterNextRender(
      () => {
        const closest = select.itemsList.filteredItems.find(item => !item.disabled);
        if (closest) {
          select.itemsList.markItem(closest);
          select.dropdownPanel()?.scrollTo(closest);
          select.detectChanges();
        }
      },
      { injector: this.injector },
    );
  }

  /** Compares an enum value with the empty "Default" entry, which a new row holds as null and a loaded row as ''. */
  readonly sameValue = (a: unknown, b: unknown): boolean => (a ?? '') === (b ?? '');

  private catalogueEntry(name: string): CatalogueEntry {
    return this.components.types.find(type => type.name === name) ?? { name };
  }

  private componentChoice(entry: CatalogueEntry, reason?: string): ComponentChoice {
    return { ...entry, label: entry.title ?? entry.name, reason, disabled: !!reason };
  }

  optionSchema(idx: number): OptionSchema | undefined {
    const key = this.optionKey(idx);
    return key ? (this.componentOptions() ?? []).find(option => option.name === key) : undefined;
  }

  private optionKey(idx: number): string | undefined {
    return (this.stepForm().get('options') as FormArray)?.at(idx)?.get('key')?.value ?? undefined;
  }

  /** The field for an Option's value; a placeholder such as `{{flag}}` in a boolean Option keeps a text field. */
  valueField(idx: number): ValueField {
    const field = valueFieldOf(this.optionSchema(idx) ?? { name: this.optionKey(idx) });
    const value = this.optionValue(idx);
    if (field === 'switch') {
      return value !== '' && value !== 'true' && value !== 'false' ? 'text' : field;
    }
    return field === 'text' && this.runsOverLines(idx, value) ? 'multiline' : field;
  }

  /** The rows that held a line break, which keep their text area when it is removed, so the field isn't swapped under the cursor. */
  private readonly multilineRows = new WeakSet<object>();

  /**
   * Whether a text value gets a text area: an expression of a step that has a language to write it in, or a text that
   * already holds a line break (a one-line field would drop it).
   */
  private runsOverLines(idx: number, value: string): boolean {
    const row = this.optionGroup(idx);
    if (!row) {
      return false;
    }
    if (value.includes('\n')) {
      this.multilineRows.add(row);
    }
    return this.multilineRows.has(row) || (EXPRESSION_OPTIONS.includes(this.optionKey(idx) ?? '') && this.hasLanguageOption);
  }

  private get hasLanguageOption(): boolean {
    return ((this.stepForm().get('options') as FormArray)?.controls ?? []).some(option => option.get('key')?.value === LANGUAGE_OPTION);
  }

  /** The height of an Option's text area: its lines, from three to twelve. */
  valueRows(idx: number): number {
    return Math.min(12, Math.max(3, this.optionValue(idx).split('\n').length));
  }

  /** Whether the value of an integer Option isn't one; such a Flow isn't saved or started. */
  notAnInteger(idx: number): boolean {
    return notAnInteger(this.optionSchema(idx), this.optionValue(idx));
  }

  hasValue(idx: number): boolean {
    return this.optionValue(idx) !== '';
  }

  /** Leaves the Option unset, so the Component's default applies. */
  clearValue(idx: number): void {
    const control = (this.stepForm().get('options') as FormArray).at(idx).get('value')!;
    control.setValue('');
    control.markAsDirty();
  }

  isRequiredOption(idx: number): boolean {
    return !!this.optionSchema(idx)?.required;
  }

  switchOn(idx: number): boolean {
    const value = this.optionValue(idx);
    return value === '' ? this.optionSchema(idx)?.defaultValue === true : value === 'true';
  }

  setSwitch(idx: number, on: boolean): void {
    const control = (this.stepForm().get('options') as FormArray).at(idx).get('value')!;
    control.setValue(String(on));
    control.markAsDirty();
  }

  /** The enum values, plus a value typed earlier that the catalogue doesn't list, such as a placeholder. */
  choicesOf(idx: number): readonly string[] {
    const values = valueChoicesOf(this.optionSchema(idx) ?? { name: this.optionKey(idx) });
    const value = this.optionValue(idx);
    return value && !values.includes(value) ? [...values, value] : values;
  }

  /** The required Options that have no value yet. They don't block: a Connection may supply them. */
  get missingRequiredOptions(): string[] {
    const formOptions = (this.stepForm().get('options') as FormArray)?.controls ?? [];
    const filled = new Set(
      formOptions.filter(option => `${option.get('value')?.value ?? ''}`.trim()).map(option => option.get('key')?.value),
    );
    return requiredOptions(this.componentOptions() ?? [], this.role)
      .filter(name => !filled.has(name) && !this.isConditionKey(name))
      .map(name => this.componentOptions().find(option => option.name === name)?.displayName ?? name);
  }

  optionValue(idx: number): string {
    return `${(this.stepForm().get('options') as FormArray)?.at(idx)?.get('value')?.value ?? ''}`;
  }

  /**
   * Adds an empty row for each suggested Option of a Step that has no Options yet: the required ones, and for a small
   * Component all of its Common Options. A saved Step's own Options are filled in after its schema arrives, so they
   * are left alone. Rows left empty aren't saved.
   */
  private addSuggestedOptions(): void {
    const formOptions = this.stepForm()?.get('options') as FormArray | null;
    if (!formOptions || this.step()?.options) {
      return;
    }
    const present = new Set(formOptions.controls.map(option => option.get('key')?.value));
    suggestedOptions(this.componentOptions(), this.role)
      .filter(name => !present.has(name) && !this.isConditionKey(name))
      .forEach(name => {
        const emptyRow = formOptions.controls.findIndex(option => !option.get('key')?.value && !option.get('value')?.value);
        if (emptyRow < 0) {
          this.addOption();
        }
        const row = emptyRow < 0 ? formOptions.length - 1 : emptyRow;
        formOptions.at(row).get('key')!.setValue(name);
        const stepOptions = this.stepOptions();
        if (stepOptions[row]) {
          stepOptions[row].key = name;
        }
        this.fillDefaultLanguage(row);
      });
  }

  /** A `language` Option starts on Simple, so the language is in plain sight. */
  private fillDefaultLanguage(idx: number): void {
    const value = (this.stepForm().get('options') as FormArray).at(idx).get('value')!;
    if (this.optionKey(idx) === LANGUAGE_OPTION && !value.value) {
      value.setValue(DEFAULT_LANGUAGE);
    }
  }

  ngOnDestroy(): void {
    this.trialSubscription?.unsubscribe();
    const index = this.stepEditorRegistry.editors.indexOf(this);
    if (index >= 0) {
      this.stepEditorRegistry.editors.splice(index, 1);
    }
  }

  get stepType(): string {
    return this.stepForm()?.get('stepType')?.value;
  }

  get componentType(): string {
    return this.stepForm()?.get('componentType')?.value;
  }

  get uriValue(): string {
    return this.stepForm()?.get('uri')?.value;
  }

  get messageValue(): any {
    return this.stepForm()?.get('message')?.value;
  }

  get connectionValue(): any {
    return this.stepForm()?.get('connection')?.value;
  }

  get connectionDisabled(): boolean {
    return !!this.stepForm()?.get('connection')?.disabled;
  }

  get messageControl(): AbstractControl {
    return this.stepForm().get('message')!;
  }

  get connectionControl(): AbstractControl {
    return this.stepForm().get('connection')!;
  }

  get componentTypeErrors(): any {
    return this.stepForm()?.get('componentType')?.errors;
  }

  get uriErrors(): any {
    return this.stepForm()?.get('uri')?.errors;
  }

  /** A Route, and the Error handler of a Route Flow, have no Component to filter on, so they offer every Connection. */
  get connectionChoices(): Connection[] {
    return this.isRouteStep ? this.connections() : this.filterConnection();
  }

  /** A Step whose Component needs a Connection gets the Connection field by itself; only Route and Script Steps add one. */
  get canAddConnection(): boolean {
    return !this.isComponentStep;
  }

  get canAddAction(): boolean {
    return !this.onCanvas() && (this.stepType === 'ACTION' || (this.stepType === 'SOURCE' && this.activeEditor() === 'flow'));
  }

  /** The Steps that can be added after this one; a single one gets a plain button labelled with `button`. */
  get addItems(): { label: string; button: string; add: () => void }[] {
    const items: { label: string; button: string; add: () => void }[] = [];
    if (this.canAddAction) {
      items.push({ label: 'Action', button: 'Add action', add: () => this.onAddStep() });
    }
    return items;
  }

  /** A Connection is a field of this Step, so it is revealed in place rather than from the Add menu. */
  get showsAddConnection(): boolean {
    return this.canAddConnection && !this.enableConnection();
  }

  get canRemoveStep(): boolean {
    if (this.onCanvas()) {
      return this.deletable();
    }
    return this.stepType === 'ACTION' || this.stepType === 'ROUTER' || this.stepType === 'ROUTE';
  }

  /** The remove button: the first Step of a form editor stays. A Route can go while the Flow has another one (`deletable`). */
  get showsRemove(): boolean {
    if (!this.canRemoveStep) {
      return false;
    }
    if (this.onCanvas()) {
      return true;
    }
    return this.stepType === 'ROUTE' ? this.deletable() : this.index() > 0;
  }

  /** What the delete button of this card deletes, in the words of its editor. */
  get removeLabel(): string {
    switch (this.stepType) {
      case 'ROUTE':
        return 'Delete this Route';
      case 'SCRIPT':
        return 'Delete this Script';
      default:
        return 'Delete this Step';
    }
  }

  /** A Route, or the Error handler of a Route Flow: a name and a Camel route in XML. */
  get isRouteStep(): boolean {
    return isRouteStep(this.stepType, this.activeEditor());
  }

  get routeStepLabel(): string {
    return this.stepType === 'ERROR' ? 'Error handler' : 'Route';
  }

  get routeNameMissing(): boolean {
    return this.formSubmitted() && this.missingRouteFields.name;
  }

  get routeContentMissing(): boolean {
    return this.formSubmitted() && this.missingRouteFields.content;
  }

  private get missingRouteFields(): { name: boolean; content: boolean } {
    const stepForm = this.stepForm();
    return missingRouteFields(this.stepType, { name: stepForm?.get('routeName')?.value, content: stepForm?.get('routeContent')?.value });
  }

  get isComponentStep(): boolean {
    const activeEditor = this.activeEditor();
    return (
      this.stepType === 'ACTION' ||
      this.stepType === 'ROUTER' ||
      this.stepType === 'SOURCE' ||
      this.stepType === 'SINK' ||
      (this.stepType === 'ERROR' && activeEditor === 'flow')
    );
  }

  optionDefaultValue(idx: number): string {
    return (this.stepForm().get('options') as FormArray)?.at(idx)?.get('defaultValue')?.value ?? '';
  }

  onRemoveStep(): void {
    this.removeStep.emit({ step: this.step(), index: this.index() });
  }

  onAddStep(): void {
    this.addStep.emit({ step: this.step(), index: this.index() });
  }

  onAddConnection(): void {
    this.addConnection.emit({ step: this.step(), index: this.index() });
  }

  onRemoveConnection(): void {
    this.removeConnection.emit({ step: this.step(), index: this.index() });
  }

  onComponentTypeChange(componentType: any): void {
    this.componentTypeChange.emit({ step: this.step(), index: this.index(), componentType });
  }

  /**
   * A full URL in an HTTP(S) Step, such as one pasted from a browser, becomes the address without its scheme, on the
   * Component the scheme names; the path and Options stay, as HTTP and HTTPS take the same ones.
   */
  normalizeHttpUrl(): void {
    const split = splitHttpUrl(this.componentType, this.uriValue);
    if (!split) {
      return;
    }
    const stepForm = this.stepForm();
    stepForm.get('uri')?.setValue(split.uri);
    if (split.componentType !== this.componentType) {
      stepForm.get('componentType')?.setValue(split.componentType);
      const step = this.step();
      step.componentType = split.componentType;
      this.schemeChange.emit({ step: step, index: this.index() });
    }
  }

  /** An Action or Sink of a Visual Flow that can hold its script, stylesheet, template or schema; it gets a code editor. */
  get contentStep(): ContentStepInfo | undefined {
    const visual = this.stepType === 'ACTION' || this.stepType === 'SINK';
    // On the canvas such an Action's code is shown in the Script panel, so here its path can only be a location.
    const codeStep = this.onCanvas() && this.stepType === 'ACTION' && CODE_STEP_LANGUAGES.includes(this.componentType?.toLowerCase() ?? '');
    return visual && !codeStep ? contentStep(this.componentType) : undefined;
  }

  /** A Set body Step with the language Simple can run a Simple Script in place of its expression. */
  get offersSimpleScript(): boolean {
    return (
      this.onCanvas() && this.stepType === 'ACTION' && this.componentType?.toLowerCase() === 'setbody' && this.optionLanguage === 'simple'
    );
  }

  get contentHint(): string {
    const content = this.contentStep;
    if (!content) {
      return '';
    }
    const what = content.label.toLowerCase();
    return content.takesLocation
      ? `Type the ${what} here, or its location, such as file:/path/to/it or https://host/path.`
      : `Type the ${what} here.`;
  }

  /** How a script in the chosen language reads the message. */
  get scriptHint(): string {
    return scriptHint(this.componentType);
  }

  /** Another language replaces the script while it is still empty or a starter; a script the user wrote stays. */
  onScriptLanguageChange(language: string | undefined): void {
    const script = this.stepForm().get('uri');
    if (script && isStarterScript(script.value)) {
      script.setValue(starterScript(language));
    }
    this.trialSubscription?.unsubscribe();
    this.trial = null;
    this.trying = false;
  }

  /** The sample body shows once asked for, and stays while it holds one. */
  get showsSampleBody(): boolean {
    return this.sampleBodyOpen || this.sampleBody.value !== '';
  }

  /** The new body the last "Try it" gave; null when it failed or left the body empty. */
  get trialBody(): string | null {
    return this.trial?.ok ? (this.trial.body ?? null) : null;
  }

  /** The error the last "Try it" gave; null when it ran. */
  get trialError(): string | null {
    return this.trial && !this.trial.ok ? (this.trial.error ?? '') : null;
  }

  /** Runs the script once on the sample body in the runtime and shows the new body or the error, without starting the Flow. */
  tryScript(): void {
    this.trialSubscription?.unsubscribe();
    this.trying = true;
    this.trialSubscription = this.flowService
      .tryScript(this.componentType ?? '', this.uriValue ?? '', this.sampleBody.value)
      .subscribe(trial => {
        this.trial = trial;
        this.trying = false;
        this.cdr.markForCheck();
      });
  }

  onCreateOrEditRoute(): void {
    this.createOrEditRoute.emit({ step: this.step(), form: this.stepForm() });
  }

  onCreateOrEditMessage(): void {
    this.createOrEditMessage.emit({ step: this.step(), control: this.messageControl });
  }

  onCreateOrEditConnection(): void {
    this.createOrEditConnection.emit({
      step: this.step(),
      connectionType: this.connectionType(),
      control: this.connectionControl,
    });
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

  openComponentDocs(): void {
    const componentTypeCamelLink = this.componentTypeCamelLink();
    if (componentTypeCamelLink) {
      window.open(componentTypeCamelLink, '_blank', 'noopener,noreferrer');
    }
  }

  scriptEditorOptions(componentType: string): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    const key = `${componentType}|${theme}`;
    if (this.scriptOptionsCache && this.scriptOptionsKey === key) {
      return this.scriptOptionsCache;
    }
    this.scriptOptionsKey = key;
    this.scriptOptionsCache = {
      lineNumbers: true,
      gutters: ['CodeMirror-linenumbers'],
      lineWrapping: true,
      theme,
      mode: scriptEditorMode(componentType),
    };
    return this.scriptOptionsCache;
  }

  routeEditorOptions(): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    if (this.routeOptionsCache && this.routeOptionsTheme === theme) {
      return this.routeOptionsCache;
    }
    this.routeOptionsTheme = theme;
    this.routeOptionsCache = {
      lineNumbers: true,
      gutters: ['CodeMirror-linenumbers'],
      viewportMargin: Infinity,
      theme,
      mode: 'xml',
      autoCloseTags: true,
    };
    return this.routeOptionsCache;
  }

  pathEditorOptions(): Record<string, unknown> {
    const theme = this.themeService.editorTheme();
    const placeholder = this.uriPlaceholder() ?? '';
    const key = `${theme}|${placeholder}`;
    if (this.pathOptionsCache && this.pathOptionsKey === key) {
      return this.pathOptionsCache;
    }
    this.pathOptionsKey = key;
    this.pathOptionsCache = {
      lineNumbers: true,
      gutters: ['CodeMirror-linenumbers'],
      lineWrapping: true,
      theme,
      mode: 'text',
      placeholder,
    };
    return this.pathOptionsCache;
  }

  openModal(templateRef: TemplateRef<any>): void {
    this.modalRef = this.modalService.open(templateRef);
  }

  openPathModal(templateRef: TemplateRef<any>): void {
    this.modalRef = this.modalService.open(templateRef, { size: 'xl' });
    this.modalRef?.hidden.subscribe(() => {
      this.normalizeHttpUrl();
      this.cdr.markForCheck();
    });
  }

  /**
   * Whether the Step's Component doesn't read a path, such as Set body: its catalogue syntax is empty. Its Path field
   * then stays in place, read-only, so every Step has the same fields; while it holds a value it stays editable.
   */
  get pathUnused(): boolean {
    // A Router's kind is its whole setup, so it reads no path either.
    const noPath = this.uriPlaceholder() === '' || this.stepType === 'ROUTER';
    return noPath && !this.stepForm().get('uri')?.value && !this.autoPath();
  }

  /** Whether the Step is a queue Source: it listens on the queue named after its Flow, so it has no path to set. */
  get queueSource(): boolean {
    return this.stepType === 'SOURCE' && QUEUE_COMPONENTS.includes(this.componentType?.toLowerCase());
  }

  /** The Component's name as the component list shows it; a Router is called by its kind. */
  get componentLabel(): string {
    const routerTitle = this.routerTitle();
    if (this.stepType === 'ROUTER' && routerTitle) {
      return routerTitle;
    }
    const type = this.componentType ?? '';
    return this.catalogueEntry(type).title ?? type;
  }

  /** Whether an Option row is part of the Condition, which a Router with a `conditionBranch` reads from that Branch instead. */
  isConditionOption(idx: number): boolean {
    return this.isConditionKey(this.optionKey(idx));
  }

  private isConditionKey(name: string | undefined): boolean {
    return !!this.conditionBranch() && CONDITION_OPTIONS.includes(name ?? '');
  }

  onEditBranch(): void {
    this.editBranch.emit();
  }

  /** The row of the Option whose value is open in the larger editor. */
  editingOption = -1;

  openOptionValueModal(idx: number, templateRef: TemplateRef<any>): void {
    this.editingOption = idx;
    this.modalRef = this.modalService.open(templateRef, { size: 'xl' });
    // A value typed in the larger editor only reaches the form, not the row's own field bound to the same control;
    // setting it again once the editor closes shows it in the row too.
    this.modalRef?.hidden.subscribe(() => {
      const value = this.optionGroup(idx)?.get('value');
      value?.setValue(value.value);
      this.cdr.markForCheck();
    });
  }

  optionGroup(idx: number): FormGroup | null {
    return idx >= 0 ? (((this.stepForm().get('options') as FormArray)?.at(idx) as FormGroup) ?? null) : null;
  }

  optionTitle(idx: number): string {
    const schema = this.optionSchema(idx);
    return schema?.displayName ?? schema?.name ?? this.optionGroup(idx)?.get('key')?.value ?? 'Option';
  }

  /** The language a Step's expression Options are written in, from its own `language` Option, for the editor's highlighting. */
  get optionLanguage(): string {
    const row = ((this.stepForm().get('options') as FormArray)?.controls ?? []).find(option => option.get('key')?.value === 'language');
    return `${row?.get('value')?.value || 'simple'}`;
  }

  openFullScreenModal(templateRef: TemplateRef<any>): void {
    this.modalRef = this.modalService.open(templateRef, { windowClass: 'fullscreen-modal' });
  }

  cancelModal(): void {
    this.modalRef?.dismiss();
    this.modalRef = null;
  }

  addOption(): void {
    (this.stepForm().get('options') as FormArray).push(optionForm());
    this.stepOptions().push({ key: undefined, value: undefined });
  }

  removeOption(option: { key?: string; value?: string }): void {
    const optionIndex = this.stepOptions().indexOf(option);
    const formOptions = this.stepForm().get('options') as FormArray;

    formOptions.removeAt(optionIndex);
    formOptions.updateValueAndValidity();

    this.stepOptions().splice(optionIndex, 1);
    this.selectedOptions()?.splice(optionIndex, 1);
  }

  changeOptionSelection(selectedOption: { name?: string } | string, optionIndex: number): void {
    let defaultValue;
    const optionName = typeof selectedOption === 'string' ? selectedOption : selectedOption?.name;
    const componentOption = (this.componentOptions() || []).filter(option => option.name === optionName);

    if (componentOption[0]) {
      defaultValue = componentOption[0].defaultValue;
    } else {
      const componentType = (this.step().componentType || '').toLowerCase();
      const camelComponentType = this.components.getCamelComponentType(componentType);

      this.componentOptions().push({
        name: optionName,
        displayName: optionName,
        description: 'Custom option',
        group: 'custom',
        type: 'string',
        componentType: camelComponentType,
      });

      this.customOptions().push({
        name: optionName,
        displayName: optionName,
        description: 'Custom option',
        group: 'custom',
        type: 'string',
        componentType: camelComponentType,
      });
    }

    const formOptions = this.stepForm().get('options') as FormArray;

    if (defaultValue) {
      (formOptions.at(optionIndex) as FormGroup).controls.defaultValue.patchValue('Default Value: ' + defaultValue);
    } else {
      (formOptions.at(optionIndex) as FormGroup).controls.defaultValue.patchValue('');
    }
    this.fillDefaultLanguage(optionIndex);
  }

  addOptionTag = (name: string): any => {
    return { name, displayName: name, description: 'Custom option', group: 'custom', type: 'string', componentType: 'file' };
  };

  onOptionHover(item: any): void {
    this.hoveredOption = item;
    this.cdr.detectChanges();
  }

  /** The key list closed: what was hovered and typed in it is over. */
  clearOptionHover(): void {
    this.hoveredOption = null;
    this.optionSearch = '';
    this.cdr.detectChanges();
  }

  refreshView(): void {
    this.cdr.detectChanges();
  }
}

/** A component in the Step editor's component list. */
interface ComponentChoice extends CatalogueEntry {
  label: string;
  /** Why this Step can't use it; such a component is shown disabled. */
  reason?: string;
  disabled: boolean;
  /** Common or Other while nothing is typed; none while searching, so the list stays flat with the closest match on top. */
  group?: string;
}
