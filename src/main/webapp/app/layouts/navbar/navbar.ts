import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Params, Router, RouterLink } from '@angular/router';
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
  /** Narrows the page to part of what it lists, such as only the Script Flows. */
  queryParams?: Params;
  /** Broker, shown on a broker Gateway; the others are shown on an integration Gateway. A full Gateway shows all. */
  broker: boolean;
  /** Also on the category's other pages, such as Send, which its page opens. */
  active: () => boolean;
  /** A line below it sets it apart from the categories that follow. */
  divided?: boolean;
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
  readonly account = inject(AccountService).account;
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
  readonly categories = (
    [
      {
        id: 'integrations-menu',
        label: 'Integrations',
        icon: 'diagram-project',
        route: '/integrations',
        broker: false,
        active: () => this.isIntegrationsActive(),
        divided: true,
      },
      {
        id: 'flows-menu',
        label: 'Flows',
        icon: 'exchange-alt',
        route: '/',
        broker: false,
        active: () => this.isFlowsActive(),
        divided: true,
      },
      { id: 'apis-menu', label: 'APIs', icon: 'plug', route: '/rest-apis', broker: false, active: () => this.isApisActive() },
      { id: 'mapper-menu', label: 'Mappers', icon: 'sitemap', route: '/mappers', broker: false, active: () => this.isMapperActive() },
      {
        id: 'scripts-menu',
        label: 'Scripts',
        icon: 'file-alt',
        route: '/flow',
        queryParams: { editor: 'script' },
        broker: false,
        active: () => this.isScriptsActive(),
        divided: true,
      },
      { id: 'broker-menu', label: 'Broker', icon: 'envelope', route: '/broker', broker: true, active: () => this.isBrokerActive() },
    ] satisfies Category[]
  ).filter(category => this.type === 'FULL' || this.type === (category.broker ? 'BROKER' : 'INTEGRATION'));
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
    return this.isFlowsPath(this.currentUrl()) && !this.isScriptsActive();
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

  isBrokerActive(): boolean {
    return this.isBrokerPath(this.currentUrl());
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

  private isFlowsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/' || path.startsWith('/flow') || path.startsWith('/environment-variables');
  }

  /** The Flows list narrowed to Script Flows, and the editor of a Script Flow: every link to it names the Script editor. */
  private isScriptsPath(url: string): boolean {
    return this.isFlowsPath(url) && this.router.parseUrl(url).queryParamMap.get('editor') === 'script';
  }

  private isApisPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/rest-apis' || path.startsWith('/rest-apis/');
  }

  private isMapperPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/mappers' || path.startsWith('/mappers/');
  }

  private isBrokerPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/broker' || path.startsWith('/broker/') || path.startsWith('/queue') || path.startsWith('/topic');
  }

  private isApiPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === API_EXPLORER_PATH || path.startsWith(`${API_EXPLORER_PATH}/`);
  }

  private isAdminPath(url: string): boolean {
    const path = url.split('?')[0];
    return url.startsWith('/admin') || url.startsWith('/user-management') || path === '/gateway-settings' || url.startsWith('/certificate');
  }

  private isAccountPath(url: string): boolean {
    const path = url.split('?')[0];
    return path.startsWith('/account/settings') || path.startsWith('/account/password') || path.startsWith('/account/register');
  }
}
