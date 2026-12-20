import {
  ArrayLoopMapping,
  createEmptyMapping,
  FieldMapping,
  generateDataSonnet,
  generateSampleFromSchema,
  MappingDefinition,
  PreviewRequest,
  PreviewResponse,
  SchemaNode,
  validateMapping,
} from '@assimbly/mapper-core';

import { buildBezierPath, EdgeDescriptor, findPortElement, renderBezierConnections } from './bezier-canvas';
import { createBuiltInCodeEditor } from './code-editor';
import { InspectorTab, renderInspectorContent, UpdateOptions } from './inspector-panel';
import { renderSchemaModal } from './schema-modal';
import { MAPPER_STYLES } from './styles';
import { renderSchemaTree } from './tree-renderer';

export type PreviewHandler = (req: PreviewRequest) => Promise<PreviewResponse>;

export interface MappingChangeDetail {
  mapping: MappingDefinition;
  compiledScript: string;
}

interface DetachDragState {
  kind: 'field' | 'loop';
  edgeId: string;
  sourceNode: SchemaNode;
  sourcePath: string;
  oldTargetPath: string;
  loopId?: string;
}

export const ASSIMBLY_DATA_MAPPER_TAG = 'assimbly-data-mapper';

const SVG_NS = 'http://www.w3.org/2000/svg';

function shortMimeBadge(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('xml')) {
    return 'XML';
  }
  if (lower.includes('csv')) {
    return 'CSV';
  }
  if (lower.includes('yaml') || lower.includes('yml')) {
    return 'YAML';
  }
  return 'JSON';
}

function cloneMapping(value: MappingDefinition): MappingDefinition {
  return JSON.parse(JSON.stringify(value)) as MappingDefinition;
}

function nextLoopVarName(existing: ArrayLoopMapping[]): string {
  const used = new Set(existing.map(l => l.itemVar));
  if (!used.has('item')) {
    return 'item';
  }
  let n = 2;
  while (used.has(`item${n}`)) {
    n++;
  }
  return `item${n}`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Standalone, framework-agnostic Web Component (<assimbly-data-mapper>) providing the
 * 3-column visual DataSonnet mapper, SVG Bezier canvas, Link Editor / Preview drawer,
 * and one-way Eject to Code mode.
 */
export class AssimblyDataMapperElement extends HTMLElement {
  private readonly shadow: ShadowRoot;
  private _mapping: MappingDefinition = createEmptyMapping();
  private _sampleInput = '';
  private _previewHandler: PreviewHandler | null = null;
  private _readOnly = false;
  /** Tracks the last IR emitted to the host so reflected property bindings do not wipe DOM focus. */
  private lastEmittedIrJson: string | null = null;

  private readonly sourceCollapsed = new Set<string>();
  private readonly targetCollapsed = new Set<string>();
  private sourceSearch = '';
  private targetSearch = '';
  private selectedTargetPath: string | null = null;
  private selectedLoopId: string | null = null;
  private selectedEdgeId: string | null = null;
  private activeTab: InspectorTab = 'properties';
  // Starts closed: with no line yet, the Link Editor has nothing to edit; selecting a line opens it
  private inspectorCollapsed = true;
  private previewRunning = false;
  private previewResult: PreviewResponse | null = null;
  private modalSide: 'source' | 'target' | null = null;
  private ejectConfirmOpen = false;
  private copyFeedback = false;

  // DOM references rebuilt on full structural render
  private gridEl: HTMLElement | null = null;
  private sourceListEl: HTMLElement | null = null;
  private targetListEl: HTMLElement | null = null;
  private svgEl: SVGSVGElement | null = null;
  private draftPathEl: SVGPathElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;

  // Drag-to-connect & detach/relink state
  private dragSourceNode: SchemaNode | null = null;
  private detachState: DetachDragState | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private activeDropRow: HTMLElement | null = null;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  get mapping(): MappingDefinition {
    return this._mapping;
  }

  set mapping(value: MappingDefinition) {
    const incoming = value ? cloneMapping(value) : createEmptyMapping();
    const serialized = JSON.stringify(incoming);
    // Avoid rebuilding Shadow DOM when host echoes back the exact mapping we just emitted (keeps input focus/caret intact)
    if (this.lastEmittedIrJson !== null && serialized === this.lastEmittedIrJson) {
      this.lastEmittedIrJson = null;
      return;
    }
    this.lastEmittedIrJson = null;
    this._mapping = incoming;
    this.render();
  }

  get sampleInput(): string {
    return this._sampleInput;
  }

  set sampleInput(value: string) {
    const next = value ?? '';
    if (next === this._sampleInput) {
      return;
    }
    this._sampleInput = next;
    if (this.activeTab === 'preview') {
      this.renderInspectorOnly();
    }
  }

  get previewHandler(): PreviewHandler | null {
    return this._previewHandler;
  }

  set previewHandler(fn: PreviewHandler | null) {
    this._previewHandler = fn;
  }

  get readOnly(): boolean {
    return this._readOnly;
  }

  set readOnly(value: boolean) {
    this._readOnly = Boolean(value);
    this.render();
  }

  connectedCallback(): void {
    this.render();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleRedrawConnections());
      this.resizeObserver.observe(this);
    }
    window.addEventListener('keydown', this.onKeydown);
  }

  disconnectedCallback(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.onKeydown);
    this.cleanupDragListeners();
  }

  /** Programmatically triggers the one-way switch from visual mode to raw DataSonnet code mode. */
  ejectToCode(): void {
    if (this._mapping.mode === 'code') {
      return;
    }
    const rawScript = generateDataSonnet(this._mapping);
    this._mapping = {
      ...this._mapping,
      mode: 'code',
      rawScript,
    };
    this.ejectConfirmOpen = false;
    this.selectedTargetPath = null;
    this.selectedLoopId = null;
    this.selectedEdgeId = null;
    this.emitMappingChange();
    this.dispatchEvent(new CustomEvent('eject-code', { detail: { rawScript }, bubbles: true, composed: true }));
    this.render();
  }

  private emitMappingChange(): void {
    const snapshot = cloneMapping(this._mapping);
    this.lastEmittedIrJson = JSON.stringify(snapshot);
    const compiledScript = generateDataSonnet(this._mapping);
    this.dispatchEvent(
      new CustomEvent<MappingChangeDetail>('mapping-change', {
        detail: { mapping: snapshot, compiledScript },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private emitSampleChange(): void {
    this.dispatchEvent(
      new CustomEvent<{ sampleInput: string }>('sample-change', {
        detail: { sampleInput: this._sampleInput },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private onKeydown = (ev: KeyboardEvent): void => {
    if (this._readOnly || this._mapping.mode === 'code' || this.modalSide || this.ejectConfirmOpen) {
      return;
    }
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') {
      return;
    }
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
    if (isEditableElement(path[0] ?? ev.target)) {
      return;
    }
    if (!this.selectedLoopId && !this.selectedTargetPath && !this.selectedEdgeId) {
      return;
    }

    ev.preventDefault();
    if (this.selectedLoopId) {
      this.updateLoop(this.selectedLoopId, () => null);
      return;
    }
    // If a specific field edge is selected on an N-to-1 mapping, unlink just that source; otherwise clear the mapping
    if (this.selectedEdgeId?.startsWith('field:')) {
      const firstColon = this.selectedEdgeId.indexOf(':');
      const secondColon = this.selectedEdgeId.indexOf(':', firstColon + 1);
      if (secondColon > firstColon) {
        const fieldId = this.selectedEdgeId.slice(firstColon + 1, secondColon);
        const sourcePath = this.selectedEdgeId.slice(secondColon + 1);
        const mapping = this._mapping.mappings.find(m => m.id === fieldId);
        if (mapping) {
          this.selectedEdgeId = null;
          this.updateFieldMapping(mapping.targetPath, cur => {
            if (!cur) {
              return null;
            }
            const nextSources = cur.sourcePaths.filter(sp => sp !== sourcePath);
            if (nextSources.length === 0 && !cur.expression?.trim()) {
              return null;
            }
            return { ...cur, sourcePaths: nextSources };
          });
          return;
        }
      }
    }
    if (this.selectedTargetPath) {
      this.selectedEdgeId = null;
      this.updateFieldMapping(this.selectedTargetPath, () => null);
    }
  };

  private scheduleRedrawConnections(): void {
    if (this.rafId !== null) {
      return;
    }
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.redrawConnections();
    });
  }

  private redrawConnections(): void {
    if (!this.svgEl || !this.gridEl || !this.sourceListEl || !this.targetListEl) {
      return;
    }
    renderBezierConnections({
      svg: this.svgEl,
      gridEl: this.gridEl,
      sourceListEl: this.sourceListEl,
      targetListEl: this.targetListEl,
      mapping: this._mapping,
      selectedEdgeId: this.selectedEdgeId,
      selectedTargetPath: this.selectedTargetPath,
      hiddenEdgeId: this.detachState?.edgeId ?? null,
      onSelectEdge: (edge: EdgeDescriptor) => {
        this.selectedEdgeId = edge.id;
        if (edge.kind === 'loop') {
          this.selectedLoopId = edge.id.replace(/^loop:/, '');
          this.selectedTargetPath = null;
        } else {
          this.selectedLoopId = null;
          this.selectedTargetPath = edge.targetPath;
        }
        this.activeTab = 'properties';
        this.inspectorCollapsed = false;
        this.render();
      },
    });
    if (this.draftPathEl) {
      this.svgEl.appendChild(this.draftPathEl);
    }
  }

  private updateFieldMapping(
    targetPath: string,
    updater: (existing: FieldMapping | undefined) => FieldMapping | null,
    opts?: UpdateOptions,
  ): void {
    const existing = this._mapping.mappings.find(m => m.targetPath === targetPath);
    const updated = updater(existing);
    const nextMappings = this._mapping.mappings.filter(m => m.targetPath !== targetPath);
    if (updated) {
      nextMappings.push(updated);
    }
    this._mapping = { ...this._mapping, mappings: nextMappings };
    this.emitMappingChange();
    if (opts?.keepFocus) {
      this.scheduleRedrawConnections();
    } else {
      this.render();
    }
  }

  private updateLoop(loopId: string, updater: (existing: ArrayLoopMapping) => ArrayLoopMapping | null, opts?: UpdateOptions): void {
    const loops = this._mapping.loops ?? [];
    const existing = loops.find(l => l.id === loopId);
    if (!existing) {
      return;
    }
    const updated = updater(existing);
    const nextLoops = loops.filter(l => l.id !== loopId);
    if (updated) {
      nextLoops.push(updated);
    } else {
      this.selectedLoopId = null;
      this.selectedEdgeId = null;
    }
    this._mapping = { ...this._mapping, loops: nextLoops };
    this.emitMappingChange();
    if (opts?.keepFocus) {
      this.scheduleRedrawConnections();
    } else {
      this.render();
    }
  }

  private linkNodes(sourceNode: SchemaNode, targetNode: SchemaNode, preservedField?: Partial<FieldMapping>): void {
    // Array-to-array link creates or replaces a for-each ArrayLoopMapping
    if (sourceNode.type === 'array' && targetNode.type === 'array') {
      const loops = this._mapping.loops ?? [];
      const existing = loops.find(l => l.targetArrayPath === targetNode.path);
      const loopId = existing?.id ?? `loop_${Date.now()}`;
      const nextLoop: ArrayLoopMapping = {
        id: loopId,
        targetArrayPath: targetNode.path,
        sourceArrayPath: sourceNode.path,
        itemVar: existing?.itemVar ?? nextLoopVarName(loops),
        condition: existing?.condition,
      };
      const nextLoops = loops.filter(l => l.targetArrayPath !== targetNode.path);
      nextLoops.push(nextLoop);
      this._mapping = { ...this._mapping, loops: nextLoops };
      this.selectedLoopId = loopId;
      this.selectedTargetPath = null;
      this.selectedEdgeId = `loop:${loopId}`;
      this.activeTab = 'properties';
      this.inspectorCollapsed = false;
      this.emitMappingChange();
      this.render();
      return;
    }

    // Field-to-field link (appends for N-to-1 if target already has a different source)
    let createdId = `m_${Date.now()}`;
    this.updateFieldMapping(targetNode.path, existing => {
      if (!existing) {
        return {
          id: createdId,
          targetPath: targetNode.path,
          sourcePaths: [sourceNode.path],
          transform: preservedField?.transform,
          expression: preservedField?.expression,
          condition: preservedField?.condition,
        };
      }
      createdId = existing.id;
      if (existing.sourcePaths.includes(sourceNode.path)) {
        return existing;
      }
      const nextSources = [...existing.sourcePaths, sourceNode.path];
      return {
        ...existing,
        sourcePaths: nextSources,
        transform: nextSources.length > 1 && !existing.transform ? { kind: 'concat', params: { separator: ' ' } } : existing.transform,
      };
    });
    this.selectedTargetPath = targetNode.path;
    this.selectedLoopId = null;
    this.selectedEdgeId = `field:${createdId}:${sourceNode.path}`;
    this.activeTab = 'properties';
    this.inspectorCollapsed = false;
    this.render();
  }

  private startDrag(node: SchemaNode, portEl: HTMLElement, ev: PointerEvent): void {
    if (!this.gridEl || !this.svgEl) {
      return;
    }
    ev.preventDefault();
    this.dragSourceNode = node;
    this.detachState = null;
    const gridRect = this.gridEl.getBoundingClientRect();
    const portRect = portEl.getBoundingClientRect();
    this.dragStartX = portRect.left + portRect.width / 2 - gridRect.left;
    this.dragStartY = portRect.top + portRect.height / 2 - gridRect.top;

    this.draftPathEl = document.createElementNS(SVG_NS, 'path');
    this.draftPathEl.setAttribute('class', 'bezier-edge--draft');
    this.draftPathEl.setAttribute('d', buildBezierPath(this.dragStartX, this.dragStartY, this.dragStartX, this.dragStartY));
    this.svgEl.appendChild(this.draftPathEl);

    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onDragEnd);
  }

  /**
   * Detaches an existing link from its target port with the mouse:
   * the link turns green (editable) anchored to its source port; releasing in empty space clears it,
   * while dropping on another target node relinks it there while keeping it selected.
   */
  private startDetachFromTarget(targetNode: SchemaNode, portEl: HTMLElement, ev: PointerEvent): void {
    if (!this.gridEl || !this.svgEl || !this.sourceListEl) {
      return;
    }

    // 1. Check if this target node owns a loop binding
    const loop = (this._mapping.loops ?? []).find(l => l.targetArrayPath === targetNode.path);
    if (loop) {
      const sourceNode = this.findSchemaNode(this._mapping.source.schema, loop.sourceArrayPath);
      if (!sourceNode) {
        return;
      }
      this.beginDetachDrag(
        {
          kind: 'loop',
          edgeId: `loop:${loop.id}`,
          sourceNode,
          sourcePath: loop.sourceArrayPath,
          oldTargetPath: targetNode.path,
          loopId: loop.id,
        },
        portEl,
        ev,
      );
      return;
    }

    // 2. Otherwise detach a connected field mapping (prefer currently selected edge for this target)
    const field = this._mapping.mappings.find(m => m.targetPath === targetNode.path && m.sourcePaths.length > 0);
    if (!field) {
      return;
    }
    let sourcePath = field.sourcePaths[field.sourcePaths.length - 1];
    if (this.selectedEdgeId?.startsWith(`field:${field.id}:`)) {
      const selectedSrc = this.selectedEdgeId.slice(`field:${field.id}:`.length);
      if (field.sourcePaths.includes(selectedSrc)) {
        sourcePath = selectedSrc;
      }
    }
    const sourceNode = this.findSchemaNode(this._mapping.source.schema, sourcePath);
    if (!sourceNode) {
      return;
    }
    this.beginDetachDrag(
      {
        kind: 'field',
        edgeId: `field:${field.id}:${sourcePath}`,
        sourceNode,
        sourcePath,
        oldTargetPath: targetNode.path,
      },
      portEl,
      ev,
    );
  }

  private beginDetachDrag(detach: DetachDragState, targetPortEl: HTMLElement, ev: PointerEvent): void {
    if (!this.gridEl || !this.svgEl || !this.sourceListEl) {
      return;
    }
    const srcHit = findPortElement(this.sourceListEl, 'source', detach.sourcePath);
    if (!srcHit) {
      return;
    }
    ev.preventDefault();

    this.dragSourceNode = detach.sourceNode;
    this.detachState = detach;

    const gridRect = this.gridEl.getBoundingClientRect();
    const srcRect = srcHit.el.getBoundingClientRect();
    const tgtRect = targetPortEl.getBoundingClientRect();
    this.dragStartX = srcRect.left + srcRect.width / 2 - gridRect.left;
    this.dragStartY = srcRect.top + srcRect.height / 2 - gridRect.top;
    const initEndX = tgtRect.left + tgtRect.width / 2 - gridRect.left;
    const initEndY = tgtRect.top + tgtRect.height / 2 - gridRect.top;

    this.draftPathEl = document.createElementNS(SVG_NS, 'path');
    this.draftPathEl.setAttribute('class', 'bezier-edge--draft');
    this.draftPathEl.setAttribute('d', buildBezierPath(this.dragStartX, this.dragStartY, initEndX, initEndY));

    // Redraw static edges with the detached edge hidden, leaving only the green editable draft curve
    this.redrawConnections();

    window.addEventListener('pointermove', this.onDragMove);
    window.addEventListener('pointerup', this.onDragEnd);
  }

  private onDragMove = (ev: PointerEvent): void => {
    if (!this.dragSourceNode || !this.gridEl || !this.draftPathEl) {
      return;
    }
    const gridRect = this.gridEl.getBoundingClientRect();
    const curX = ev.clientX - gridRect.left;
    const curY = ev.clientY - gridRect.top;
    this.draftPathEl.setAttribute('d', buildBezierPath(this.dragStartX, this.dragStartY, curX, curY));

    const hitRow = this.findTargetRowAtPoint(ev.clientX, ev.clientY);
    if (this.activeDropRow && this.activeDropRow !== hitRow) {
      this.activeDropRow.classList.remove('tree-row--drop-active');
    }
    this.activeDropRow = hitRow;
    this.activeDropRow?.classList.add('tree-row--drop-active');
  };

  private onDragEnd = (ev: PointerEvent): void => {
    const srcNode = this.dragSourceNode;
    const detach = this.detachState;
    const hitRow = this.findTargetRowAtPoint(ev.clientX, ev.clientY);
    this.cleanupDragListeners();

    const dropTargetPath = hitRow?.dataset['path'] ?? null;

    if (detach) {
      // Dropped back on the exact same target -> cancel detach and keep it selected
      if (dropTargetPath === detach.oldTargetPath) {
        if (detach.kind === 'loop' && detach.loopId) {
          this.selectedLoopId = detach.loopId;
          this.selectedTargetPath = null;
        } else {
          this.selectedTargetPath = detach.oldTargetPath;
          this.selectedLoopId = null;
        }
        this.selectedEdgeId = detach.edgeId;
        this.render();
        return;
      }

      // Dropped in empty space -> unlink (clear mapping / remove source / remove loop)
      if (!dropTargetPath) {
        if (detach.kind === 'loop' && detach.loopId) {
          this.updateLoop(detach.loopId, () => null);
        } else {
          this.selectedEdgeId = null;
          this.updateFieldMapping(detach.oldTargetPath, cur => {
            if (!cur) {
              return null;
            }
            const nextSources = cur.sourcePaths.filter(sp => sp !== detach.sourcePath);
            if (nextSources.length === 0 && !cur.expression?.trim()) {
              return null;
            }
            return { ...cur, sourcePaths: nextSources };
          });
        }
        return;
      }

      // Dropped on a DIFFERENT target node -> move link and keep the new link selected
      const newTargetNode = this.findSchemaNode(this._mapping.target.schema, dropTargetPath);
      if (!newTargetNode) {
        this.render();
        return;
      }

      if (detach.kind === 'loop' && detach.loopId) {
        if (newTargetNode.type === 'array') {
          this.updateLoop(detach.loopId, cur => ({ ...cur, targetArrayPath: newTargetNode.path }));
          this.selectedLoopId = detach.loopId;
          this.selectedTargetPath = null;
          this.selectedEdgeId = `loop:${detach.loopId}`;
          this.render();
        } else {
          // Released array loop on non-array target -> remove old loop
          this.updateLoop(detach.loopId, () => null);
        }
        return;
      }

      // Move field link from oldTargetPath -> newTargetNode.path
      const oldField = this._mapping.mappings.find(m => m.targetPath === detach.oldTargetPath);
      const isSingleSourceMove = oldField && oldField.sourcePaths.length === 1;
      const preserved: Partial<FieldMapping> | undefined = isSingleSourceMove
        ? { transform: oldField.transform, expression: oldField.expression, condition: oldField.condition }
        : undefined;

      // Remove from old target first (without re-rendering prematurely)
      const remaining = this._mapping.mappings.filter(m => m.targetPath !== detach.oldTargetPath);
      if (oldField && !isSingleSourceMove) {
        remaining.push({ ...oldField, sourcePaths: oldField.sourcePaths.filter(sp => sp !== detach.sourcePath) });
      }
      this._mapping = { ...this._mapping, mappings: remaining };
      this.linkNodes(detach.sourceNode, newTargetNode, preserved);
      return;
    }

    if (srcNode && dropTargetPath) {
      const targetNode = this.findSchemaNode(this._mapping.target.schema, dropTargetPath);
      if (targetNode) {
        this.linkNodes(srcNode, targetNode);
      }
    }
  };

  private cleanupDragListeners(): void {
    window.removeEventListener('pointermove', this.onDragMove);
    window.removeEventListener('pointerup', this.onDragEnd);
    this.activeDropRow?.classList.remove('tree-row--drop-active');
    this.activeDropRow = null;
    this.draftPathEl?.remove();
    this.draftPathEl = null;
    this.dragSourceNode = null;
    this.detachState = null;
  }

  private findTargetRowAtPoint(clientX: number, clientY: number): HTMLElement | null {
    if (!this.targetListEl) {
      return null;
    }
    const rows = this.targetListEl.querySelectorAll<HTMLElement>('.tree-row[data-side="target"]');
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      if (clientX >= r.left - 18 && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return row;
      }
    }
    return null;
  }

  private findSchemaNode(node: SchemaNode, path: string): SchemaNode | undefined {
    if (node.path === path) {
      return node;
    }
    for (const child of node.children ?? []) {
      const found = this.findSchemaNode(child, path);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  private async runPreview(): Promise<void> {
    if (!this._previewHandler) {
      this.previewResult = {
        output: null,
        executionTimeMs: 0,
        error: 'No previewHandler configured on <assimbly-data-mapper>.',
      };
      this.renderInspectorOnly();
      return;
    }

    const payload =
      this._sampleInput.trim() !== ''
        ? this._sampleInput
        : generateSampleFromSchema(this._mapping.source.schema, this._mapping.source.mimeType);
    if (this._sampleInput.trim() === '') {
      this._sampleInput = payload;
      this.emitSampleChange();
    }

    this.previewRunning = true;
    this.renderInspectorOnly();
    try {
      const script = generateDataSonnet(this._mapping);
      this.previewResult = await this._previewHandler({
        script,
        payload,
        inputMimeType: this._mapping.source.mimeType,
        outputMimeType: this._mapping.target.mimeType,
      });
    } catch (err) {
      this.previewResult = {
        output: null,
        executionTimeMs: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      this.previewRunning = false;
      this.renderInspectorOnly();
    }
  }

  private renderInspectorOnly(): void {
    const body = this.shadow.querySelector<HTMLElement>('.inspector__body');
    if (!body || this.inspectorCollapsed) {
      return;
    }
    renderInspectorContent({
      container: body,
      mapping: this._mapping,
      activeTab: this.activeTab,
      selectedTargetPath: this.selectedTargetPath,
      selectedLoopId: this.selectedLoopId,
      sampleInput: this._sampleInput,
      previewRunning: this.previewRunning,
      previewResult: this.previewResult,
      readOnly: this._readOnly,
      onUpdateFieldMapping: (tp, updater, opts) => this.updateFieldMapping(tp, updater, opts),
      onUpdateLoop: (id, updater, opts) => this.updateLoop(id, updater, opts),
      onSampleInputChange: val => {
        this._sampleInput = val;
        this.emitSampleChange();
      },
      onRunPreview: () => void this.runPreview(),
      onRequestEject: () => {
        this.ejectConfirmOpen = true;
        this.render();
      },
      onCopyScript: script => {
        void navigator.clipboard?.writeText(script);
        this.copyFeedback = true;
        this.render();
        setTimeout(() => {
          this.copyFeedback = false;
          this.render();
        }, 1500);
      },
    });
  }

  private render(): void {
    this.shadow.innerHTML = '';

    const styleEl = document.createElement('style');
    styleEl.textContent = MAPPER_STYLES;
    this.shadow.appendChild(styleEl);

    const shell = document.createElement('div');
    shell.className = 'mapper-shell';

    // Top mini-toolbar
    const bar = document.createElement('div');
    bar.className = 'mapper-bar';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'mapper-bar__group';

    const formatPill = document.createElement('span');
    formatPill.className = 'mapper-pill';
    formatPill.textContent = `${shortMimeBadge(this._mapping.source.mimeType)} → ${shortMimeBadge(this._mapping.target.mimeType)}`;
    leftGroup.appendChild(formatPill);

    const modePill = document.createElement('span');
    modePill.className = this._mapping.mode === 'code' ? 'mapper-pill mapper-pill--code' : 'mapper-pill mapper-pill--ok';
    modePill.textContent = this._mapping.mode === 'code' ? 'Code Mode (Ejected)' : 'Visual Mode';
    leftGroup.appendChild(modePill);

    const issues = validateMapping(this._mapping);
    const errorCount = issues.filter(i => i.severity === 'error').length;
    if (errorCount > 0) {
      const warnPill = document.createElement('span');
      warnPill.className = 'mapper-pill mapper-pill--warn';
      warnPill.textContent = `${errorCount} validation ${errorCount === 1 ? 'issue' : 'issues'}`;
      warnPill.title = issues.map(i => i.message).join('\n');
      leftGroup.appendChild(warnPill);
    } else if (this._mapping.mode === 'visual') {
      const countPill = document.createElement('span');
      countPill.className = 'mapper-pill';
      const loopCount = this._mapping.loops?.length ?? 0;
      countPill.textContent = `${this._mapping.mappings.length} fields${loopCount ? `, ${loopCount} loops` : ''}`;
      leftGroup.appendChild(countPill);
    }

    const rightGroup = document.createElement('div');
    rightGroup.className = 'mapper-bar__group';

    if (this.copyFeedback) {
      const copied = document.createElement('span');
      copied.className = 'mapper-pill mapper-pill--ok';
      copied.textContent = 'Copied .ds';
      rightGroup.appendChild(copied);
    }

    const runQuickBtn = document.createElement('button');
    runQuickBtn.type = 'button';
    runQuickBtn.className = 'm-btn m-btn--primary m-btn--sm';
    runQuickBtn.textContent = this.previewRunning ? 'Running…' : '▶ Run Preview';
    runQuickBtn.disabled = this.previewRunning;
    runQuickBtn.addEventListener('click', () => {
      this.activeTab = 'preview';
      this.inspectorCollapsed = false;
      this.render();
      void this.runPreview();
    });
    rightGroup.appendChild(runQuickBtn);

    if (this._mapping.mode === 'visual' && !this._readOnly) {
      const ejectBtn = document.createElement('button');
      ejectBtn.type = 'button';
      ejectBtn.className = 'm-btn m-btn--danger m-btn--sm';
      ejectBtn.textContent = 'Eject to Code';
      ejectBtn.title = 'Switch one-way from visual canvas to raw DataSonnet (.ds) code editor';
      ejectBtn.addEventListener('click', () => {
        this.ejectConfirmOpen = true;
        this.render();
      });
      rightGroup.appendChild(ejectBtn);
    }

    bar.appendChild(leftGroup);
    bar.appendChild(rightGroup);
    shell.appendChild(bar);

    // Main workspace
    const main = document.createElement('div');
    main.className = 'mapper-main';

    if (this._mapping.mode === 'code') {
      this.gridEl = null;
      this.sourceListEl = null;
      this.targetListEl = null;
      this.svgEl = null;

      const banner = document.createElement('div');
      banner.className = 'code-mode-banner';
      banner.innerHTML =
        '<span><strong>Code Mode</strong> — The visual canvas is locked. You are editing the DataSonnet (<code>.ds</code>) script directly.</span>';
      main.appendChild(banner);

      const slot = document.createElement('slot');
      slot.name = 'code-editor';
      const builtIn = createBuiltInCodeEditor(this._mapping.rawScript ?? '', this._readOnly, nextVal => {
        this._mapping = { ...this._mapping, rawScript: nextVal };
        this.emitMappingChange();
      });
      slot.appendChild(builtIn.container);
      main.appendChild(slot);
    } else {
      const grid = document.createElement('div');
      grid.className = 'mapper-canvas-grid';
      this.gridEl = grid;

      // Connected paths set
      const connectedSources = new Set<string>();
      const connectedTargets = new Set<string>();
      const loopSources = new Set<string>();
      const loopTargets = new Set<string>();
      const mappedSummaryByTarget = new Map<string, string>();

      for (const l of this._mapping.loops ?? []) {
        loopSources.add(l.sourceArrayPath);
        loopTargets.add(l.targetArrayPath);
        connectedSources.add(l.sourceArrayPath);
        connectedTargets.add(l.targetArrayPath);
        mappedSummaryByTarget.set(l.targetArrayPath, `for ${l.itemVar}`);
      }

      for (const m of this._mapping.mappings) {
        connectedTargets.add(m.targetPath);
        for (const sp of m.sourcePaths) {
          connectedSources.add(sp);
        }
        if (m.expression?.trim()) {
          mappedSummaryByTarget.set(m.targetPath, 'fx');
        } else if (m.transform) {
          mappedSummaryByTarget.set(m.targetPath, m.transform.kind);
        } else if (m.sourcePaths.length > 1) {
          mappedSummaryByTarget.set(m.targetPath, `${m.sourcePaths.length} fields`);
        }
      }

      // Source pane
      const sourcePane = this.buildTreePane('source', connectedSources, loopSources);
      this.sourceListEl = sourcePane.listEl;

      // Middle SVG stage
      const stage = document.createElement('div');
      stage.className = 'bezier-stage';

      // Target pane
      const targetPane = this.buildTreePane('target', connectedTargets, loopTargets, mappedSummaryByTarget);
      this.targetListEl = targetPane.listEl;

      // Full-grid SVG overlay spanning ports across all 3 columns
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'bezier-svg');
      this.svgEl = svg;

      grid.appendChild(sourcePane.paneEl);
      grid.appendChild(stage);
      grid.appendChild(targetPane.paneEl);
      grid.appendChild(svg);
      main.appendChild(grid);

      this.sourceListEl.addEventListener('scroll', () => this.scheduleRedrawConnections());
      this.targetListEl.addEventListener('scroll', () => this.scheduleRedrawConnections());
      this.scheduleRedrawConnections();
    }

    shell.appendChild(main);

    // Bottom Inspector Drawer
    const inspector = document.createElement('div');
    inspector.className = this.inspectorCollapsed ? 'inspector inspector--collapsed' : 'inspector';

    const tabBar = document.createElement('div');
    tabBar.className = 'inspector__tabs';

    const tabList = document.createElement('div');
    tabList.className = 'inspector__tab-list';
    const tabs: { id: InspectorTab; label: string }[] = [
      { id: 'properties', label: 'Link Editor' },
      { id: 'preview', label: 'Live Preview' },
      { id: 'script', label: 'Compiled .ds' },
    ];
    for (const t of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = this.activeTab === t.id && !this.inspectorCollapsed ? 'inspector__tab inspector__tab--active' : 'inspector__tab';
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this.activeTab = t.id;
        this.inspectorCollapsed = false;
        this.render();
      });
      tabList.appendChild(btn);
    }

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'm-btn m-btn--sm';
    collapseBtn.textContent = this.inspectorCollapsed ? '▲ Expand' : '▼ Collapse';
    collapseBtn.addEventListener('click', () => {
      this.inspectorCollapsed = !this.inspectorCollapsed;
      this.render();
    });

    tabBar.appendChild(tabList);
    tabBar.appendChild(collapseBtn);
    inspector.appendChild(tabBar);

    if (!this.inspectorCollapsed) {
      const body = document.createElement('div');
      body.className = 'inspector__body';
      inspector.appendChild(body);
    }

    shell.appendChild(inspector);
    this.shadow.appendChild(shell);

    this.renderInspectorOnly();

    // Schema modal overlay
    if (this.modalSide) {
      const side = this.modalSide;
      const modal = renderSchemaModal(
        side,
        side === 'source' ? this._mapping.source.mimeType : this._mapping.target.mimeType,
        res => {
          if (side === 'source') {
            this._mapping = { ...this._mapping, source: { mimeType: res.mimeType, schema: res.schema } };
            if (res.rawSample) {
              this._sampleInput = res.rawSample;
              this.emitSampleChange();
            }
          } else {
            this._mapping = { ...this._mapping, target: { mimeType: res.mimeType, schema: res.schema } };
          }
          this.modalSide = null;
          this.emitMappingChange();
          this.render();
        },
        () => {
          this.modalSide = null;
          this.render();
        },
      );
      this.shadow.appendChild(modal);
    }

    // One-way Eject confirmation modal
    if (this.ejectConfirmOpen) {
      this.shadow.appendChild(this.renderEjectConfirmModal());
    }
  }

  private buildTreePane(
    side: 'source' | 'target',
    connectedPaths: Set<string>,
    loopPaths: Set<string>,
    mappedSummaryByTarget?: Map<string, string>,
  ): { paneEl: HTMLElement; listEl: HTMLElement } {
    const paneEl = document.createElement('div');
    paneEl.className = side === 'target' ? 'tree-pane tree-pane--target' : 'tree-pane';

    const header = document.createElement('div');
    header.className = 'tree-pane__header';

    const title = document.createElement('div');
    title.className = 'tree-pane__title';
    const mime = side === 'source' ? this._mapping.source.mimeType : this._mapping.target.mimeType;
    title.innerHTML = `<span>${side === 'source' ? 'Source' : 'Target'}</span><span class="mapper-pill">${shortMimeBadge(mime)}</span>`;
    header.appendChild(title);

    if (!this._readOnly) {
      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = 'm-btn m-btn--sm';
      loadBtn.textContent = 'Load sample';
      loadBtn.dataset['action'] = `load-${side}`;
      loadBtn.addEventListener('click', () => {
        this.modalSide = side;
        this.render();
      });
      header.appendChild(loadBtn);
    }

    const searchWrap = document.createElement('div');
    searchWrap.className = 'tree-pane__search';
    const searchInput = document.createElement('input');
    searchInput.className = 'm-input';
    searchInput.type = 'search';
    searchInput.placeholder = `Filter ${side} fields...`;
    searchInput.value = side === 'source' ? this.sourceSearch : this.targetSearch;
    searchInput.addEventListener('input', () => {
      if (side === 'source') {
        this.sourceSearch = searchInput.value;
      } else {
        this.targetSearch = searchInput.value;
      }
      renderSchemaTree(listEl, treeOpts);
      this.scheduleRedrawConnections();
    });
    searchWrap.appendChild(searchInput);

    const listEl = document.createElement('div');
    listEl.className = 'tree-pane__list';

    const collapsedSet = side === 'source' ? this.sourceCollapsed : this.targetCollapsed;
    const treeOpts = {
      side,
      root: side === 'source' ? this._mapping.source.schema : this._mapping.target.schema,
      collapsedPaths: collapsedSet,
      selectedPath: side === 'target' ? this.selectedTargetPath : null,
      connectedPaths,
      loopPaths,
      mappedSummaryByTarget,
      searchFilter: side === 'source' ? this.sourceSearch : this.targetSearch,
      readOnly: this._readOnly,
      onToggleCollapse: (path: string) => {
        if (collapsedSet.has(path)) {
          collapsedSet.delete(path);
        } else {
          collapsedSet.add(path);
        }
        renderSchemaTree(listEl, treeOpts);
        this.scheduleRedrawConnections();
      },
      onSelectNode: (node: SchemaNode) => {
        if (side === 'target') {
          const loop = (this._mapping.loops ?? []).find(l => l.targetArrayPath === node.path);
          if (loop) {
            this.selectedLoopId = loop.id;
            this.selectedTargetPath = null;
            this.selectedEdgeId = `loop:${loop.id}`;
          } else {
            this.selectedLoopId = null;
            this.selectedTargetPath = node.path;
            this.selectedEdgeId = null;
          }
          this.activeTab = 'properties';
          this.inspectorCollapsed = false;
          this.render();
        }
      },
      onStartDrag: (node: SchemaNode, portEl: HTMLElement, ev: PointerEvent) => {
        this.startDrag(node, portEl, ev);
      },
      onDetachTarget: (node: SchemaNode, portEl: HTMLElement, ev: PointerEvent) => {
        this.startDetachFromTarget(node, portEl, ev);
      },
    };

    renderSchemaTree(listEl, treeOpts);

    paneEl.appendChild(header);
    paneEl.appendChild(searchWrap);
    paneEl.appendChild(listEl);
    return { paneEl, listEl };
  }

  private renderEjectConfirmModal(): HTMLElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';

    const card = document.createElement('div');
    card.className = 'modal-card';
    card.style.width = 'min(440px, 100%)';

    card.innerHTML = `
      <div class="modal-card__head"><span>Eject to Raw DataSonnet Code?</span></div>
      <div class="modal-card__body">
        <p style="margin:0;">This is a <strong>one-way</strong> operation. The current compiled DataSonnet (<code>.ds</code>) script will be opened in the code editor and the drag-and-drop visual canvas will be locked for this mapping.</p>
      </div>
    `;

    const foot = document.createElement('div');
    foot.className = 'modal-card__foot';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'm-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      this.ejectConfirmOpen = false;
      this.render();
    });

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'm-btn m-btn--danger';
    confirmBtn.textContent = 'Eject to Code';
    confirmBtn.dataset['action'] = 'confirm-eject';
    confirmBtn.addEventListener('click', () => this.ejectToCode());

    foot.appendChild(cancelBtn);
    foot.appendChild(confirmBtn);
    card.appendChild(foot);
    backdrop.appendChild(card);
    return backdrop;
  }
}

/** Idempotently registers the <assimbly-data-mapper> custom element. */
export function registerAssimblyDataMapper(): void {
  if (typeof customElements !== 'undefined' && !customElements.get(ASSIMBLY_DATA_MAPPER_TAG)) {
    customElements.define(ASSIMBLY_DATA_MAPPER_TAG, AssimblyDataMapperElement);
  }
}
