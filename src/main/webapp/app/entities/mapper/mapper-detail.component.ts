import { Location } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import {
  CUSTOM_ELEMENTS_SCHEMA,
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
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { firstValueFrom, map } from 'rxjs';

import { MappingDefinition, PreviewRequest, PreviewResponse, generateDataSonnet, generateSampleFromSchema } from '@assimbly/mapper-core';
import { MappingChangeDetail, PreviewHandler, registerAssimblyDataMapper } from '@assimbly/mapper-ui';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { downloadText } from 'app/entities/api/download';
import { confirmChoice } from 'app/entities/flow/editor/confirm-dialog.component';
import { flowParam, flowPath, flowPathReader, pathMenus } from 'app/entities/flow/flow-path';
import { EditorMode, EditorPathPart } from 'app/shared/editor';
import { SaveShortcutDirective } from 'app/shared/keyboard';
import { sortRows } from 'app/shared/table';
import { MapperEditorHeaderComponent } from './mapper-editor-header.component';
import { IDataMapping, createStarterMapping, formatMimeBadge, parseMappingIr } from './mapper.model';
import { MapperService, mapperErrorMessage } from './mapper.service';

type DesignTab = 'canvas' | 'settings';

const CANVAS_MIN_HEIGHT = 500;

/** A menu of the path says itself that it could not be read, instead of the page's error alert. */
const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

/**
 * Thin Angular host for the framework-agnostic <assimbly-data-mapper> Web Component.
 * Provides Design mode (visual canvas + settings) and Test mode (dedicated JVM DataSonnet runner),
 * mirroring ApiDetailComponent's header, shortcuts, and URL query sync.
 */
@Component({
  selector: 'jhi-mapper-detail',
  templateUrl: './mapper-detail.component.html',
  styleUrl: './mapper.scss',
  encapsulation: ViewEncapsulation.None,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [ReactiveFormsModule, RouterModule, FontAwesomeModule, MapperEditorHeaderComponent, SaveShortcutDirective],
})
export class MapperDetailComponent implements OnInit {
  readonly mappingRecord = signal<IDataMapping | undefined>(undefined);
  readonly mappingIr = signal<MappingDefinition>(createStarterMapping().mapping);
  readonly sampleInput = signal<string>('');
  readonly message = signal<string | undefined>(undefined);
  readonly notice = signal<string | undefined>(undefined);
  readonly saving = signal(false);
  readonly submitted = signal(false);
  readonly dirtyIr = signal(false);
  readonly mode = signal<EditorMode>('design');
  readonly tab = signal<DesignTab>('canvas');
  /** Mappers /, or Integrations / <Integration> / <Flow> / when opened from a Flow: a Mapper belongs to no single Flow. */
  readonly path = signal<EditorPathPart[]>([]);

  // Test mode state
  readonly testing = signal(false);
  readonly testResult = signal<PreviewResponse | null>(null);
  readonly showCompiledScript = signal(false);

  readonly compiledScript = computed(() => generateDataSonnet(this.mappingIr()));

  readonly tabs: readonly { id: DesignTab; label: string; icon: string }[] = [
    { id: 'canvas', label: 'Mapper', icon: 'sitemap' },
    { id: 'settings', label: 'Settings', icon: 'cogs' },
  ];

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    description: new FormControl('', { nonNullable: true }),
  });

  private readonly mapperService = inject(MapperService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly modalService = inject(NgbModal);
  private readonly injector = inject(Injector);
  private readonly readPath = flowPathReader();
  private readonly menus = pathMenus();
  /** Mappers /, with a menu of every Mapper as the Mappers overview first sorts them, the open one marked. */
  private readonly mapperPath: EditorPathPart[] = [
    {
      label: 'Mappers',
      link: '/mappers',
      children: {
        label: 'Mappers',
        read: () =>
          this.mapperService.query(OWN_ERRORS).pipe(
            map(records =>
              sortRows(records, { predicate: 'name', order: 'asc' }, { name: record => record.name }).map(record => ({
                label: record.name,
                link: ['/mappers', record.id],
                current: record.id === this.mappingRecord()?.id,
              })),
            ),
          ),
      },
    },
  ];
  private readonly header = viewChild(MapperEditorHeaderComponent);
  /** The Flow the editor was opened from, such as the one of a Mapper Step; the path then leads back to it. */
  private fromFlow?: number;
  private readonly canvasHost = viewChild<ElementRef<HTMLElement>>('canvasHost');

  constructor() {
    registerAssimblyDataMapper();
    afterEveryRender(() => this.fitCanvasToWindow());
  }

  get previewHandler(): PreviewHandler {
    return this.handlePreview;
  }

  get isNew(): boolean {
    return !this.mappingRecord()?.id;
  }

  get hasUnsavedChanges(): boolean {
    return this.form.dirty || this.dirtyIr();
  }

  @HostListener('window:resize')
  fitCanvasToWindow(): void {
    const host = this.canvasHost()?.nativeElement;
    if (!host?.offsetParent) {
      return;
    }
    const top = host.getBoundingClientRect().top + window.scrollY;
    const targetHeight = Math.max(Math.floor(window.innerHeight - top - 16), CANVAS_MIN_HEIGHT);
    const value = `${targetHeight}px`;
    if (host.style.height !== value) {
      host.style.height = value;
    }
  }

  ngOnInit(): void {
    this.fromFlow = flowParam(this.router.parseUrl(this.location.path()).queryParams);
    if (this.fromFlow) {
      this.readPath(this.fromFlow).subscribe(({ integration, flow }) =>
        this.path.set(integration && flow ? flowPath(integration, flow, this.menus) : this.mapperPath),
      );
    } else {
      this.path.set(this.mapperPath);
    }
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');
      if (id && id !== 'new') {
        const queryParams = this.router.parseUrl(this.location.path()).queryParams;
        if (queryParams['view'] === 'test') {
          this.mode.set('test');
        }
        this.load(Number(id));
      } else {
        const starter = createStarterMapping();
        this.mappingIr.set(starter.mapping);
        this.sampleInput.set(starter.sampleInput);
        this.mappingRecord.set({
          name: '',
          description: '',
          sourceMimeType: starter.mapping.source.mimeType,
          targetMimeType: starter.mapping.target.mimeType,
          mode: starter.mapping.mode,
          mappingIr: JSON.stringify(starter.mapping),
          compiledScript: starter.compiledScript,
          sampleInput: starter.sampleInput,
        });
        this.form.reset({ name: '', description: '' });
        this.dirtyIr.set(false);
        this.mode.set('design');
        afterNextRender(() => this.header()?.focusName(), { injector: this.injector });
      }
    });
  }

  load(id: number): void {
    this.mapperService.find(id).subscribe({
      next: record => {
        this.mappingRecord.set(record);
        const parsed = parseMappingIr(record.mappingIr);
        this.mappingIr.set(parsed);
        this.sampleInput.set(record.sampleInput ?? '');
        this.form.reset({ name: record.name, description: record.description ?? '' });
        this.dirtyIr.set(false);
        this.testResult.set(null);
      },
      error: error => this.message.set(mapperErrorMessage(error)),
    });
  }

  onCanvasMappingChange(event: Event): void {
    const detail = (event as CustomEvent<MappingChangeDetail | undefined>).detail;
    if (!detail) {
      return;
    }
    this.mappingIr.set(detail.mapping);
    this.dirtyIr.set(true);
  }

  onCanvasSampleChange(event: Event): void {
    const detail = (event as CustomEvent<{ sampleInput: string } | undefined>).detail;
    if (!detail) {
      return;
    }
    this.sampleInput.set(detail.sampleInput);
    this.dirtyIr.set(true);
  }

  onTestSampleInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.sampleInput.set(value);
    this.dirtyIr.set(true);
  }

  setMode(nextMode: EditorMode): void {
    this.mode.set(nextMode);
    const id = this.mappingRecord()?.id;
    if (id) {
      const urlTree = this.router.createUrlTree(['/mappers', id], {
        queryParams: { view: nextMode === 'test' ? 'test' : undefined, flow: this.fromFlow },
      });
      this.location.replaceState(this.router.serializeUrl(urlTree));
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

    const ir = this.mappingIr();
    const compiled = generateDataSonnet(ir);
    const existingId = this.mappingRecord()?.id;
    const payload: IDataMapping = {
      id: existingId,
      name: this.form.controls.name.value.trim(),
      description: this.form.controls.description.value.trim() || null,
      sourceMimeType: ir.source.mimeType,
      targetMimeType: ir.target.mimeType,
      mode: ir.mode,
      mappingIr: JSON.stringify(ir),
      compiledScript: compiled,
      sampleInput: this.sampleInput(),
      integrationId: this.mappingRecord()?.integrationId ?? null,
    };

    const wasNew = existingId === undefined;
    this.saving.set(true);
    this.message.set(undefined);
    this.notice.set(undefined);

    const request$ = existingId === undefined ? this.mapperService.create(payload) : this.mapperService.update(existingId, payload);
    request$.subscribe({
      next: saved => {
        this.saving.set(false);
        this.mappingRecord.set(saved);
        this.form.markAsPristine();
        this.dirtyIr.set(false);
        if (wasNew && saved.id) {
          // The path keeps the Flow it was opened from.
          void this.router.navigate(['/mappers', saved.id], { replaceUrl: true, queryParams: { flow: this.fromFlow } });
        } else {
          this.notice.set('Mapping saved.');
        }
      },
      error: error => {
        this.saving.set(false);
        this.message.set(mapperErrorMessage(error));
      },
    });
  }

  generateSample(): void {
    const ir = this.mappingIr();
    this.sampleInput.set(generateSampleFromSchema(ir.source.schema, ir.source.mimeType));
    this.dirtyIr.set(true);
  }

  runTest(): void {
    if (this.testing()) {
      return;
    }
    const ir = this.mappingIr();
    let payload = this.sampleInput();
    if (!payload.trim()) {
      payload = generateSampleFromSchema(ir.source.schema, ir.source.mimeType);
      this.sampleInput.set(payload);
    }

    this.testing.set(true);
    this.mapperService
      .preview({
        script: generateDataSonnet(ir),
        payload,
        inputMimeType: ir.source.mimeType,
        outputMimeType: ir.target.mimeType,
      })
      .subscribe({
        next: res => {
          this.testResult.set(res);
          this.testing.set(false);
        },
        error: error => {
          this.testResult.set({ output: null, executionTimeMs: 0, error: mapperErrorMessage(error) });
          this.testing.set(false);
        },
      });
  }

  exportScript(): void {
    const name = this.form.controls.name.value.trim().replace(/[^A-Za-z0-9._-]+/g, '-') || 'mapping';
    downloadText(this.compiledScript(), `${name}.ds`, 'text/plain');
  }

  exportIr(): void {
    const name = this.form.controls.name.value.trim().replace(/[^A-Za-z0-9._-]+/g, '-') || 'mapping';
    downloadText(JSON.stringify(this.mappingIr(), null, 2), `${name}.mapping.json`, 'application/json');
  }

  deleteMapping(): void {
    const record = this.mappingRecord();
    if (!record || record.id === undefined) {
      return;
    }
    const recordId = record.id;
    const msg = `Delete mapping '${record.name}'? This cannot be undone.`;
    void confirmChoice(this.modalService, 'Delete Mapping', msg, [
      { value: 'cancel', label: 'Cancel', style: 'secondary', icon: 'ban' },
      { value: 'delete', label: 'Delete', style: 'danger', icon: 'trash' },
    ]).then(choice => {
      if (choice === 'delete') {
        this.mapperService.delete(recordId).subscribe({
          next: () => {
            this.form.markAsPristine();
            this.dirtyIr.set(false);
            void this.router.navigate(['/mappers']);
          },
          error: error => this.message.set(mapperErrorMessage(error)),
        });
      }
    });
  }

  formatBadge(mimeType: string): string {
    return formatMimeBadge(mimeType);
  }

  formatBadgeClass(mimeType: string): string {
    return `mapper-format-badge mapper-format-badge--${formatMimeBadge(mimeType).toLowerCase()}`;
  }

  async canDeactivate(): Promise<boolean> {
    if (!this.hasUnsavedChanges) {
      return true;
    }
    const choice = await confirmChoice(this.modalService, 'Unsaved changes', 'Leave without saving your changes to this mapping?', [
      { value: 'stay', label: 'Stay', style: 'secondary', icon: 'ban' },
      { value: 'leave', label: 'Leave', style: 'danger', icon: 'sign-out-alt' },
    ]);
    return choice === 'leave';
  }

  private readonly handlePreview: PreviewHandler = (req: PreviewRequest) => firstValueFrom(this.mapperService.preview(req));
}
