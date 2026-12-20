import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { IconProp } from '@fortawesome/fontawesome-svg-core';
import { NgbDropdown, NgbDropdownMenu, NgbDropdownToggle } from '@ng-bootstrap/ng-bootstrap/dropdown';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap/tooltip';

import { filter, map, startWith } from 'rxjs';

import { API_DEFINITIONS, API_EXPLORER_PATH } from 'app/admin/docs/api-definitions';
import { AccountService } from 'app/core/auth';
import { GatewayStageService } from 'app/entities/integration/gateway-stage.service';
import { ProfileService } from 'app/layouts/profiles/profile.service';
import { LoginService } from 'app/login/login.service';
import { HasAnyAuthorityDirective } from 'app/shared/auth';
import ExplorerTree from 'app/layouts/explorer/explorer-tree';
import { LayoutService } from 'app/layouts/main/layout.service';
import { ThemeService } from 'app/core/theme';
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';

import { environment } from 'environments/environment';

/** An integration category: one sidebar link, straight to the page that manages it. */
interface Category {
  id: string;
  label: string;
  icon: IconProp;
  route: string;
  /** Also on the category's other pages, such as the Flow editor, which its page opens. */
  active: () => boolean;
  /** Also in the simple sidebar. */
  simple?: boolean;
  /** Entries drawn right under it: the parts its level uses, each with a page of its own. */
  children?: Category[];
}

/** A page under Manage: what the Integrations, Flows and Steps use, and the Gateway they run on. */
interface ManageLink {
  id: string;
  label: string;
  icon: IconProp;
  route: string;
  /** Only on a Gateway of this type and on a full one; without it, on every Gateway. */
  type?: 'BROKER' | 'INTEGRATION';
  /** Only for an admin, as its page is, or as its link was before it moved here. */
  admin?: boolean;
  /** Its page and the pages that page opens, such as Queues and Topics for the Broker. */
  pages: string[];
}

const MANAGE_LINKS: ManageLink[] = [
  { id: 'broker-menu', label: 'Broker', icon: 'envelope', route: '/broker', type: 'BROKER', pages: ['/broker', '/queue', '/topic'] },
  { id: 'connections-menu', label: 'Connections', icon: 'plug', route: '/connection', type: 'INTEGRATION', pages: ['/connection'] },
  { id: 'certificates-menu', label: 'Certificates', icon: 'certificate', route: '/certificate', admin: true, pages: ['/certificate'] },
  { id: 'gateway-menu', label: 'Gateway', icon: 'tasks', route: '/gateway-settings', admin: true, pages: ['/gateway-settings'] },
  {
    id: 'send-menu',
    label: 'Send',
    icon: 'paper-plane',
    route: '/flow/message-sender',
    type: 'INTEGRATION',
    admin: true,
    pages: ['/flow/message-sender'],
  },
  {
    id: 'variables-menu',
    label: 'Variables',
    icon: 'sliders',
    route: '/environment-variables',
    type: 'INTEGRATION',
    pages: ['/environment-variables'],
  },
];

/** Whether the url is one of the pages, or a page under one of them. */
function onPages(url: string, pages: string[]): boolean {
  const path = url.split('?')[0];
  return pages.some(page => path === page || path.startsWith(`${page}/`));
}

@Component({
  selector: 'jhi-navbar',
  templateUrl: './navbar.html',
  styleUrl: './navbar.scss',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    FontAwesomeModule,
    NgbDropdown,
    NgbDropdownMenu,
    NgbDropdownToggle,
    NgbTooltip,
    HasAnyAuthorityDirective,
    ExplorerTree,
  ],
  host: {
    id: 'app-sidebar',
    class: 'app-sidebar',
    '[class.app-sidebar--visible]': 'sidebarVisible()',
    '[class.app-sidebar--collapsed]': 'layout.iconOnly()',
    '[class.app-sidebar--mobile-open]': 'layout.mobileOpen()',
    '[attr.aria-hidden]': 'sidebarVisible() ? null : "true"',
    '[inert]': 'sidebarInert()',
  },
})
export default class Navbar implements OnInit {
  readonly inProduction = signal(true);
  readonly openAPIEnabled = signal(false);
  private readonly accountService = inject(AccountService);
  readonly account = this.accountService.account;
  readonly type = environment.TYPE;
  readonly layout = inject(LayoutService);
  readonly tutorialPanel = inject(TutorialPanelState);
  private readonly theme = inject(ThemeService);
  readonly brandIcon = computed(() => (this.theme.appearance() === 'dark' ? 'logo_darkmode.svg' : 'logo_lightmode.svg'));
  readonly stage = inject(GatewayStageService);
  /** The brand as the collapsed sidebar names it, with the stage the badge would show. */
  readonly brandName = computed(() => (this.stage.label() ? `Gateway (${this.stage.label()})` : 'Gateway'));
  /** No menu while the user still has to replace a default password. */
  readonly sidebarVisible = computed(() => this.account() !== null && !this.account()?.passwordChangeRequired);
  readonly sidebarInert = computed(() => !this.sidebarVisible() || (!this.layout.isDesktop() && !this.layout.mobileOpen()));

  private readonly loginService = inject(LoginService);
  private readonly profileService = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly sidebarClose = viewChild<ElementRef<HTMLButtonElement>>('sidebarClose');
  private mobileWasOpen = false;

  readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(event => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );
  /** The three levels of an integration. A broker Gateway has none of them: its Broker is under Manage. */
  readonly categories: Category[] =
    this.type === 'BROKER'
      ? []
      : [
          {
            id: 'integrations-menu',
            label: 'Integrations',
            icon: 'diagram-project',
            route: '/integrations',
            active: () => this.isIntegrationsActive(),
            simple: true,
          },
          { id: 'flows-menu', label: 'Flows', icon: 'exchange-alt', route: '/flow', active: () => this.isFlowsActive() },
          {
            id: 'steps-menu',
            label: 'Steps',
            icon: 'cubes',
            route: '/steps',
            active: () => this.isStepsActive(),
            children: [
              { id: 'apis-menu', label: 'APIs', icon: 'plug', route: '/rest-apis', active: () => this.isApisActive() },
              { id: 'mapper-menu', label: 'Mappers', icon: 'sitemap', route: '/mappers', active: () => this.isMapperActive() },
              { id: 'scripts-menu', label: 'Scripts', icon: 'file-alt', route: '/scripts', active: () => this.isScriptsActive() },
            ],
          },
        ];
  /** Tutorials beyond the first track lead through the whole Menu, so it shows without changing the user's choice. */
  readonly tutorialShowsAll = computed(() => this.tutorialPanel.open() && this.tutorialPanel.wholeMenu());
  /** A broker Gateway has no categories to leave out, so it always shows everything. */
  readonly showAll = computed(() => this.type === 'BROKER' || this.layout.showAll() || this.tutorialShowsAll());
  /** The categories the sidebar draws: in the simple sidebar only the first steps of a new user, without their parts. */
  readonly shownCategories = computed(() =>
    this.showAll()
      ? this.categories
      : this.categories.filter(category => category.simple).map(category => ({ ...category, children: undefined })),
  );
  /** The pages under Manage that this Gateway has and this user may open. */
  readonly manageLinks = computed(() => {
    const admin = this.accountService.hasAnyAuthority('ROLE_ADMIN');
    return MANAGE_LINKS.filter(link => (admin || !link.admin) && (this.type === 'FULL' || !link.type || link.type === this.type));
  });
  readonly manageExpanded = computed(() => this.layout.manageExpanded());
  readonly apiExpanded = computed(() => this.layout.apiExpanded());
  readonly apiDefinitions = API_DEFINITIONS;
  readonly apiExplorerPath = API_EXPLORER_PATH;
  readonly adminExpanded = computed(() => this.layout.adminExpanded());
  readonly accountExpanded = computed(() => this.layout.accountExpanded());

  constructor() {
    this.syncMenuExpansion(this.router.url);

    effect(() => {
      const url = this.currentUrl();
      untracked(() => this.syncMenuExpansion(url));
    });

    effect(() => {
      const open = this.layout.mobileOpen();
      if (open && !this.mobileWasOpen) {
        queueMicrotask(() => this.sidebarClose()?.nativeElement.focus());
      }
      this.mobileWasOpen = open;
    });
  }

  ngOnInit(): void {
    this.profileService.getProfileInfo().subscribe(profileInfo => {
      this.inProduction.set(profileInfo.inProduction ?? true);
      this.openAPIEnabled.set(profileInfo.openAPIEnabled ?? false);
    });
  }

  isIntegrationsActive(): boolean {
    return this.isIntegrationsPath(this.currentUrl());
  }

  isFlowsActive(): boolean {
    return this.isFlowsPath(this.currentUrl());
  }

  isStepsActive(): boolean {
    return this.isStepsPath(this.currentUrl());
  }

  isScriptsActive(): boolean {
    return this.isScriptsPath(this.currentUrl());
  }

  isApisActive(): boolean {
    return this.isApisPath(this.currentUrl());
  }

  isMapperActive(): boolean {
    return this.isMapperPath(this.currentUrl());
  }

  isActivePath(path: string, exact = false): boolean {
    const current = this.currentPath();
    if (exact) {
      return current === path;
    }
    return current === path || current.startsWith(`${path}/`);
  }

  isManageActive(): boolean {
    return this.isManagePath(this.currentUrl());
  }

  isManageLinkActive(link: ManageLink): boolean {
    return onPages(this.currentUrl(), link.pages);
  }

  isApiActive(): boolean {
    return this.isApiPath(this.currentUrl());
  }

  isAdminActive(): boolean {
    return this.isAdminPath(this.currentUrl());
  }

  isAccountActive(): boolean {
    return this.isAccountPath(this.currentUrl());
  }

  toggleManage(): void {
    this.layout.toggleMenu('manage');
  }

  toggleApi(): void {
    this.layout.toggleMenu('api');
  }

  toggleAdmin(): void {
    this.layout.toggleMenu('admin');
  }

  toggleAccount(): void {
    this.layout.toggleMenu('account');
  }

  collapseNavbar(): void {
    this.layout.closeMobile();
  }

  login(): void {
    this.router.navigate(['/login']);
  }

  logout(): void {
    this.collapseNavbar();
    this.loginService.logout();
    this.router.navigate(['']);
  }

  private syncMenuExpansion(url: string): void {
    this.layout.syncMenuExpansion({
      manage: this.isManagePath(url),
      api: this.isApiPath(url),
      admin: this.isAdminPath(url),
      account: this.isAccountPath(url),
    });
  }

  private currentPath(): string {
    return this.currentUrl().split('?')[0];
  }

  private isIntegrationsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/integrations' || path.startsWith('/integrations/');
  }

  /** Not Send, which has its own entry under Manage. */
  private isFlowsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path.startsWith('/flow') && path !== '/flow/message-sender';
  }

  /** Not the APIs, Mappers and Scripts under it: those highlight their own entry. */
  private isStepsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/steps' || path.startsWith('/steps/');
  }

  private isScriptsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/scripts' || path.startsWith('/scripts/');
  }

  private isApisPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/rest-apis' || path.startsWith('/rest-apis/');
  }

  private isMapperPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/mappers' || path.startsWith('/mappers/');
  }

  private isManagePath(url: string): boolean {
    return MANAGE_LINKS.some(link => onPages(url, link.pages));
  }

  private isApiPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === API_EXPLORER_PATH || path.startsWith(`${API_EXPLORER_PATH}/`);
  }

  private isAdminPath(url: string): boolean {
    return url.startsWith('/admin') || url.startsWith('/user-management');
  }

  private isAccountPath(url: string): boolean {
    const path = url.split('?')[0];
    return path.startsWith('/account/settings') || path.startsWith('/account/password') || path.startsWith('/account/register');
  }
}
