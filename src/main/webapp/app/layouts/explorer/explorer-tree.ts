import { Location, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Params, Router, RouterLink } from '@angular/router';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbDropdown, NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';

import { Observable, Subscription, filter, finalize, map, switchMap } from 'rxjs';

import { AccountService } from 'app/core/auth';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { opensOnCanvas } from 'app/entities/flow/designer/flow-graph';
import { stepParam, withStep } from 'app/entities/flow/editor/step-page';
import { ALL_FLOWS, OWN_ERRORS, SavedStep, defaultFirst, flowEditorQuery, savedStepsReader } from 'app/entities/flow/flow-path';
import { flowTypeIcon } from 'app/entities/flow/flow-status';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { isTypingTarget } from 'app/shared/keyboard';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

import { ExplorerAction, explorerActions, flowHeldOpen } from './explorer-actions';
import { STEP_GONE, stepEdits } from './explorer-step-edits';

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
  /** The Integration, Flow or Step it stands for, which its menu acts on. */
  record?: IIntegration | IFlow | SavedStep;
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
  imports: [NgTemplateOutlet, RouterLink, FontAwesomeModule, NgbDropdownModule],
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
  private readonly actionsOf = explorerActions();
  private readonly injector = inject(Injector);
  private readonly eventManager = inject(EventManager);
  /** The node whose menu is open, and its items once known. */
  private readonly menu = signal<{ key: string; items: ExplorerAction[] | 'loading' } | undefined>(undefined);
  private openDropdown?: NgbDropdown;
  private menuReading?: Subscription;
  /** The Flow or Step node whose name is a field, with what is typed; a Step's shows what it is known by without one. */
  readonly renaming = signal<{ key: string; kind: TreeNode['kind']; id: number; name: string; placeholder?: string } | undefined>(
    undefined,
  );
  readonly storingName = signal(false);
  private readonly renameRefusal = signal<string | undefined>(undefined);
  private readonly stepEdits = stepEdits();
  /** Why a Step edit was not stored: shown at the Step's node, or at its Flow's once the Step is gone. */
  readonly stepProblem = signal<{ key: string; flowKey: string; text: string } | undefined>(undefined);
  readonly stepProblemKey = computed(() => {
    const problem = this.stepProblem();
    return problem && (this.visible().some(node => node.key === problem.key) ? problem.key : problem.flowKey);
  });
  /**
   * Why the typed name can't be the Flow's, as the canvas says it, checked against every Flow the tree read. A Step may
   * have no name, or the name of another.
   */
  readonly renameProblem = computed(() => {
    const renaming = this.renaming();
    if (!renaming) {
      return undefined;
    }
    if (renaming.kind === 'step') {
      return this.renameRefusal();
    }
    const name = renaming.name.trim();
    if (!name) {
      return 'Give the Flow a name.';
    }
    const known = [...this.flowsOf().values()].flatMap(read => (read.state === 'read' ? read.items : []));
    const taken = known.some(other => other.id !== renaming.id && other.name?.trim().toLowerCase() === name.toLowerCase());
    return taken ? `There is a Flow named ${name} already.` : this.renameRefusal();
  });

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
    // `flowSaved`: the Flow editor stored a Flow, with Steps that may be new, renamed or gone.
    const changes = this.eventManager.subscribe(['integrationListModification', 'flowListModification', 'flowSaved'], () => this.refresh());
    this.destroyRef.onDestroy(() => {
      changes.unsubscribe();
      this.menuReading?.unsubscribe();
    });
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
    // What is typed into the rename field, and the keys the … button handles itself, are not the tree's.
    if (!node || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented || isTypingTarget(event.target)) {
      return;
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      this.openMenu(node);
      return;
    }
    // As the menu's Rename: an Admin's, and not where the menu's Rename is off.
    if (event.key === 'F2' && node.kind !== 'integration' && this.isAdmin() && !this.renameBlocked(node)) {
      event.preventDefault();
      this.startRename(node);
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

  /** A right-click on a node opens its menu; the rename field keeps the browser's. */
  onContextMenu(event: MouseEvent, node: TreeNode): void {
    // Each node handles its own: a right-click on a node under it only passes by.
    const own = event.target instanceof Element && event.target.closest('[role="treeitem"]') === event.currentTarget;
    if (own && !isTypingTarget(event.target)) {
      event.preventDefault();
      this.openMenu(node);
    }
  }

  menuItems(node: TreeNode): ExplorerAction[] | 'loading' | undefined {
    const menu = this.menu();
    return menu?.key === node.key ? menu.items : undefined;
  }

  menuChange(open: boolean, node: TreeNode, dropdown: NgbDropdown): void {
    if (open) {
      // A right-click doesn't close the menu open elsewhere, as a click does.
      if (this.openDropdown !== dropdown) {
        this.openDropdown?.close();
      }
      this.openDropdown = dropdown;
      this.focusKey.set(node.key);
      this.readMenu(node);
      return;
    }
    if (this.openDropdown === dropdown) {
      this.openDropdown = undefined;
      this.menuReading?.unsubscribe();
      this.menu.set(undefined);
    }
    // Escape or the … button closed it: the focus goes back to the node, not to a menu that is gone.
    const active = document.activeElement;
    const actions = this.itemOf(node)?.querySelector(':scope > .explorer__row > .explorer__actions');
    if (!active || active === document.body || actions?.contains(active)) {
      this.itemOf(node)?.focus();
    }
  }

  /** The focus goes back to the node first, so that a dialog gives it back there when it closes. */
  choose(node: TreeNode, action: ExplorerAction): void {
    this.itemOf(node)?.focus();
    action.run();
  }

  startRename(node: TreeNode): void {
    const step = node.kind === 'step' ? (node.record as SavedStep) : undefined;
    this.renameRefusal.set(undefined);
    this.stepProblem.set(undefined);
    this.renaming.set({
      key: node.key,
      kind: node.kind,
      id: Number(node.id),
      name: step ? (step.ownName ?? '') : node.name,
      placeholder: step?.label,
    });
    afterNextRender(
      {
        write: () => {
          const input = this.host.nativeElement.querySelector<HTMLInputElement>('[data-cy="explorer-rename-input"]');
          input?.focus();
          input?.select();
        },
      },
      { injector: this.injector },
    );
  }

  onRenameInput(event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.renameRefusal.set(undefined);
    this.renaming.update(renaming => renaming && { ...renaming, name });
  }

  cancelRename(node: TreeNode): void {
    this.renaming.set(undefined);
    this.itemOf(node)?.focus();
  }

  /** Stores the new name at once, as the canvas does: the Flow is read fresh and only its name changes. */
  renameFlow(node: TreeNode): void {
    const renaming = this.renaming();
    if (!renaming || this.renameProblem() || this.storingName()) {
      return;
    }
    const name = renaming.name.trim();
    if (name === node.name) {
      this.cancelRename(node);
      return;
    }
    this.storingName.set(true);
    this.flows
      .find(renaming.id)
      .pipe(
        switchMap(response => this.flows.update({ ...response.body, name })),
        finalize(() => this.storingName.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.cancelRename(node);
          // Open pages and the tree read the Flows again, so each shows the new name.
          this.eventManager.broadcast(new EventWithContent('flowListModification', 'renamed'));
        },
        error: (error: HttpErrorResponse) => {
          const detail: unknown = error.error?.detail;
          this.renameRefusal.set(typeof detail === 'string' && detail ? detail : `The Flow could not be renamed to ${name}.`);
        },
      });
  }

  /** Stores the Step's new name as the Flow editor does, on its Flow read fresh; an empty name takes it away. */
  renameStep(node: TreeNode): void {
    const renaming = this.renaming();
    const step = node.record as SavedStep;
    if (!renaming || this.storingName()) {
      return;
    }
    // Checked again: the address may have changed since the field opened.
    const blocked = this.renameBlocked(node);
    if (blocked) {
      this.renameRefusal.set(blocked);
      return;
    }
    if (renaming.name.trim() === (step.ownName ?? '')) {
      this.cancelRename(node);
      return;
    }
    this.storingName.set(true);
    this.stepEdits
      .rename(Number(node.parent!.id), step.id, renaming.name)
      .pipe(
        finalize(() => this.storingName.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(refusal => {
        // The field stays for another try, unless the Step is gone.
        if (refusal !== undefined && refusal !== STEP_GONE) {
          this.renameRefusal.set(refusal);
          this.refresh();
          return;
        }
        this.cancelRename(node);
        if (refusal) {
          this.stepRefused(node, refusal);
        }
      });
  }

  /** Deletes the Step as the Flow editor does, on its Flow read fresh, once the user confirms. */
  deleteStep(node: TreeNode): void {
    this.stepProblem.set(undefined);
    this.stepEdits
      .remove(Number(node.parent!.id), String(node.id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(refusal => {
        if (refusal !== undefined) {
          this.stepRefused(node, refusal);
        }
      });
  }

  /** Says why at the node, and reads again, so the tree shows what is stored. */
  private stepRefused(node: TreeNode, text: string): void {
    this.stepProblem.set({ key: node.key, flowKey: node.parent!.key, text });
    this.refresh();
  }

  /** Why the node's name can't be changed here: an editor has its Flow open, or the Flow editor would refuse it as well. */
  private renameBlocked(node: TreeNode): string | undefined {
    const flow = (node.kind === 'step' ? node.parent?.record : node.record) as IFlow;
    return flowHeldOpen(flow, this.address()) ?? (node.kind === 'step' ? (node.record as SavedStep).renameBlocked : undefined);
  }

  /** Opens the node's menu as its … button does, so that every way opens the same menu. */
  private openMenu(node: TreeNode): void {
    if (this.menu()?.key !== node.key) {
      this.itemOf(node)?.querySelector<HTMLElement>(':scope > .explorer__row [data-cy="explorer-node-menu"]')?.click();
    }
  }

  private readMenu(node: TreeNode): void {
    this.menuReading?.unsubscribe();
    this.menu.set({ key: node.key, items: 'loading' });
    this.stepProblem.set(undefined);
    const roots = this.roots();
    const target =
      node.kind === 'integration'
        ? { integration: node.record as IIntegration }
        : node.kind === 'flow'
          ? { flow: node.record as IFlow }
          : { step: node.record as SavedStep, flow: node.parent!.record as IFlow };
    const context = {
      integrations: roots.state === 'read' ? roots.items : [],
      open: { ...this.address(), flowIntegration: this.integrationOf.get(this.address().flow ?? 0) },
      openPage: () => this.linkOf(node)?.click(),
      rename: () => this.startRename(node),
      deleteStep: () => this.deleteStep(node),
    };
    this.menuReading = this.actionsOf(target, context).subscribe(items => {
      this.menu.set({ key: node.key, items });
      // As in any menu opened from the keyboard, the first item that can be chosen takes the focus.
      afterNextRender(
        { write: () => document.querySelector<HTMLElement>('[data-cy="explorer-node-menu-items"] .dropdown-item:not(:disabled)')?.focus() },
        { injector: this.injector },
      );
    });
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
      record: integration,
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
      record: flow,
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
            record: step,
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
