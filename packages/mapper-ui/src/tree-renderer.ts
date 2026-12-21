import { SchemaNode } from '@assimbly/mapper-core';

export interface TreeRenderOptions {
  side: 'source' | 'target';
  root: SchemaNode;
  collapsedPaths: Set<string>;
  selectedPath: string | null;
  connectedPaths: Set<string>;
  loopPaths: Set<string>;
  mappedSummaryByTarget?: Map<string, string>;
  searchFilter: string;
  readOnly: boolean;
  onToggleCollapse: (path: string) => void;
  onSelectNode: (node: SchemaNode) => void;
  onStartDrag: (node: SchemaNode, portEl: HTMLElement, ev: PointerEvent) => void;
  onDetachTarget?: (node: SchemaNode, portEl: HTMLElement, ev: PointerEvent) => void;
}

function kindBadgeInfo(node: SchemaNode): { label: string; cls: string } {
  if (node.kind === 'attribute') {
    return { label: '@', cls: 'tree-row__kind--attr' };
  }
  switch (node.type) {
    case 'array':
      return { label: '[]', cls: 'tree-row__kind--arr' };
    case 'object':
      return { label: '{}', cls: '' };
    case 'number':
      return { label: '123', cls: 'tree-row__kind--num' };
    case 'boolean':
      return { label: 'bool', cls: 'tree-row__kind--bool' };
    case 'string':
      return { label: 'str', cls: '' };
    default:
      return { label: 'any', cls: '' };
  }
}

function nodeMatchesSearch(node: SchemaNode, query: string): boolean {
  if (!query) {
    return true;
  }
  if (node.name.toLowerCase().includes(query) || node.path.toLowerCase().includes(query)) {
    return true;
  }
  return Boolean(node.children?.some(c => nodeMatchesSearch(c, query)));
}

function renderNodeRecursive(node: SchemaNode, depth: number, container: HTMLElement, opts: TreeRenderOptions, query: string): void {
  if (!nodeMatchesSearch(node, query)) {
    return;
  }

  const hasChildren = Boolean(node.children?.length);
  const isCollapsed = !query && opts.collapsedPaths.has(node.path);

  const row = document.createElement('div');
  row.className = 'tree-row';
  row.dataset['path'] = node.path;
  row.dataset['side'] = opts.side;
  row.dataset['nodeType'] = node.type;
  row.style.paddingLeft = `${8 + depth * 14}px`;

  if (opts.selectedPath === node.path) {
    row.classList.add('tree-row--selected');
  }

  const isLoop = opts.loopPaths.has(node.path);
  const isConnected = opts.connectedPaths.has(node.path);

  // Target port goes on the left side of the row
  if (opts.side === 'target') {
    const port = document.createElement('span');
    port.className = 'tree-row__port';
    if (isLoop) {
      port.classList.add('tree-row__port--loop');
    } else if (isConnected) {
      port.classList.add('tree-row__port--connected');
    }
    port.dataset['portSide'] = 'target';
    port.dataset['portPath'] = node.path;
    if ((isConnected || isLoop) && !opts.readOnly && opts.onDetachTarget) {
      port.classList.add('tree-row__port--detachable');
      port.title = 'Drag away to unlink, or drop onto another target node to move';
      port.addEventListener('pointerdown', ev => {
        ev.stopPropagation();
        opts.onDetachTarget!(node, port, ev);
      });
    } else {
      port.title = node.type === 'array' ? 'Drop source array here to create a for-each loop' : 'Drop source field here to link';
    }
    row.appendChild(port);
  }

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = hasChildren ? 'tree-row__toggle' : 'tree-row__toggle tree-row__toggle--spacer';
  toggleBtn.textContent = isCollapsed ? '▸' : '▾';
  toggleBtn.setAttribute('aria-label', isCollapsed ? 'Expand' : 'Collapse');
  if (hasChildren) {
    toggleBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      opts.onToggleCollapse(node.path);
    });
  }
  row.appendChild(toggleBtn);

  const badgeInfo = kindBadgeInfo(node);
  const kindEl = document.createElement('span');
  kindEl.className = `tree-row__kind ${badgeInfo.cls}`.trim();
  kindEl.textContent = badgeInfo.label;
  row.appendChild(kindEl);

  const nameEl = document.createElement('span');
  nameEl.className = 'tree-row__name';
  nameEl.textContent = node.kind === 'attribute' ? `@${node.name}` : node.name;
  nameEl.title = `${node.path}${node.namespace ? ` (${node.namespace})` : ''}`;
  row.appendChild(nameEl);

  if (opts.side === 'target' && opts.mappedSummaryByTarget?.has(node.path)) {
    const badge = document.createElement('span');
    badge.className = 'tree-row__badge';
    badge.textContent = opts.mappedSummaryByTarget.get(node.path)!;
    row.appendChild(badge);
  }

  // Source port goes on the right side of the row
  if (opts.side === 'source') {
    const port = document.createElement('span');
    port.className = 'tree-row__port';
    if (isLoop) {
      port.classList.add('tree-row__port--loop');
    } else if (isConnected) {
      port.classList.add('tree-row__port--connected');
    }
    port.dataset['portSide'] = 'source';
    port.dataset['portPath'] = node.path;
    port.title = opts.readOnly ? '' : 'Drag to a target node to link';
    if (!opts.readOnly) {
      port.addEventListener('pointerdown', ev => {
        ev.stopPropagation();
        opts.onStartDrag(node, port, ev);
      });
    }
    row.appendChild(port);
  }

  row.addEventListener('click', () => opts.onSelectNode(node));
  container.appendChild(row);

  if (hasChildren && !isCollapsed && node.children) {
    for (const child of node.children) {
      renderNodeRecursive(child, depth + 1, container, opts, query);
    }
  }
}

export function renderSchemaTree(container: HTMLElement, opts: TreeRenderOptions): void {
  container.innerHTML = '';
  const query = opts.searchFilter.trim().toLowerCase();

  // If root is a virtual wrapper (`path === ''`), render its direct children at depth 0;
  // if root itself is a CSV array (`path === '[]'`), render root so users can drag-loop `[]` directly.
  const topNodes = opts.root.path === '' ? (opts.root.children ?? []) : [opts.root];

  if (topNodes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tree-empty';
    empty.textContent =
      opts.side === 'source'
        ? 'Nothing loaded yet. Click Load sample and paste a message that comes in, such as JSON or XML.'
        : 'Nothing loaded yet. Click Load sample and paste the message you want to send out, such as JSON or XML.';
    container.appendChild(empty);
    return;
  }

  for (const node of topNodes) {
    renderNodeRecursive(node, 0, container, opts, query);
  }
}
