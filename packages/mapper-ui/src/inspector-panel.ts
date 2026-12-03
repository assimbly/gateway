import {
  ArrayLoopMapping,
  FieldMapping,
  findNodeByPath,
  flattenSchemaNodes,
  generateDataSonnet,
  generateSampleFromSchema,
  MappingDefinition,
  PreviewResponse,
  SchemaNode,
  TRANSFORM_CATALOG,
  TransformKind,
} from '@assimbly/mapper-core';

export type InspectorTab = 'properties' | 'preview' | 'script';

export interface UpdateOptions {
  /** Keep DOM focus inside the Link Editor instead of rebuilding the whole shadow tree. */
  keepFocus?: boolean;
}

export interface InspectorRenderContext {
  container: HTMLElement;
  mapping: MappingDefinition;
  activeTab: InspectorTab;
  selectedTargetPath: string | null;
  selectedLoopId: string | null;
  sampleInput: string;
  previewRunning: boolean;
  previewResult: PreviewResponse | null;
  readOnly: boolean;
  onUpdateFieldMapping: (
    targetPath: string,
    updater: (existing: FieldMapping | undefined) => FieldMapping | null,
    opts?: UpdateOptions,
  ) => void;
  onUpdateLoop: (loopId: string, updater: (existing: ArrayLoopMapping) => ArrayLoopMapping | null, opts?: UpdateOptions) => void;
  onSampleInputChange: (value: string) => void;
  onRunPreview: () => void;
  onRequestEject: () => void;
  onCopyScript: (script: string) => void;
}

function shortFormatLabel(mimeType: string): string {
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

function nodeTypeTag(node: SchemaNode | undefined): string {
  if (!node) {
    return 'any';
  }
  if (node.kind === 'attribute') {
    return '@';
  }
  switch (node.type) {
    case 'array':
      return '[]';
    case 'object':
      return '{}';
    case 'number':
      return '123';
    case 'boolean':
      return 'bool';
    case 'string':
      return 'str';
    default:
      return 'any';
  }
}

function createFlowArrow(): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'link-arrow';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.innerHTML =
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M3 10H16M16 10L11.5 5.5M16 10L11.5 14.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return wrap;
}

function createStageCard(
  variant: 'input' | 'transform' | 'loop' | 'output',
  label: string,
  badgeText?: string,
): { card: HTMLElement; body: HTMLElement; badgeEl: HTMLElement | null } {
  const card = document.createElement('section');
  card.className = `link-stage link-stage--${variant}`;

  const head = document.createElement('div');
  head.className = 'link-stage__head';

  const tag = document.createElement('span');
  tag.className = 'link-stage__tag';
  const dot = document.createElement('span');
  dot.className = `link-stage__dot link-stage__dot--${variant}`;
  tag.appendChild(dot);
  tag.appendChild(document.createTextNode(label));
  head.appendChild(tag);

  let badgeEl: HTMLElement | null = null;
  if (badgeText !== undefined) {
    badgeEl = document.createElement('span');
    badgeEl.className = 'mapper-pill';
    badgeEl.textContent = badgeText;
    head.appendChild(badgeEl);
  }

  const body = document.createElement('div');
  body.className = 'link-stage__body';

  card.appendChild(head);
  card.appendChild(body);
  return { card, body, badgeEl };
}

function renderLoopEditor(ctx: InspectorRenderContext, loop: ArrayLoopMapping): void {
  const { container, mapping, readOnly } = ctx;
  const pipeline = document.createElement('div');
  pipeline.className = 'link-pipeline';

  // Left: Input array
  const inputStage = createStageCard('input', 'Input Array', shortFormatLabel(mapping.source.mimeType));
  const srcCard = document.createElement('div');
  srcCard.className = 'link-node-card link-node-card--input';
  srcCard.innerHTML = `<span class="tree-row__kind tree-row__kind--arr">[]</span><span class="link-node-card__path" title="${loop.sourceArrayPath}">${loop.sourceArrayPath}</span>`;
  inputStage.body.appendChild(srcCard);

  // Middle: Loop configuration
  const loopStage = createStageCard('loop', 'For-Each Loop', 'iterate');
  const row = document.createElement('div');
  row.className = 'link-transform-row';

  const varGroup = document.createElement('div');
  varGroup.className = 'field-group';
  varGroup.innerHTML = '<label class="field-label">Item Variable</label>';
  const varInput = document.createElement('input');
  varInput.className = 'm-input m-input--expr';
  varInput.value = loop.itemVar;
  varInput.disabled = readOnly;
  varInput.addEventListener('input', () => {
    const cleaned = varInput.value.trim().replace(/[^A-Za-z0-9_]/g, '') || 'item';
    ctx.onUpdateLoop(loop.id, existing => ({ ...existing, itemVar: cleaned }), { keepFocus: true });
  });
  varGroup.appendChild(varInput);

  const condGroup = document.createElement('div');
  condGroup.className = 'field-group';
  condGroup.innerHTML = '<label class="field-label">Filter Condition (optional)</label>';
  const condInput = document.createElement('input');
  condInput.className = 'm-input m-input--expr';
  condInput.placeholder = `e.g. ${loop.itemVar}.qty > 0`;
  condInput.value = loop.condition ?? '';
  condInput.disabled = readOnly;
  condInput.addEventListener('input', () => {
    const val = condInput.value.trim();
    ctx.onUpdateLoop(loop.id, existing => ({ ...existing, condition: val || undefined }), { keepFocus: true });
  });
  condGroup.appendChild(condInput);

  row.appendChild(varGroup);
  row.appendChild(condGroup);
  loopStage.body.appendChild(row);

  // Right: Output array
  const outputStage = createStageCard('output', 'Output Array', shortFormatLabel(mapping.target.mimeType));
  const tgtCard = document.createElement('div');
  tgtCard.className = 'link-node-card link-node-card--output';
  tgtCard.innerHTML = `<span class="tree-row__kind tree-row__kind--arr">[]</span><span class="link-node-card__path" title="${loop.targetArrayPath}">${loop.targetArrayPath}</span>`;
  outputStage.body.appendChild(tgtCard);

  if (!readOnly) {
    const footer = document.createElement('div');
    footer.className = 'link-stage__footer';
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'm-btn m-btn--sm m-btn--danger';
    rmBtn.innerHTML = 'Unlink Loop <span class="kbd-hint">Del</span>';
    rmBtn.addEventListener('click', () => ctx.onUpdateLoop(loop.id, () => null));
    footer.appendChild(rmBtn);
    outputStage.body.appendChild(footer);
  }

  pipeline.appendChild(inputStage.card);
  pipeline.appendChild(createFlowArrow());
  pipeline.appendChild(loopStage.card);
  pipeline.appendChild(createFlowArrow());
  pipeline.appendChild(outputStage.card);
  container.appendChild(pipeline);
}

function renderLinkEditorTab(ctx: InspectorRenderContext): void {
  const { container, mapping, selectedTargetPath, selectedLoopId, readOnly } = ctx;

  if (mapping.mode === 'code') {
    container.innerHTML =
      '<div class="link-empty">This mapping is in <strong>Code</strong> mode. Edit the raw DataSonnet script above and test it in the <strong>Live Preview</strong> tab.</div>';
    return;
  }

  if (selectedLoopId) {
    const loop = (mapping.loops ?? []).find(l => l.id === selectedLoopId);
    if (loop) {
      renderLoopEditor(ctx, loop);
      return;
    }
  }

  if (!selectedTargetPath) {
    container.innerHTML =
      '<div class="link-empty">Select a link or target field above to edit <strong>Input → Transform / Expression → Output</strong>. Press <span class="kbd-hint">Del</span> or drag a connected target port away to unlink.</div>';
    return;
  }

  const existing = mapping.mappings.find(m => m.targetPath === selectedTargetPath);
  const targetNode = findNodeByPath(mapping.target.schema, selectedTargetPath);
  const pipeline = document.createElement('div');
  pipeline.className = 'link-pipeline';

  // -------------------------------------------------------------------------
  // STAGE 1 (LEFT): INPUT (Source fields)
  // -------------------------------------------------------------------------
  const inputStage = createStageCard('input', 'Input', shortFormatLabel(mapping.source.mimeType));
  const sources = existing?.sourcePaths ?? [];

  if (sources.length === 0) {
    const emptyHint = document.createElement('div');
    emptyHint.className = 'muted';
    emptyHint.style.fontSize = '12px';
    emptyHint.textContent = 'No input linked. Link a source field or write a DataSonnet expression in the middle panel.';
    inputStage.body.appendChild(emptyHint);
  } else {
    for (const sp of sources) {
      const srcNode = findNodeByPath(mapping.source.schema, sp);
      const card = document.createElement('div');
      card.className = 'link-node-card link-node-card--input';

      const kind = document.createElement('span');
      kind.className = 'tree-row__kind';
      kind.textContent = nodeTypeTag(srcNode);
      card.appendChild(kind);

      const pathSpan = document.createElement('span');
      pathSpan.className = 'link-node-card__path';
      pathSpan.textContent = sp;
      pathSpan.title = sp;
      card.appendChild(pathSpan);

      if (!readOnly) {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'source-chip__rm';
        rm.textContent = '×';
        rm.title = `Unlink ${sp}`;
        rm.setAttribute('aria-label', `Unlink ${sp}`);
        rm.addEventListener('click', () => {
          ctx.onUpdateFieldMapping(selectedTargetPath, cur => {
            if (!cur) {
              return null;
            }
            const nextSources = cur.sourcePaths.filter(p => p !== sp);
            if (nextSources.length === 0 && !cur.expression?.trim()) {
              return null;
            }
            return { ...cur, sourcePaths: nextSources };
          });
        });
        card.appendChild(rm);
      }
      inputStage.body.appendChild(card);
    }
  }

  if (!readOnly) {
    const footer = document.createElement('div');
    footer.className = 'link-stage__footer';
    const addSelect = document.createElement('select');
    addSelect.className = 'm-select';
    addSelect.setAttribute('aria-label', 'Add input source field');
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = sources.length > 0 ? '+ Add input field (N→1)...' : '+ Link input field...';
    addSelect.appendChild(placeholder);

    const allSourceLeaves = flattenSchemaNodes(mapping.source.schema).filter(n => n.path && n.type !== 'object' && n.type !== 'array');
    for (const node of allSourceLeaves) {
      if (sources.includes(node.path)) {
        continue;
      }
      const opt = document.createElement('option');
      opt.value = node.path;
      opt.textContent = node.path;
      addSelect.appendChild(opt);
    }
    addSelect.addEventListener('change', () => {
      const chosen = addSelect.value;
      if (!chosen) {
        return;
      }
      ctx.onUpdateFieldMapping(selectedTargetPath, cur => {
        if (!cur) {
          return { id: `m_${Date.now()}`, targetPath: selectedTargetPath, sourcePaths: [chosen] };
        }
        const nextSources = [...cur.sourcePaths, chosen];
        return {
          ...cur,
          sourcePaths: nextSources,
          transform: nextSources.length > 1 && !cur.transform ? { kind: 'concat', params: { separator: ' ' } } : cur.transform,
        };
      });
    });
    footer.appendChild(addSelect);
    inputStage.body.appendChild(footer);
  }

  // -------------------------------------------------------------------------
  // STAGE 2 (MIDDLE): TRANSFORM / EXPRESSION
  // -------------------------------------------------------------------------
  const modeLabel = existing?.expression?.trim()
    ? 'Custom Expression'
    : existing?.transform
      ? existing.transform.kind
      : sources.length > 0
        ? 'Direct'
        : 'Unmapped';
  const transformStage = createStageCard('transform', 'Transform / Expression', modeLabel);

  // Built-in function + params row
  const fnRow = document.createElement('div');
  fnRow.className = 'link-transform-row';

  const fnGroup = document.createElement('div');
  fnGroup.className = 'field-group';
  fnGroup.innerHTML = '<label class="field-label">Function</label>';
  const transformSelect = document.createElement('select');
  transformSelect.className = 'm-select';
  transformSelect.disabled = readOnly;
  const noneOpt = document.createElement('option');
  noneOpt.value = '';
  noneOpt.textContent = 'Direct copy (auto coercion)';
  transformSelect.appendChild(noneOpt);
  for (const meta of TRANSFORM_CATALOG) {
    const opt = document.createElement('option');
    opt.value = meta.kind;
    opt.textContent = meta.label;
    if (existing?.transform?.kind === meta.kind) {
      opt.selected = true;
    }
    transformSelect.appendChild(opt);
  }
  transformSelect.addEventListener('change', () => {
    const kind = transformSelect.value as TransformKind | '';
    ctx.onUpdateFieldMapping(selectedTargetPath, cur => {
      const base: FieldMapping = cur ?? { id: `m_${Date.now()}`, targetPath: selectedTargetPath, sourcePaths: [] };
      if (!kind) {
        return { ...base, transform: undefined };
      }
      const meta = TRANSFORM_CATALOG.find(t => t.kind === kind);
      const defaults: Record<string, string> = {};
      for (const p of meta?.params ?? []) {
        defaults[p.key] = p.defaultValue;
      }
      return { ...base, transform: { kind, params: defaults } };
    });
  });
  fnGroup.appendChild(transformSelect);
  fnRow.appendChild(fnGroup);

  if (existing?.transform) {
    const meta = TRANSFORM_CATALOG.find(t => t.kind === existing.transform!.kind);
    for (const param of meta?.params ?? []) {
      const pGroup = document.createElement('div');
      pGroup.className = 'field-group';
      const pLabel = document.createElement('label');
      pLabel.className = 'field-label';
      pLabel.textContent = param.label;
      pGroup.appendChild(pLabel);

      if (param.options?.length) {
        const sel = document.createElement('select');
        sel.className = 'm-select';
        sel.disabled = readOnly;
        for (const optVal of param.options) {
          const o = document.createElement('option');
          o.value = optVal;
          o.textContent = optVal;
          if (String(existing.transform.params?.[param.key] ?? param.defaultValue) === optVal) {
            o.selected = true;
          }
          sel.appendChild(o);
        }
        sel.addEventListener('change', () => {
          ctx.onUpdateFieldMapping(
            selectedTargetPath,
            cur => {
              if (!cur?.transform) {
                return cur ?? null;
              }
              return {
                ...cur,
                transform: { ...cur.transform, params: { ...(cur.transform.params ?? {}), [param.key]: sel.value } },
              };
            },
            { keepFocus: true },
          );
        });
        pGroup.appendChild(sel);
      } else {
        const inp = document.createElement('input');
        inp.className = 'm-input';
        inp.placeholder = param.placeholder;
        inp.value = String(existing.transform.params?.[param.key] ?? param.defaultValue);
        inp.disabled = readOnly;
        inp.addEventListener('input', () => {
          ctx.onUpdateFieldMapping(
            selectedTargetPath,
            cur => {
              if (!cur?.transform) {
                return cur ?? null;
              }
              return {
                ...cur,
                transform: { ...cur.transform, params: { ...(cur.transform.params ?? {}), [param.key]: inp.value } },
              };
            },
            { keepFocus: true },
          );
        });
        pGroup.appendChild(inp);
      }
      fnRow.appendChild(pGroup);
    }
  }
  transformStage.body.appendChild(fnRow);

  // Inline DataSonnet Expression (clear focused cursor, non-destructive live updates)
  const exprGroup = document.createElement('div');
  exprGroup.className = 'field-group';
  exprGroup.innerHTML = '<label class="field-label">Inline DataSonnet Expression (optional override)</label>';
  const exprInput = document.createElement('input');
  exprInput.type = 'text';
  exprInput.className = 'm-input m-input--expr';
  exprInput.spellcheck = false;
  exprInput.placeholder = 'e.g. std.asciiUpper(payload.Order["@id"])';
  exprInput.value = existing?.expression ?? '';
  exprInput.disabled = readOnly;
  exprInput.dataset['field'] = 'inline-expression';
  exprInput.addEventListener('input', () => {
    const val = exprInput.value;
    const trimmed = val.trim();
    if (transformStage.badgeEl) {
      transformStage.badgeEl.textContent = trimmed ? 'Custom Expression' : existing?.transform ? existing.transform.kind : 'Direct';
    }
    ctx.onUpdateFieldMapping(
      selectedTargetPath,
      cur => {
        if (!cur) {
          if (!trimmed) {
            return null;
          }
          return { id: `m_${Date.now()}`, targetPath: selectedTargetPath, sourcePaths: [], expression: val };
        }
        if (!trimmed && cur.sourcePaths.length === 0) {
          return null;
        }
        return { ...cur, expression: trimmed ? val : undefined };
      },
      { keepFocus: true },
    );
  });
  exprGroup.appendChild(exprInput);
  transformStage.body.appendChild(exprGroup);

  // Guard Condition
  const condGroup = document.createElement('div');
  condGroup.className = 'field-group';
  condGroup.innerHTML = '<label class="field-label">Guard Condition (omit output when false)</label>';
  const condInput = document.createElement('input');
  condInput.type = 'text';
  condInput.className = 'm-input m-input--expr';
  condInput.spellcheck = false;
  condInput.placeholder = 'e.g. payload.total > 0';
  condInput.value = existing?.condition ?? '';
  condInput.disabled = readOnly;
  condInput.addEventListener('input', () => {
    const val = condInput.value.trim();
    ctx.onUpdateFieldMapping(
      selectedTargetPath,
      cur => {
        if (!cur) {
          return null;
        }
        return { ...cur, condition: val || undefined };
      },
      { keepFocus: true },
    );
  });
  condGroup.appendChild(condInput);
  transformStage.body.appendChild(condGroup);

  // -------------------------------------------------------------------------
  // STAGE 3 (RIGHT): OUTPUT (Target field)
  // -------------------------------------------------------------------------
  const outputStage = createStageCard('output', 'Output', shortFormatLabel(mapping.target.mimeType));
  const tgtCard = document.createElement('div');
  tgtCard.className = 'link-node-card link-node-card--output';

  const tgtKind = document.createElement('span');
  tgtKind.className = 'tree-row__kind';
  tgtKind.textContent = nodeTypeTag(targetNode);
  tgtCard.appendChild(tgtKind);

  const tgtPathSpan = document.createElement('span');
  tgtPathSpan.className = 'link-node-card__path';
  tgtPathSpan.textContent = selectedTargetPath;
  tgtPathSpan.title = selectedTargetPath;
  tgtCard.appendChild(tgtPathSpan);
  outputStage.body.appendChild(tgtCard);

  if (targetNode) {
    const metaInfo = document.createElement('div');
    metaInfo.className = 'muted';
    metaInfo.style.fontSize = '11px';
    metaInfo.textContent = `Type: ${targetNode.type} (${targetNode.kind})`;
    outputStage.body.appendChild(metaInfo);
  }

  if (existing && !readOnly) {
    const footer = document.createElement('div');
    footer.className = 'link-stage__footer';
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'm-btn m-btn--sm m-btn--danger';
    rmBtn.innerHTML = 'Clear Mapping <span class="kbd-hint">Del</span>';
    rmBtn.addEventListener('click', () => ctx.onUpdateFieldMapping(selectedTargetPath, () => null));
    footer.appendChild(rmBtn);
    outputStage.body.appendChild(footer);
  }

  pipeline.appendChild(inputStage.card);
  pipeline.appendChild(createFlowArrow());
  pipeline.appendChild(transformStage.card);
  pipeline.appendChild(createFlowArrow());
  pipeline.appendChild(outputStage.card);
  container.appendChild(pipeline);
}

function renderPreviewTab(ctx: InspectorRenderContext): void {
  const { container, mapping, sampleInput, previewRunning, previewResult } = ctx;
  const grid = document.createElement('div');
  grid.className = 'preview-grid';

  // Left: sample input
  const left = document.createElement('div');
  left.className = 'preview-col';
  const leftHead = document.createElement('div');
  leftHead.className = 'preview-col__head';
  leftHead.innerHTML = `<span class="field-label">Sample Input (${mapping.source.mimeType})</span>`;

  const leftBtns = document.createElement('div');
  leftBtns.className = 'mapper-bar__group';
  const genBtn = document.createElement('button');
  genBtn.type = 'button';
  genBtn.className = 'm-btn m-btn--sm';
  genBtn.textContent = 'Generate Sample';
  genBtn.addEventListener('click', () => {
    ctx.onSampleInputChange(generateSampleFromSchema(mapping.source.schema, mapping.source.mimeType));
  });
  const runBtn = document.createElement('button');
  runBtn.type = 'button';
  runBtn.className = 'm-btn m-btn--sm m-btn--primary';
  runBtn.disabled = previewRunning;
  runBtn.textContent = previewRunning ? 'Running…' : 'Run Preview';
  runBtn.addEventListener('click', ctx.onRunPreview);
  leftBtns.appendChild(genBtn);
  leftBtns.appendChild(runBtn);
  leftHead.appendChild(leftBtns);

  const inputArea = document.createElement('textarea');
  inputArea.className = 'm-textarea m-textarea--mono';
  inputArea.style.flex = '1 1 auto';
  inputArea.value = sampleInput;
  inputArea.placeholder = 'Paste sample input payload...';
  inputArea.addEventListener('input', () => ctx.onSampleInputChange(inputArea.value));

  left.appendChild(leftHead);
  left.appendChild(inputArea);

  // Right: preview output
  const right = document.createElement('div');
  right.className = 'preview-col';
  const rightHead = document.createElement('div');
  rightHead.className = 'preview-col__head';
  rightHead.innerHTML = `<span class="field-label">Output (${mapping.target.mimeType})</span>`;
  if (previewResult) {
    const pill = document.createElement('span');
    pill.className = previewResult.error ? 'mapper-pill mapper-pill--warn' : 'mapper-pill mapper-pill--ok';
    pill.textContent = previewResult.error ? `Error (${previewResult.executionTimeMs} ms)` : `${previewResult.executionTimeMs} ms`;
    rightHead.appendChild(pill);
  }
  right.appendChild(rightHead);

  if (previewResult?.error) {
    const err = document.createElement('div');
    err.className = 'error-box';
    err.textContent = previewResult.error;
    right.appendChild(err);
  } else {
    const pre = document.createElement('pre');
    pre.className = 'code-pre';
    pre.textContent = previewResult?.output ?? 'Click "Run Preview" to execute DataSonnet on the JVM backend.';
    right.appendChild(pre);
  }

  grid.appendChild(left);
  grid.appendChild(right);
  container.appendChild(grid);
}

function renderScriptTab(ctx: InspectorRenderContext): void {
  const { container, mapping, readOnly } = ctx;
  const script = generateDataSonnet(mapping);

  const col = document.createElement('div');
  col.className = 'preview-col';
  col.style.height = '100%';

  const head = document.createElement('div');
  head.className = 'preview-col__head';
  head.innerHTML = `<span class="field-label">${mapping.mode === 'code' ? 'Raw DataSonnet Script' : 'Compiled DataSonnet (.ds) — Read-only'}</span>`;

  const actions = document.createElement('div');
  actions.className = 'mapper-bar__group';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'm-btn m-btn--sm';
  copyBtn.textContent = 'Copy .ds';
  copyBtn.addEventListener('click', () => ctx.onCopyScript(script));
  actions.appendChild(copyBtn);

  if (mapping.mode === 'visual' && !readOnly) {
    const ejectBtn = document.createElement('button');
    ejectBtn.type = 'button';
    ejectBtn.className = 'm-btn m-btn--sm m-btn--danger';
    ejectBtn.textContent = 'Eject to Code';
    ejectBtn.addEventListener('click', ctx.onRequestEject);
    actions.appendChild(ejectBtn);
  }

  head.appendChild(actions);

  const pre = document.createElement('pre');
  pre.className = 'code-pre';
  pre.textContent = script;

  col.appendChild(head);
  col.appendChild(pre);
  container.appendChild(col);
}

export function renderInspectorContent(ctx: InspectorRenderContext): void {
  ctx.container.innerHTML = '';
  switch (ctx.activeTab) {
    case 'properties':
      renderLinkEditorTab(ctx);
      break;
    case 'preview':
      renderPreviewTab(ctx);
      break;
    case 'script':
      renderScriptTab(ctx);
      break;
  }
}
