import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';

import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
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
  readonly flowsExpanded = computed(() => this.layout.flowsExpanded());
  readonly apisExpanded = computed(() => this.layout.apisExpanded());
  readonly mapperExpanded = computed(() => this.layout.mapperExpanded());
  readonly brokerExpanded = computed(() => this.layout.brokerExpanded());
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

  isFlowsActive(): boolean {
    return this.isFlowsPath(this.currentUrl());
  }

  /** The Flows list, and every page of a single Flow such as its editor. */
  isFlowListActive(): boolean {
    const path = this.currentPath();
    return path === '/' || (path.startsWith('/flow') && !this.isActivePath('/flow/message-sender'));
  }

  isApisActive(): boolean {
    return this.isApisPath(this.currentUrl());
  }

  /** The APIs list, and every page of a single API, but not APIs → Send. */
  isApiListActive(): boolean {
    return this.isActivePath('/rest-apis') && !this.isActivePath('/rest-apis/send');
  }

  isMapperActive(): boolean {
    return this.isMapperPath(this.currentUrl());
  }

  isMapperListActive(): boolean {
    return this.isActivePath('/mappers');
  }

  isActivePath(path: string, exact = false): boolean {
    const current = this.currentPath();
    if (exact) {
      return current === path;
    }
    return current === path || current.startsWith(`${path}/`);
  }

  /** The brokers list and its detail pages, but not the pages reached from Send or Queues & Topics. */
  isBrokerManageActive(): boolean {
    return this.isActivePath('/broker') && !this.isBrokerSendActive() && !this.isActivePath('/broker/browser');
  }

  isBrokerSendActive(): boolean {
    return this.isActivePath('/broker/sender');
  }

  /** Queues and topics, plus the message browser which is opened from an endpoint row. */
  isEndpointsActive(): boolean {
    return this.isActivePath('/queue') || this.isActivePath('/topic') || this.isActivePath('/broker/browser');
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

  toggleFlows(): void {
    this.layout.toggleMenu('flows');
  }

  toggleApis(): void {
    this.layout.toggleMenu('apis');
  }

  toggleMapper(): void {
    this.layout.toggleMenu('mapper');
  }

  toggleBroker(): void {
    this.layout.toggleMenu('broker');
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
      flows: this.isFlowsPath(url),
      apis: this.isApisPath(url),
      mapper: this.isMapperPath(url),
      broker: this.isBrokerPath(url),
      api: this.isApiPath(url),
      admin: this.isAdminPath(url),
      account: this.isAccountPath(url),
    });
  }

  private currentPath(): string {
    return this.currentUrl().split('?')[0];
  }

  private isFlowsPath(url: string): boolean {
    const path = url.split('?')[0];
    return path === '/' || path.startsWith('/flow') || path.startsWith('/environment-variables');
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
    return (
      url.startsWith('/admin') || url.startsWith('/user-management') || url.startsWith('/integration') || url.startsWith('/certificate')
    );
  }

  private isAccountPath(url: string): boolean {
    const path = url.split('?')[0];
    return path.startsWith('/account/settings') || path.startsWith('/account/password') || path.startsWith('/account/register');
  }
}
