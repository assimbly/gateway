import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { Account, AccountService } from 'app/core/auth';
import { ThemeService } from 'app/core/theme';
import { LayoutService } from 'app/layouts/main/layout.service';
import { ProfileInfo } from 'app/layouts/profiles/profile-info.model';
import { ProfileService } from 'app/layouts/profiles/profile.service';
import { LoginService } from 'app/login/login.service';

import Navbar from './navbar';

function stubMatchMedia(matches = true): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }),
  });
}

describe('Navbar Component', () => {
  let comp: Navbar;
  let fixture: ComponentFixture<Navbar>;
  let accountService: AccountService;
  let profileService: ProfileService;
  let layoutService: LayoutService;
  const account: Account = {
    activated: true,
    authorities: [],
    email: '',
    firstName: 'John',
    lastName: 'Doe',
    login: 'john.doe',
    imageUrl: '',
    themePreference: 'SYSTEM',
  };

  beforeEach(() => {
    stubMatchMedia(true);
    localStorage.removeItem(LayoutService.STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), LoginService],
    });
  });

  beforeEach(() => {
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(Navbar);
    comp = fixture.componentInstance;
    accountService = TestBed.inject(AccountService);
    profileService = TestBed.inject(ProfileService);
    layoutService = TestBed.inject(LayoutService);
  });

  it('should call profileService.getProfileInfo on init', () => {
    // GIVEN
    jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of(new ProfileInfo()));

    // WHEN
    comp.ngOnInit();

    // THEN
    expect(profileService.getProfileInfo).toHaveBeenCalled();
  });

  it('should hold current authenticated user in variable account', () => {
    // WHEN
    comp.ngOnInit();

    // THEN
    expect(comp.account()).toBeNull();

    // WHEN
    accountService.authenticate(account);

    // THEN
    expect(comp.account()).toEqual(account);

    // WHEN
    accountService.authenticate(null);

    // THEN
    expect(comp.account()).toBeNull();
  });

  it('should hold current authenticated user in variable account if user is authenticated before page load', () => {
    // GIVEN
    accountService.authenticate(account);

    // WHEN
    comp.ngOnInit();

    // THEN
    expect(comp.account()).toEqual(account);

    // WHEN
    accountService.authenticate(null);

    // THEN
    expect(comp.account()).toBeNull();
  });

  it('should close the mobile overlay when collapseNavbar is called', () => {
    layoutService.toggleMobile();
    expect(layoutService.mobileOpen()).toBe(true);

    comp.collapseNavbar();

    expect(layoutService.mobileOpen()).toBe(false);
  });

  it('should show the sidebar only when authenticated', () => {
    expect(comp.sidebarVisible()).toBe(false);

    accountService.authenticate(account);

    expect(comp.sidebarVisible()).toBe(true);
    expect(comp.sidebarInert()).toBe(false);
  });

  it('should hide the sidebar while the user still has to replace a default password', () => {
    accountService.authenticate({ ...account, passwordChangeRequired: true });

    expect(comp.sidebarVisible()).toBe(false);
  });

  it('should treat flows and admin child routes as active', () => {
    expect(comp.isFlowsActive()).toBe(true);
    expect(comp.isFlowListActive()).toBe(true);
    expect(comp.isAdminActive()).toBe(false);
    expect(comp.isActivePath('/broker')).toBe(false);
    expect(comp.isActivePath('/queue')).toBe(false);
    expect(comp.isActivePath('/admin/metrics')).toBe(false);
  });

  it('should treat both queue and topic routes as the Queues & Topics entry', () => {
    const currentPath = jest.spyOn(comp as any, 'currentPath');

    currentPath.mockReturnValue('/queue');
    expect(comp.isEndpointsActive()).toBe(true);

    currentPath.mockReturnValue('/topic/new');
    expect(comp.isEndpointsActive()).toBe(true);

    currentPath.mockReturnValue('/broker');
    expect(comp.isEndpointsActive()).toBe(false);
  });

  it('should highlight only one broker submenu item per route', () => {
    const currentPath = jest.spyOn(comp as any, 'currentPath');
    const active = () => [comp.isBrokerManageActive(), comp.isBrokerSendActive(), comp.isEndpointsActive()];

    currentPath.mockReturnValue('/broker');
    expect(active()).toEqual([true, false, false]);

    currentPath.mockReturnValue('/broker/1/edit');
    expect(active()).toEqual([true, false, false]);

    currentPath.mockReturnValue('/broker/sender/message-sender');
    expect(active()).toEqual([false, true, false]);

    currentPath.mockReturnValue('/broker/browser/message-browser');
    expect(active()).toEqual([false, false, true]);

    currentPath.mockReturnValue('/queue');
    expect(active()).toEqual([false, false, true]);
  });

  it('should show Manage, Send and Queues & Topics in the broker menu in that order', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const labels = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#broker-menu-items span')).map((span: HTMLElement) =>
      span.textContent?.trim(),
    );
    expect(labels).toEqual(['Manage', 'Send', 'Queues & Topics']);

    const sendLink: HTMLAnchorElement = fixture.nativeElement.querySelectorAll('#broker-menu-items a')[1];
    expect(sendLink.getAttribute('href')).toBe('/broker/sender/message-sender');
  });

  it('should show a single Queues & Topics entry instead of Queues and Topics in the broker menu', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const labels = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#broker-menu-items span')).map((span: HTMLElement) =>
      span.textContent?.trim(),
    );
    expect(labels).toContain('Queues & Topics');
    expect(labels).not.toContain('Queues');
    expect(labels).not.toContain('Topics');
  });

  it('should highlight the Manage submenu item on the home route', () => {
    accountService.authenticate(account);
    fixture.detectChanges();

    const flowsLink: HTMLElement = fixture.nativeElement.querySelector('#flows-menu-items a');
    expect(flowsLink.textContent).toContain('Manage');
    expect(flowsLink.classList.contains('active')).toBe(true);
  });

  it('should label the environment variables submenu item as Variables', () => {
    accountService.authenticate(account);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('#flows-menu').click();
    fixture.detectChanges();

    const labels = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#flows-menu-items span')).map((span: HTMLElement) =>
      span.textContent?.trim(),
    );
    expect(labels).toContain('Variables');
    expect(labels).not.toContain('Environment Variables');
  });

  it('should label the message sender submenu item as Send, for admins only as its page requires', () => {
    const labels = (): (string | undefined)[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#flows-menu-items span')).map((span: HTMLElement) =>
        span.textContent?.trim(),
      );

    accountService.authenticate(account);
    fixture.detectChanges();
    expect(labels()).not.toContain('Send');

    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();
    expect(labels()).toContain('Send');
    expect(labels()).not.toContain('Test message');
  });

  it('should keep the flows submenu expanded on the Flows list route', () => {
    expect(comp.flowsExpanded()).toBe(true);
    expect(comp.isFlowListActive()).toBe(true);
    expect(comp.brokerExpanded()).toBe(false);
    expect(comp.adminExpanded()).toBe(false);
    expect(comp.accountExpanded()).toBe(false);
  });

  it('should keep the manually opened menu open when the navbar is recreated', () => {
    comp.toggleAdmin();

    fixture.destroy();
    fixture = TestBed.createComponent(Navbar);
    comp = fixture.componentInstance;

    expect(comp.flowsExpanded()).toBe(false);
    expect(comp.adminExpanded()).toBe(true);
  });

  it('should collapse the other submenus when one opens', () => {
    expect(comp.flowsExpanded()).toBe(true);

    comp.toggleBroker();
    expect(comp.flowsExpanded()).toBe(false);
    expect(comp.brokerExpanded()).toBe(true);

    comp.toggleAdmin();
    expect(comp.brokerExpanded()).toBe(false);
    expect(comp.adminExpanded()).toBe(true);

    comp.toggleAccount();
    expect(comp.adminExpanded()).toBe(false);
    expect(comp.accountExpanded()).toBe(true);

    comp.toggleAccount();
    expect(comp.accountExpanded()).toBe(false);
  });

  it('should group the Administration links under System and Diagnostics', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const items = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('#admin-menu-items > *')).map(item =>
      item.textContent?.trim(),
    );
    expect(items.slice(0, 5)).toEqual(['System', 'Gateways', 'Certificates', 'Users', 'Configuration']);
    const diagnostics = items.indexOf('Diagnostics');
    expect(diagnostics).toBeGreaterThan(4);
    const database = items.indexOf('Database');
    if (database !== -1) {
      expect(database).toBeLessThan(diagnostics);
    }
    expect(items.indexOf('Log viewer')).toBeGreaterThan(diagnostics);
    expect(items).toContain('Log levels');
  });

  it('should show the API definitions under API Explorer instead of Administration', () => {
    jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const links = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('#api-menu-items a'));
    expect(links.map(link => link.textContent?.trim())).toEqual([
      'Flows',
      'Broker',
      'Configuration',
      'Resources',
      'Observability',
      'Management',
      'All endpoints',
    ]);
    expect(links[1].getAttribute('href')).toBe('/explorer/broker');
    expect(fixture.nativeElement.querySelector('#admin-menu-items a[href="/admin/docs"]')).toBeNull();
  });

  it('should show API Explorer only to admins with the api-docs profile', () => {
    jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
    accountService.authenticate(account);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#api-menu')).toBeNull();

    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    comp.openAPIEnabled.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#api-menu')).toBeNull();
  });

  it('should treat API Explorer routes as its own group', () => {
    const currentUrl = jest.spyOn(comp, 'currentUrl');

    currentUrl.mockReturnValue('/explorer/broker');
    expect(comp.isApiActive()).toBe(true);
    expect(comp.isAdminActive()).toBe(false);
    expect(comp.isActivePath('/explorer/broker')).toBe(true);
    expect(comp.isActivePath('/explorer/integration')).toBe(false);

    currentUrl.mockReturnValue('/admin/metrics');
    expect(comp.isApiActive()).toBe(false);
  });

  it('should collapse the other submenus when API Explorer opens', () => {
    comp.toggleApi();
    expect(comp.flowsExpanded()).toBe(false);
    expect(comp.apiExpanded()).toBe(true);

    comp.toggleAdmin();
    expect(comp.apiExpanded()).toBe(false);
  });

  it('should hide submenu items until the group is expanded', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const flowsMenu: HTMLElement = fixture.nativeElement.querySelector('#flows-menu-items');
    const brokerMenu: HTMLElement = fixture.nativeElement.querySelector('#broker-menu-items');
    const adminMenu: HTMLElement = fixture.nativeElement.querySelector('#admin-menu-items');
    const accountMenu: HTMLElement = fixture.nativeElement.querySelector('#account-menu-items');

    expect(flowsMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(false);
    expect(brokerMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
    expect(adminMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
    expect(accountMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);

    fixture.nativeElement.querySelector('#admin-menu').click();
    fixture.detectChanges();

    expect(flowsMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
    expect(brokerMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
    expect(adminMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(false);
    expect(accountMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
  });

  it('should have an APIs group with Manage and Send, like Flows and Broker, and no Import entry in the sidebar', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#apis-menu').textContent.trim()).toBe('APIs');
    const apiLinks = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('#apis-menu-items a')).map(link => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
    expect(apiLinks).toEqual([
      ['Manage', '/rest-apis'],
      ['Send', '/rest-apis/send'],
    ]);
    const labels = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('nav .app-sidebar__link')).map(link =>
      link.textContent?.trim(),
    );
    expect(labels).not.toContain('Import');
  });

  it('should show every signed-in user the Upgrade to Fluxygen link', () => {
    accountService.authenticate(account);
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="fluxygen"]');
    expect(link.textContent?.trim()).toBe('Upgrade to Fluxygen');
    expect(link.getAttribute('href')).toBe('/fluxygen');
  });

  it('should render the light or dark logo as the Gateway icon', () => {
    accountService.authenticate(account);
    const theme = TestBed.inject(ThemeService);
    theme.setPreference('LIGHT');
    fixture.detectChanges();

    const icon: HTMLImageElement = fixture.nativeElement.querySelector('.app-sidebar__brand-icon');
    expect(icon).toBeTruthy();
    expect(icon.getAttribute('src')).toBe('logo_lightmode.svg');

    theme.setPreference('DARK');
    fixture.detectChanges();
    expect(icon.getAttribute('src')).toBe('logo_darkmode.svg');
  });
});
