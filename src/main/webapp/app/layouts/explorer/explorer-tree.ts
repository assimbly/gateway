import { Location, NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Params, Router, RouterLink } from '@angular/router';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';

import { Observable, filter, map } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { EventManager } from 'app/core/util/event-manager.service';
import { opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { stepParam, withStep } from 'app/entities/flow/editor/step-page';
import { ALL_FLOWS, OWN_ERRORS, SavedStep, defaultFirst, flowEditorQuery, savedStepsReader } from 'app/entities/flow/flow-path';
import { flowTypeIcon } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

/** What a level holds once read, or why it holds nothing yet. */
type Reading<T> = { state: 'loading' } | { state: 'failed' } | { state: 'read'; items: T[] };

/** A node as the tree draws it. */
export interface TreeNode {
  /** The Integration's id, then the Flow's and the Step's under it, so a Flow's open state goes with its Integration. */
  key: string;
  kind: 'integration' | 'flow' | 'step';
  id: number | string;
  level: number;
  name: string;
  icon: IconProp;
  /** Undefined where the user can't open a page. */
  link?: unknown[];
  query?: Params;
  current: boolean;
  parent?: TreeNode;
  /** Undefined on a leaf. */
  expanded?: boolean;
  /** What an open node holds, or why it shows nothing. */
  children?: TreeNode[] | 'loading' | 'failed';
}

/** Where the address is: an Integration's canvas, or a Flow's editor with the Step it opens. */
interface Address {
  integration?: number;
  flow?: number;
  step?: string;
}

const OPEN_STORAGE_KEY = 'jhi-explorer-open';

const integrationKey = (id: number): string => `integration:${id}`;
const flowKey = (integrationId: number, id: number): string => `${integrationKey(integrationId)}/flow:${id}`;

/**
 * The Explorer: every Integration, each opening to its Flows and each Flow drawn on the canvas to its Steps. A level is
 * read when its node first opens; open nodes are remembered in this browser and the node of the address is marked.
 */
@Component({
  selector: 'jhi-explorer-tree',
  imports: [NgTemplateOutlet, RouterLink, FontAwesomeModule],
  templateUrl: './explorer-tree.html',
  styleUrl: './explorer-tree.scss',
})
export default class ExplorerTree {
  /** A node's page is being opened, so a sidebar over the page can close. */
  readonly opened = output();
  readonly statusText: Record<string, string> = { loading: 'Loading…', failed: 'Could not be read', empty: 'Nothing here yet' };

  private readonly integrations = inject(IntegrationService);
  private readonly flows = inject(FlowService);
  private readonly savedSteps = savedStepsReader();
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly accountService = inject(AccountService);
  readonly isAdmin = computed(() => this.accountService.hasAnyAuthority('ROLE_ADMIN'));

  private readonly roots = signal<Reading<IIntegration>>({ state: 'loading' });
  private readonly flowsOf = signal(new Map<number, Reading<IFlow>>());
  private readonly stepsOf = signal(new Map<number, Reading<SavedStep>>());
  private readonly open = signal(this.readOpen());
  private readonly address = signal<Address>({});
  /** The Integration of each Flow seen, so the address can open it. */
  private readonly integrationOf = new Map<number, number>();
  private readonly focusKey = signal<string | undefined>(undefined);

  readonly tree = computed(() => {
    const roots = this.roots();
    return roots.state === 'read' ? roots.items.map(integration => this.integrationNode(integration)) : roots.state;
  });
  /** The nodes the user can reach with Up and Down, top to bottom. */
  readonly visible = computed(() => {
    const tree = this.tree();
    const nodes: TreeNode[] = [];
    const add = (level: TreeNode[]): void =>
      level.forEach(node => {
        nodes.push(node);
        if (node.expanded && Array.isArray(node.children)) {
          add(node.children);
        }
      });
    add(Array.isArray(tree) ? tree : []);
    return nodes;
  });
  /** The one node in the tab order: the one last focused, else the node of the address, else the first. */
  readonly tabStop = computed(() => {
    const nodes = this.visible();
    const key = this.focusKey();
    return (nodes.find(node => node.key === key) ?? nodes.find(node => node.current) ?? nodes[0])?.key;
  });

  constructor() {
    this.refresh();
    this.followAddress();
    this.router.events
      .pipe(
        filter(event => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.followAddress());
    // The Flow editor writes the open Step into the address without the router.
    this.destroyRef.onDestroy(this.location.onUrlChange(() => this.followAddress()));
    const changes = inject(EventManager).subscribe(['integrationListModification', 'flowListModification'], () => this.refresh());
    this.destroyRef.onDestroy(() => changes.unsubscribe());
  }

  /** Reads every level that is open again, showing what it held until the new reading comes. */
  refresh(): void {
    this.read(
      this.integrations.query(undefined, OWN_ERRORS).pipe(map(response => defaultFirst(response.body ?? []))),
      state => {
        this.roots.set(state);
        if (state.state === 'read') {
          const ids = state.items.map(integration => integrationKey(integration.id!));
          this.keepOpen(key => ids.some(id => key === id || key.startsWith(`${id}/`)));
          this.flowsOf.update(read => new Map([...read].filter(([id]) => this.open().has(integrationKey(id)))));
          this.flowsOf().forEach((_, id) => this.readFlows(id));
        }
        this.readOpenLevels();
      },
      true,
    );
  }

  toggle(node: TreeNode): void {
    this.focusKey.set(node.key);
    if (node.expanded !== undefined) {
      this.setOpen(node.key, !node.expanded);
    }
  }

  /** A click on a node's link: the router opens its page. */
  select(node: TreeNode): void {
    this.focusKey.set(node.key);
    this.opened.emit();
  }

  onFocus(node: TreeNode): void {
    this.focusKey.set(node.key);
  }

  onKeydown(event: KeyboardEvent): void {
    const nodes = this.visible();
    const index = nodes.findIndex(node => node.key === this.tabStop());
    const node = nodes[index];
    if (!node || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const firstChild = node.expanded && Array.isArray(node.children) ? node.children[0] : undefined;
    const targets: Record<string, (() => TreeNode | undefined) | undefined> = {
      ArrowDown: () => nodes[index + 1],
      ArrowUp: () => nodes[index - 1],
      Home: () => nodes[0],
      End: () => nodes[nodes.length - 1],
      ArrowRight: () => (node.expanded === false ? this.setOpen(node.key, true) : firstChild),
      ArrowLeft: () => (node.expanded ? this.setOpen(node.key, false) : node.parent),
      Enter: () => void this.linkOf(node)?.click(),
    };
    const move = targets[event.key];
    // Enter on the link itself is the link's own click.
    if (!move || (event.key === 'Enter' && event.target !== this.itemOf(node))) {
      return;
    }
    event.preventDefault();
    const target = move();
    if (target) {
      this.focusKey.set(target.key);
      this.itemOf(target)?.focus();
    }
  }

  private integrationNode(integration: IIntegration): TreeNode {
    const id = integration.id!;
    const address = this.address();
    const node: TreeNode = {
      key: integrationKey(id),
      kind: 'integration',
      id,
      level: 1,
      name: integration.name ?? '',
      icon: 'diagram-project',
      link: ['/integrations', id],
      current: address.integration === id && address.flow === undefined,
      expanded: this.open().has(integrationKey(id)),
    };
    const flows = this.flowsOf().get(id);
    node.children =
      flows?.state === 'read' ? flows.items.map(flow => this.flowNode(node, id, flow)) : flows?.state === 'failed' ? 'failed' : 'loading';
    return node;
  }

  private flowNode(parent: TreeNode, integrationId: number, flow: IFlow): TreeNode {
    const id = flow.id!;
    const address = this.address();
    const admin = this.isAdmin();
    const query = flowEditorQuery(flow);
    const key = flowKey(integrationId, id);
    const node: TreeNode = {
      key,
      kind: 'flow',
      id,
      level: 2,
      name: flow.name ?? '',
      icon: flowTypeIcon(flow.editorType),
      link: admin ? ['/flow/editor', id] : undefined,
      query,
      current: address.flow === id && address.step === undefined,
      parent,
      // A Camel route Flow has no Steps, and only an Admin opens the Flow editor they lead to.
      expanded: admin && opensOnCanvas(flow.editorType) ? this.open().has(key) : undefined,
    };
    const steps = this.stepsOf().get(id);
    node.children =
      steps?.state === 'read'
        ? steps.items.map((step): TreeNode => ({
            key: `${key}/step:${step.id}`,
            kind: 'step',
            id: step.id,
            level: 3,
            name: step.name,
            icon: 'cubes',
            link: ['/flow/editor', id],
            query: withStep(query, step.id),
            current: address.flow === id && address.step === step.id,
            parent: node,
          }))
        : steps?.state === 'failed'
          ? 'failed'
          : 'loading';
    return node;
  }

  /** Reads what an open node holds and was not read yet: the Flows of an open Integration, the Steps of an open Flow. */
  private readOpenLevels(): void {
    const roots = this.roots();
    const open = this.open();
    for (const integration of roots.state === 'read' ? roots.items : []) {
      const flows = this.flowsOf().get(integration.id!);
      if (!open.has(integrationKey(integration.id!))) {
        continue;
      }
      if (!flows) {
        this.readFlows(integration.id!);
      } else if (flows.state === 'read' && this.isAdmin()) {
        flows.items
          .filter(flow => opensOnCanvas(flow.editorType) && open.has(flowKey(integration.id!, flow.id!)) && !this.stepsOf().has(flow.id!))
          .forEach(flow => this.readSteps(flow));
      }
    }
  }

  private readFlows(integrationId: number): void {
    const read = this.flows
      .getFlowByIntegrationId(integrationId, { size: ALL_FLOWS }, OWN_ERRORS)
      .pipe(map(response => response.body ?? []));
    this.read(
      read,
      state => {
        this.flowsOf.update(all => new Map(all).set(integrationId, state));
        if (state.state === 'read') {
          state.items.forEach(flow => this.integrationOf.set(flow.id!, integrationId));
          const ids = state.items.map(flow => flowKey(integrationId, flow.id!));
          this.keepOpen(key => !key.startsWith(`${integrationKey(integrationId)}/`) || ids.includes(key));
          // A Flow's Steps come with it: read again where they show, and anew when a closed Flow opens.
          const shown = state.items.filter(flow => this.stepsOf().has(flow.id!));
          this.stepsOf.update(
            all => new Map([...all].filter(([id]) => !shown.some(flow => flow.id === id) || this.open().has(flowKey(integrationId, id)))),
          );
          shown.filter(flow => this.stepsOf().has(flow.id!)).forEach(flow => this.readSteps(flow));
        }
        this.readOpenLevels();
      },
      this.flowsOf().has(integrationId),
    );
  }

  private readSteps(flow: IFlow): void {
    const show = (state: Reading<SavedStep>): void => this.stepsOf.update(all => new Map(all).set(flow.id!, state));
    this.read(this.savedSteps(flow), show, this.stepsOf().has(flow.id!));
  }

  /** Shows `loading` only where nothing was read before, so reading again doesn't empty the tree meanwhile. */
  private read<T>(items: Observable<T[]>, show: (state: Reading<T>) => void, readBefore: boolean): void {
    if (!readBefore) {
      show({ state: 'loading' });
    }
    items.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: read => show({ state: 'read', items: read }),
      error: () => show({ state: 'failed' }),
    });
  }

  /** Marks the node of the address and opens the nodes above it; it never closes one. */
  private followAddress(): void {
    const url = this.router.parseUrl(this.location.path());
    const [page, second, third] = url.root.children['primary']?.segments.map(segment => segment.path) ?? [];
    const number = (value: string | undefined): number | undefined =>
      Number(value) > 0 && Number.isInteger(Number(value)) ? Number(value) : undefined;
    if (page === 'integrations') {
      this.address.set({ integration: number(second) });
      return;
    }
    const flow = page === 'flow' && second === 'editor' ? number(third) : undefined;
    const step = flow === undefined ? undefined : stepParam(url.queryParams);
    this.address.set({ flow, step });
    if (flow === undefined) {
      return;
    }
    const openFlow = (integrationId: number): void => {
      this.setOpen(integrationKey(integrationId), true);
      if (step !== undefined) {
        this.setOpen(flowKey(integrationId, flow), true);
      }
    };
    const known = this.integrationOf.get(flow);
    if (known !== undefined) {
      openFlow(known);
      return;
    }
    this.flows
      .find(flow, OWN_ERRORS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ body }) => {
          if (body?.integrationId) {
            this.integrationOf.set(flow, body.integrationId);
            openFlow(body.integrationId);
          }
        },
        // The address of a Flow that can't be read marks nothing.
        error: () => undefined,
      });
  }

  /** Returns nothing, so a key that opens or closes a node keeps the focus where it is. */
  private setOpen(key: string, open: boolean): undefined {
    if (this.open().has(key) !== open) {
      const next = new Set(this.open());
      if (open) {
        next.add(key);
      } else {
        next.delete(key);
      }
      this.storeOpen(next);
      this.readOpenLevels();
    }
    return undefined;
  }

  /** Forgets the open nodes that no longer exist. */
  private keepOpen(exists: (key: string) => boolean): void {
    const next = new Set([...this.open()].filter(exists));
    if (next.size !== this.open().size) {
      this.storeOpen(next);
    }
  }

  private storeOpen(open: Set<string>): void {
    this.open.set(open);
    try {
      localStorage.setItem(OPEN_STORAGE_KEY, JSON.stringify([...open]));
    } catch {
      // Ignore quota / private-mode failures: the nodes then stay open until the page closes.
    }
  }

  private readOpen(): Set<string> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(OPEN_STORAGE_KEY) ?? '[]');
      return new Set(Array.isArray(stored) ? stored.filter((key): key is string => typeof key === 'string') : []);
    } catch {
      return new Set();
    }
  }

  private itemOf(node: TreeNode): HTMLElement | null {
    return this.host.nativeElement.querySelector(`[data-kind="${node.kind}"][data-node-id="${node.id}"]`);
  }

  private linkOf(node: TreeNode): HTMLAnchorElement | null {
    return this.itemOf(node)?.querySelector(':scope > .explorer__row > a') ?? null;
  }
}
