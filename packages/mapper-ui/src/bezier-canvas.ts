import { MappingDefinition } from '@assimbly/mapper-core';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface EdgeDescriptor {
  id: string;
  kind: 'field' | 'loop';
  sourcePath: string;
  targetPath: string;
  badge?: string;
  hasCondition?: boolean;
  hasExpression?: boolean;
}

export interface BezierRenderOptions {
  svg: SVGSVGElement;
  gridEl: HTMLElement;
  sourceListEl: HTMLElement;
  targetListEl: HTMLElement;
  mapping: MappingDefinition;
  selectedEdgeId: string | null;
  selectedTargetPath: string | null;
  hiddenEdgeId?: string | null;
  onSelectEdge: (edge: EdgeDescriptor) => void;
}

function collectEdges(mapping: MappingDefinition): EdgeDescriptor[] {
  const edges: EdgeDescriptor[] = [];

  for (const loop of mapping.loops ?? []) {
    edges.push({
      id: `loop:${loop.id}`,
      kind: 'loop',
      sourcePath: loop.sourceArrayPath,
      targetPath: loop.targetArrayPath,
      badge: '↻',
      hasCondition: Boolean(loop.condition?.trim()),
    });
  }

  for (const field of mapping.mappings) {
    const hasExpr = Boolean(field.expression?.trim());
    const hasCond = Boolean(field.condition?.trim());
    const badge = hasExpr ? 'fx' : field.transform ? 'fn' : hasCond ? '?' : field.sourcePaths.length > 1 ? 'N→1' : undefined;

    for (const sp of field.sourcePaths) {
      edges.push({
        id: `field:${field.id}:${sp}`,
        kind: 'field',
        sourcePath: sp,
        targetPath: field.targetPath,
        badge,
        hasCondition: hasCond,
        hasExpression: hasExpr,
      });
    }
  }

  return edges;
}

export function findPortElement(
  listEl: HTMLElement,
  side: 'source' | 'target',
  path: string,
): { el: HTMLElement; collapsed: boolean } | null {
  const escaped = path.replace(/"/g, '\\"');
  const exact = listEl.querySelector<HTMLElement>(`[data-port-side="${side}"][data-port-path="${escaped}"]`);
  if (exact) {
    return { el: exact, collapsed: false };
  }
  // Fall back to nearest visible ancestor when a parent branch is collapsed
  const parts = path.split('/');
  for (let i = parts.length - 1; i >= 1; i--) {
    const ancestor = parts.slice(0, i).join('/').replace(/"/g, '\\"');
    const found = listEl.querySelector<HTMLElement>(`[data-port-side="${side}"][data-port-path="${ancestor}"]`);
    if (found) {
      return { el: found, collapsed: true };
    }
  }
  return null;
}

export function buildBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function renderBezierConnections(opts: BezierRenderOptions): void {
  const { svg, gridEl, sourceListEl, targetListEl, mapping } = opts;
  svg.innerHTML = '';

  const gridRect = gridEl.getBoundingClientRect();
  if (gridRect.width === 0 || gridRect.height === 0) {
    return;
  }

  const srcClip = sourceListEl.getBoundingClientRect();
  const tgtClip = targetListEl.getBoundingClientRect();

  const edges = collectEdges(mapping);
  for (const edge of edges) {
    if (opts.hiddenEdgeId && edge.id === opts.hiddenEdgeId) {
      continue;
    }
    const srcHit = findPortElement(sourceListEl, 'source', edge.sourcePath);
    const tgtHit = findPortElement(targetListEl, 'target', edge.targetPath);
    if (!srcHit || !tgtHit) {
      continue;
    }

    const sRect = srcHit.el.getBoundingClientRect();
    const tRect = tgtHit.el.getBoundingClientRect();

    // Clamp vertically into the visible list bounds so scrolled-off rows anchor smoothly to list edge
    const rawSy = sRect.top + sRect.height / 2;
    const rawTy = tRect.top + tRect.height / 2;
    const sy = Math.min(Math.max(rawSy, srcClip.top), srcClip.bottom) - gridRect.top;
    const ty = Math.min(Math.max(rawTy, tgtClip.top), tgtClip.bottom) - gridRect.top;
    const sx = sRect.left + sRect.width / 2 - gridRect.left;
    const tx = tRect.left + tRect.width / 2 - gridRect.left;

    const d = buildBezierPath(sx, sy, tx, ty);
    const isSelected = opts.selectedEdgeId === edge.id || opts.selectedTargetPath === edge.targetPath;

    const g = document.createElementNS(SVG_NS, 'g');

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    const cls = ['bezier-edge'];
    if (edge.kind === 'loop') {
      cls.push('bezier-edge--loop');
    } else if (edge.hasExpression) {
      cls.push('bezier-edge--expr');
    }
    if (edge.hasCondition) {
      cls.push('bezier-edge--cond');
    }
    if (srcHit.collapsed || tgtHit.collapsed) {
      cls.push('bezier-edge--collapsed');
    }
    if (isSelected) {
      cls.push('bezier-edge--selected');
    }
    path.setAttribute('class', cls.join(' '));

    const hit = document.createElementNS(SVG_NS, 'path');
    hit.setAttribute('d', d);
    hit.setAttribute('class', 'bezier-hit');
    hit.addEventListener('click', ev => {
      ev.stopPropagation();
      opts.onSelectEdge(edge);
    });

    g.appendChild(path);
    g.appendChild(hit);

    if (edge.badge) {
      const mx = (sx + tx) / 2;
      const my = (sy + ty) / 2;
      const badgeGroup = document.createElementNS(SVG_NS, 'g');
      badgeGroup.setAttribute('class', 'bezier-badge-group');
      badgeGroup.addEventListener('click', ev => {
        ev.stopPropagation();
        opts.onSelectEdge(edge);
      });

      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(mx - 12));
      rect.setAttribute('y', String(my - 9));
      rect.setAttribute('width', '24');
      rect.setAttribute('height', '18');
      rect.setAttribute('rx', '9');
      const bgCls = ['bezier-badge-bg'];
      if (edge.kind === 'loop') {
        bgCls.push('bezier-badge-bg--loop');
      } else if (edge.hasExpression) {
        bgCls.push('bezier-badge-bg--expr');
      }
      rect.setAttribute('class', bgCls.join(' '));

      const label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(mx));
      label.setAttribute('y', String(my));
      label.setAttribute('class', 'bezier-badge-text');
      label.textContent = edge.badge;

      badgeGroup.appendChild(rect);
      badgeGroup.appendChild(label);
      g.appendChild(badgeGroup);
    }

    svg.appendChild(g);
  }
}
