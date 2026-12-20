import { DestroyRef, Service, WritableSignal, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';

import { filter } from 'rxjs';

/** The sidebar's expandable groups; the integration categories, such as Flows, are plain links. */
export type MenuGroup = 'manage' | 'api' | 'admin' | 'account';
const MENU_GROUPS: readonly MenuGroup[] = ['manage', 'api', 'admin', 'account'];

/** What the open sidebar shows: the Menu of pages, or the Explorer's tree of Integrations, Flows and Steps. */
export type SidebarMode = 'menu' | 'explorer';

@Service()
export class LayoutService {
  static readonly STORAGE_KEY = 'jhi-sidebar-collapsed';
  static readonly MODE_STORAGE_KEY = 'jhi-sidebar-mode';
  static readonly SHOW_ALL_STORAGE_KEY = 'jhi-sidebar-show-all';
  static readonly DESKTOP_MEDIA_QUERY = '(min-width: 992px)';

  private readonly document = inject(DOCUMENT);
  private readonly collapsedState = signal(this.readCollapsed());
  private readonly sidebarModeState = signal<SidebarMode>(this.readSidebarMode());
  private readonly showAllState = signal(this.readShowAll());
  private readonly desktopState = signal(this.readIsDesktop());
  private readonly mobileOpenState = signal(false);
  private readonly hamburgerFocusRequestedState = signal(false);
  private readonly mediaQuery = this.getMediaQuery();

  readonly collapsed = this.collapsedState.asReadonly();
  readonly sidebarMode = this.sidebarModeState.asReadonly();
  /** Whether the sidebar shows every page, or only what a first-time user needs. */
  readonly showAll = this.showAllState.asReadonly();
  readonly isDesktop = this.desktopState.asReadonly();
  readonly mobileOpen = this.mobileOpenState.asReadonly();
  readonly hamburgerFocusRequested = this.hamburgerFocusRequestedState.asReadonly();
  readonly iconOnly = computed(() => this.isDesktop() && this.collapsed());
  readonly manageExpanded = signal(false);
  /** The Gateway REST API group. */
  readonly apiExpanded = signal(false);
  readonly adminExpanded = signal(false);
  readonly accountExpanded = signal(false);
  private menuExpansionInitialized = false;
  private activeGroup: MenuGroup | undefined;

  constructor() {
    const destroyRef = inject(DestroyRef);
    const router = inject(Router);

    const onMediaChange = (event: MediaQueryListEvent): void => {
      this.desktopState.set(event.matches);
      if (event.matches) {
        this.closeMobile();
      }
    };
    this.mediaQuery?.addEventListener('change', onMediaChange);

    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && this.mobileOpen()) {
        event.preventDefault();
        this.closeMobile();
      }
    };
    this.document.addEventListener('keydown', onKeydown);

    const routerSub = router.events.pipe(filter(event => event instanceof NavigationEnd)).subscribe(() => this.closeMobile());

    destroyRef.onDestroy(() => {
      this.mediaQuery?.removeEventListener('change', onMediaChange);
      this.document.removeEventListener('keydown', onKeydown);
      routerSub.unsubscribe();
    });
  }

  toggleCollapsed(): void {
    const next = !this.collapsedState();
    this.collapsedState.set(next);
    this.persistCollapsed(next);
  }

  setSidebarMode(mode: SidebarMode): void {
    this.sidebarModeState.set(mode);
    try {
      localStorage.setItem(LayoutService.MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore quota / private-mode failures.
    }
  }

  setShowAll(showAll: boolean): void {
    this.showAllState.set(showAll);
    try {
      localStorage.setItem(LayoutService.SHOW_ALL_STORAGE_KEY, String(showAll));
    } catch {
      // Ignore quota / private-mode failures.
    }
  }

  toggleMobile(): void {
    if (this.mobileOpenState()) {
      this.closeMobile();
      return;
    }
    this.mobileOpenState.set(true);
  }

  closeMobile(): void {
    if (!this.mobileOpenState()) {
      return;
    }
    this.mobileOpenState.set(false);
    this.hamburgerFocusRequestedState.set(true);
  }

  consumeHamburgerFocus(): void {
    this.hamburgerFocusRequestedState.set(false);
  }

  syncMenuExpansion(active: Record<MenuGroup, boolean>): void {
    if (!this.menuExpansionInitialized) {
      this.manageExpanded.set(active.manage);
      this.apiExpanded.set(active.api);
      this.adminExpanded.set(active.admin);
      this.accountExpanded.set(active.account);
      this.activeGroup = MENU_GROUPS.find(name => active[name]);
      this.menuExpansionInitialized = true;
      return;
    }
    // Only react when the route moves to another group, so a manually chosen group survives navigation within a group.
    // Moving to a page outside every group, such as Flows, closes them, so Administration doesn't stay open beside the Flows list.
    const group = MENU_GROUPS.find(name => active[name]);
    if (group !== this.activeGroup) {
      this.openMenu(group);
    }
    this.activeGroup = group;
  }

  /** Accordion: opening a group collapses the others; toggling the open group closes it. */
  toggleMenu(group: MenuGroup): void {
    if (this.menuSignal(group)()) {
      this.menuSignal(group).set(false);
      return;
    }
    this.openMenu(group);
  }

  /** Opens one group and closes the others; without a group, closes them all. */
  openMenu(group: MenuGroup | undefined): void {
    for (const name of MENU_GROUPS) {
      this.menuSignal(name).set(name === group);
    }
  }

  private menuSignal(group: MenuGroup): WritableSignal<boolean> {
    switch (group) {
      case 'manage':
        return this.manageExpanded;
      case 'api':
        return this.apiExpanded;
      case 'admin':
        return this.adminExpanded;
      default:
        return this.accountExpanded;
    }
  }

  private readCollapsed(): boolean {
    try {
      return localStorage.getItem(LayoutService.STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private readSidebarMode(): SidebarMode {
    try {
      return localStorage.getItem(LayoutService.MODE_STORAGE_KEY) === 'explorer' ? 'explorer' : 'menu';
    } catch {
      return 'menu';
    }
  }

  /**
   * A browser that already stored a sidebar preference had the whole menu, so it keeps it. The first decision is
   * stored at once, so collapsing the sidebar later doesn't make a new user's next visit show everything.
   */
  private readShowAll(): boolean {
    try {
      const stored = localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY);
      if (stored === 'true' || stored === 'false') {
        return stored === 'true';
      }
      const showAll =
        localStorage.getItem(LayoutService.STORAGE_KEY) !== null || localStorage.getItem(LayoutService.MODE_STORAGE_KEY) !== null;
      localStorage.setItem(LayoutService.SHOW_ALL_STORAGE_KEY, String(showAll));
      return showAll;
    } catch {
      return false;
    }
  }

  private persistCollapsed(collapsed: boolean): void {
    try {
      localStorage.setItem(LayoutService.STORAGE_KEY, String(collapsed));
    } catch {
      // Ignore quota / private-mode failures.
    }
  }

  private readIsDesktop(): boolean {
    return this.getMediaQuery()?.matches ?? true;
  }

  private getMediaQuery(): MediaQueryList | undefined {
    const view = this.document.defaultView;
    if (!view?.matchMedia) {
      return undefined;
    }
    return view.matchMedia(LayoutService.DESKTOP_MEDIA_QUERY);
  }
}
