import { Location } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import {
  Component,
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
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Params, Router, RouterModule } from '@angular/router';
import { CodemirrorComponent, CodemirrorModule } from '@ctrl/ngx-codemirror';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { map } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ThemeService } from 'app/core/theme';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { flowParam, flowPath, flowPathReader, pathMenus } from 'app/entities/flow/flow-path';
import { EditorMode, EditorPathPart } from 'app/shared/editor';
import { SaveShortcutDirective } from 'app/shared/keyboard';
import { sortRows } from 'app/shared/table';
import { ScriptEditorHeaderComponent } from './script-editor-header.component';
import { ScriptTestPanelComponent } from './script-test-panel.component';
import {
  DEFAULT_SCRIPT_LANGUAGE,
  SCRIPT_LANGUAGES,
  isStarterScript,
  scriptEditorMode,
  scriptHint,
  scriptLanguageLabel,
  starterScript,
} from './script-language';
import { IHandlerFlow, IScript } from './script.model';
import { ScriptService, scriptErrorMessage } from './script.service';

import 'codemirror/mode/javascript/javascript';
import 'codemirror/mode/groovy/groovy';
import 'codemirror/mode/clike/clike';
import 'codemirror/mode/python/python';
import 'codemirror/mode/xml/xml';

type DesignTab = 'script' | 'flows' | 'settings';

const CODE_MIN_HEIGHT = 300;

/** A menu of the path says itself that it could not be read, instead of the page's error alert. */
const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

function knownLanguage(language: unknown): string {
  return SCRIPT_LANGUAGES.some(info => info.value === language) ? (language as string) : DEFAULT_SCRIPT_LANGUAGE;
}

/** The Flow editor of a Handler Flow. A Script is used by Steps of Visual Flows only, so its editor is the Flow's. */
function flowEditorQuery(flow: IHandlerFlow): Params {
  return { mode: 'edit', editor: 'flow', id: flow.id };
}

/** Scripts -> one Script: its code, the Flows that use it and its settings, as the Mapper editor. */
@Component({
  selector: 'jhi-script-detail',
  templateUrl: './script-detail.component.html',
  styleUrl: './script.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [
    ReactiveFormsModule,
    RouterModule,
    FontAwesomeModule,
    CodemirrorModule,
    ScriptEditorHeaderComponent,
    ScriptTestPanelComponent,
    SaveShortcutDirective,
  ],
})
export class ScriptDetailComponent implements OnInit {
  readonly script = signal<IScript | undefined>(undefined);
  /** The Flows with a Step that uses this Script; undefined until they are read. */
  readonly handlerFlows = signal<IHandlerFlow[] | undefined>(undefined);
  readonly message = signal<string | undefined>(undefined);
  readonly notice = signal<string | undefined>(undefined);
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly mode = signal<EditorMode>('design');
  readonly tab = signal<DesignTab>('script');
  /** Scripts /, or Integrations / <Integration> / <Flow> / when opened from a Flow: a Script belongs to no single Flow. */
  readonly path = signal<EditorPathPart[]>([]);
  readonly languages = SCRIPT_LANGUAGES;
  readonly flowEditorQuery = flowEditorQuery;

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    description: new FormControl('', { nonNullable: true }),
    language: new FormControl(DEFAULT_SCRIPT_LANGUAGE, { nonNullable: true }),
    content: new FormControl('', { nonNullable: true }),
    sampleInput: new FormControl('', { nonNullable: true }),
  });

  readonly language = toSignal(this.form.controls.language.valueChanges, { initialValue: DEFAULT_SCRIPT_LANGUAGE });
  // The view is OnPush and CodeMirror reports typing outside its template, so the form tells it when it changes.
  readonly unsaved = toSignal(this.form.events.pipe(map(() => this.form.dirty)), { initialValue: false });
  readonly languageLabel = computed(() => scriptLanguageLabel(this.language()));
  readonly hint = computed(() => scriptHint(this.language()));
  readonly usedByFlows = computed(() => (this.handlerFlows()?.length ?? this.script()?.handlerFlowCount ?? 0) > 0);
  /** The Steps that use this Script show its language, so it stays while any Flow uses it. */
  readonly languageLocked = this.usedByFlows;
  readonly tabs = computed(() => {
    const count = this.handlerFlows()?.length;
    return [
      { id: 'script' as const, label: 'Script', icon: 'file-alt' },
      { id: 'flows' as const, label: count === undefined ? 'Handler Flows' : `Handler Flows (${count})`, icon: 'exchange-alt' },
      { id: 'settings' as const, label: 'Settings', icon: 'cogs' },
    ];
  });

  readonly codeOptions = computed(() => ({
    lineNumbers: true,
    gutters: ['CodeMirror-linenumbers'],
    lineWrapping: true,
    theme: this.themeService.editorTheme(),
    mode: scriptEditorMode(this.language()),
  }));

  private readonly themeService = inject(ThemeService);
  private readonly scriptService = inject(ScriptService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly modalService = inject(NgbModal);
  private readonly injector = inject(Injector);
  private readonly readPath = flowPathReader();
  private readonly menus = pathMenus();
  /** Scripts /, with a menu of every Script as the Scripts overview first sorts them, the open one marked. */
  private readonly scriptPath: EditorPathPart[] = [
    {
      label: 'Scripts',
      link: '/scripts',
      children: {
        label: 'Scripts',
        read: () =>
          this.scriptService.query(OWN_ERRORS).pipe(
            map(records =>
              sortRows(records, { predicate: 'name', order: 'asc' }, { name: record => record.name }).map(record => ({
                label: record.name,
                link: ['/scripts', record.id],
                current: record.id === this.script()?.id,
              })),
            ),
          ),
      },
    },
  ];
  private readonly header = viewChild(ScriptEditorHeaderComponent);
  private readonly codeEditor = viewChild<CodemirrorComponent>('codeEditor');
  /** The Flow the editor was opened from, such as the one of a code Step; the path then leads back to it. */
  private fromFlow?: number;
  private codeHeight = 0;

  constructor() {
    afterEveryRender(() => this.fitCodeToWindow());
  }

  get isNew(): boolean {
    return !this.script()?.id;
  }

  get hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  ngOnInit(): void {
    const queryParams = this.router.parseUrl(this.location.path()).queryParams;
    this.fromFlow = flowParam(queryParams);
    if (this.fromFlow) {
      this.readPath(this.fromFlow).subscribe(({ integration, flow }) =>
        this.path.set(integration && flow ? flowPath(integration, flow, this.menus) : this.scriptPath),
      );
    } else {
      this.path.set(this.scriptPath);
    }
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');
      if (id && id !== 'new') {
        if (queryParams['view'] === 'test') {
          this.mode.set('test');
        }
        this.load(Number(id));
      } else {
        this.startNew(knownLanguage(queryParams['language']));
      }
    });
  }

  /** The code fills the window below it, as the Mapper's canvas does. */
  @HostListener('window:resize')
  fitCodeToWindow(): void {
    const codeMirror = this.codeEditor()?.codeMirror;
    const wrapper = codeMirror?.getWrapperElement();
    if (!codeMirror || !wrapper?.offsetParent) {
      return;
    }
    const top = wrapper.getBoundingClientRect().top + window.scrollY;
    const height = Math.max(Math.floor(window.innerHeight - top - 16), CODE_MIN_HEIGHT);
    if (height !== this.codeHeight) {
      this.codeHeight = height;
      codeMirror.setSize(null, height);
    }
  }

  onCodeLoaded(): void {
    this.codeHeight = 0;
    this.fitCodeToWindow();
    this.refreshCode();
  }

  showTab(tab: DesignTab): void {
    this.tab.set(tab);
    if (tab === 'script') {
      // CodeMirror measures nothing while it is hidden.
      afterNextRender(() => this.refreshCode(), { injector: this.injector });
    }
  }

  /** Both modes edit the same form, so switching keeps unsaved changes and asks nothing; the URL keeps the mode for a reload. */
  setMode(mode: EditorMode): void {
    this.mode.set(mode);
    const id = this.script()?.id;
    if (id) {
      const url = this.router.createUrlTree(['/scripts', id], { queryParams: { view: this.viewParam(), flow: this.fromFlow } });
      this.location.replaceState(this.router.serializeUrl(url));
    }
    if (mode === 'design') {
      this.showTab(this.tab());
    }
  }

  load(id: number): void {
    this.scriptService.find(id).subscribe({
      next: script => {
        this.script.set(script);
        // CodeMirror and a textarea keep only \n, which would otherwise count as a change.
        const content = (script.content ?? '').replace(/\r\n/g, '\n');
        const sampleInput = (script.sampleInput ?? '').replace(/\r\n/g, '\n');
        this.form.reset({ name: script.name, description: script.description ?? '', language: script.language, content, sampleInput });
        this.lockLanguage();
      },
      error: error => this.message.set(scriptErrorMessage(error)),
    });
    this.scriptService.handlerFlows(id).subscribe({
      next: flows => {
        this.handlerFlows.set(flows);
        this.lockLanguage();
      },
      error: error => this.message.set(scriptErrorMessage(error)),
    });
  }

  /** A new language replaces the code only while it is still a starter, so no code of the user's is lost. */
  languageChanged(): void {
    const content = this.form.controls.content;
    if (isStarterScript(content.value)) {
      content.setValue(starterScript(this.form.controls.language.value));
    }
  }

  save(): void {
    if (this.saving()) {
      return;
    }
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const existingId = this.script()?.id;
    const value = this.form.getRawValue();
    const payload: IScript = {
      id: existingId,
      name: value.name.trim(),
      description: value.description.trim() || null,
      language: value.language,
      content: value.content,
      sampleInput: value.sampleInput || null,
      integrationId: this.script()?.integrationId ?? null,
    };
    this.saving.set(true);
    this.message.set(undefined);
    this.notice.set(undefined);
    const request$ = existingId === undefined ? this.scriptService.create(payload) : this.scriptService.update(existingId, payload);
    request$.subscribe({
      next: saved => this.saved(saved, existingId === undefined),
      error: error => {
        this.saving.set(false);
        this.message.set(scriptErrorMessage(error));
      },
    });
  }

  deleteScript(): void {
    const script = this.script();
    if (script?.id === undefined) {
      return;
    }
    const id = script.id;
    void confirmChoice(this.modalService, 'Delete Script', `Delete Script '${script.name}'? This cannot be undone.`, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice === 'delete') {
        this.scriptService.delete(id).subscribe({
          next: () => {
            this.form.markAsPristine();
            void this.router.navigate(['/scripts']);
          },
          error: error => this.message.set(scriptErrorMessage(error)),
        });
      }
    });
  }

  async canDeactivate(): Promise<boolean> {
    if (!this.hasUnsavedChanges) {
      return true;
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'Leave without saving your changes to this Script?', [
      { value: 'stay', label: 'Stay', style: 'secondary', icon: 'ban' },
      { value: 'leave', label: 'Leave', style: 'danger', icon: 'sign-out-alt' },
    ]);
    return choice === 'leave';
  }

  private startNew(language: string): void {
    this.script.set({ name: '', description: '', language, content: starterScript(language) });
    this.handlerFlows.set([]);
    this.form.reset({ name: '', description: '', language, content: starterScript(language), sampleInput: '' });
    this.lockLanguage();
    afterNextRender(() => this.header()?.focusName(), { injector: this.injector });
  }

  private saved(saved: IScript, wasNew: boolean): void {
    this.saving.set(false);
    this.script.set(saved);
    this.form.markAsPristine();
    this.notice.set('Script saved.');
    if (wasNew && saved.id) {
      // The path keeps the Flow it was opened from.
      void this.router.navigate(['/scripts', saved.id], {
        replaceUrl: true,
        queryParams: { view: this.viewParam(), flow: this.fromFlow },
      });
    }
  }

  private viewParam(): string | undefined {
    return this.mode() === 'test' ? 'test' : undefined;
  }

  private lockLanguage(): void {
    const language = this.form.controls.language;
    if (this.languageLocked()) {
      language.disable();
    } else {
      language.enable();
    }
  }

  private refreshCode(): void {
    this.codeEditor()?.codeMirror?.refresh();
  }
}
