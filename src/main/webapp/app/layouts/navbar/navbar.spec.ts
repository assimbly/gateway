import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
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
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';

import ExplorerTree from 'app/layouts/explorer/explorer-tree';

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

/** The categories with the entries nested under them, as the sidebar draws them. */
function allCategories(navbar: Navbar) {
  return navbar.categories.flatMap(category => [category, ...(category.children ?? [])]);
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
    localStorage.removeItem(LayoutService.MODE_STORAGE_KEY);
    // these tests are about the whole menu; the simple sidebar has its own block
    localStorage.setItem(LayoutService.SHOW_ALL_STORAGE_KEY, 'true');
    configure();
  });

  beforeEach(() => createNavbar());

  afterEach(() => localStorage.removeItem(LayoutService.SHOW_ALL_STORAGE_KEY));

  function configure(): void {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), LoginService],
    });
  }

  function createNavbar(): void {
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    fixture = TestBed.createComponent(Navbar);
    comp = fixture.componentInstance;
    accountService = TestBed.inject(AccountService);
    profileService = TestBed.inject(ProfileService);
    layoutService = TestBed.inject(LayoutService);
  }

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

  it('should link each integration category straight to its page, without submenus', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const categories = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('nav > a.app-sidebar__link')).map(link => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
    expect(categories).toEqual([
      ['Integrations', '/integrations'],
      ['Flows', '/flow'],
      ['Steps', '/steps'],
      ['APIs', '/rest-apis'],
      ['Mappers', '/mappers'],
      ['Scripts', '/scripts'],
    ]);
  });

  describe('Manage', () => {
    const links = (): (string | null | undefined)[][] =>
      Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('#manage-menu-items a')).map(link => [
        link.textContent?.trim(),
        link.getAttribute('href'),
      ]);

    it('holds the Broker, Connections, Certificates, the Gateway settings, Send and Variables for an admin', () => {
      accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('#manage-menu').textContent.trim()).toBe('Manage');
      expect(links()).toEqual([
        ['Broker', '/broker'],
        ['Connections', '/connection'],
        ['Certificates', '/certificate'],
        ['Gateway', '/gateway-settings'],
        ['Send', '/flow/message-sender'],
        ['Variables', '/environment-variables'],
      ]);
    });

    it('leaves out Certificates, the Gateway settings and Send for a user without the Admin role', () => {
      accountService.authenticate(account);
      fixture.detectChanges();

      expect(links().map(([label]) => label)).toEqual(['Broker', 'Connections', 'Variables']);
    });

    it('stays closed until it is clicked, and opens by itself on one of its pages', () => {
      accountService.authenticate(account);
      fixture.detectChanges();
      const items: HTMLElement = fixture.nativeElement.querySelector('#manage-menu-items');
      expect(items.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);

      fixture.nativeElement.querySelector('#manage-menu').click();
      fixture.detectChanges();
      expect(items.classList.contains('app-sidebar__subnav--collapsed')).toBe(false);

      comp.toggleManage();
      layoutService.syncMenuExpansion({ manage: true, api: false, admin: false, account: false });
      expect(comp.manageExpanded()).toBe(true);
    });

    it('highlights the entry of the page, and of the pages that page opens', () => {
      const currentUrl = jest.spyOn(comp, 'currentUrl');
      const highlighted = (url: string): string[] => {
        currentUrl.mockReturnValue(url);
        expect(comp.isManageActive()).toBe(true);
        return comp
          .manageLinks()
          .filter(link => comp.isManageLinkActive(link))
          .map(link => link.label);
      };
      accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });

      for (const url of ['/broker', '/broker/sender/message-sender', '/queue', '/topic/new', '/broker/browser/message-browser']) {
        expect(highlighted(url)).toEqual(['Broker']);
      }
      for (const url of ['/connection', '/connection/new', '/connection/3/edit']) {
        expect(highlighted(url)).toEqual(['Connections']);
      }
      expect(highlighted('/certificate/new')).toEqual(['Certificates']);
      expect(highlighted('/gateway-settings')).toEqual(['Gateway']);
      expect(highlighted('/flow/message-sender?flowId=1')).toEqual(['Send']);
      expect(highlighted('/environment-variables/2/edit')).toEqual(['Variables']);

      currentUrl.mockReturnValue('/flow');
      expect(comp.isManageActive()).toBe(false);
    });

    it('shows as one icon with its pages in a menu when the sidebar is collapsed', () => {
      accountService.authenticate(account);
      layoutService.toggleCollapsed();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('#manage-menu').getAttribute('aria-label')).toBe('Manage');
      expect(fixture.nativeElement.querySelector('#manage-menu-items')).toBeNull();
    });
  });

  it('should keep a category highlighted on the pages that its page opens', () => {
    const currentUrl = jest.spyOn(comp, 'currentUrl');
    const highlighted = (url: string): string[] => {
      currentUrl.mockReturnValue(url);
      return allCategories(comp)
        .filter(category => category.active())
        .map(category => category.label);
    };

    expect(highlighted('/integrations')).toEqual(['Integrations']);
    for (const url of ['/flow', '/flow/edit/1', '/flow/3/stats']) {
      expect(highlighted(url)).toEqual(['Flows']);
    }
    // Send and Variables have their own entry under Manage.
    for (const url of ['/flow/message-sender?flowId=1', '/environment-variables']) {
      expect(highlighted(url)).toEqual([]);
    }
    // The start page sends the user on to the Integrations.
    expect(highlighted('/')).toEqual([]);
    for (const url of ['/rest-apis', '/rest-apis/send']) {
      expect(highlighted(url)).toEqual(['APIs']);
    }
    expect(highlighted('/mappers/3/edit')).toEqual(['Mappers']);
    expect(highlighted('/admin/metrics')).toEqual([]);
  });

  it('should highlight Scripts on the Scripts and the Script editor, and Flows for every Flow, a Script Flow too', () => {
    const currentUrl = jest.spyOn(comp, 'currentUrl');
    const highlighted = (url: string): string[] => {
      currentUrl.mockReturnValue(url);
      return allCategories(comp)
        .filter(category => category.active())
        .map(category => category.label);
    };

    for (const url of ['/scripts', '/scripts/4', '/scripts/new?language=python&flow=5']) {
      expect(highlighted(url)).toEqual(['Scripts']);
    }
    for (const url of [
      '/flow',
      '/flow/editor/5?mode=edit&editor=flow',
      '/flow?integration=2',
      '/flow?editor=script',
      '/flow/editor/5?mode=edit&editor=script',
    ]) {
      expect(highlighted(url)).toEqual(['Flows']);
    }
  });

  it('should highlight Steps on its own pages only, and leave APIs, Mappers and Scripts their own highlight', () => {
    const currentUrl = jest.spyOn(comp, 'currentUrl');
    const highlighted = (url: string): string[] => {
      currentUrl.mockReturnValue(url);
      return allCategories(comp)
        .filter(category => category.active())
        .map(category => category.label);
    };

    for (const url of ['/steps', '/steps/file', '/steps?tab=sink']) {
      expect(highlighted(url)).toEqual(['Steps']);
    }
    expect(highlighted('/mappers')).toEqual(['Mappers']);
    expect(highlighted('/mappers/1')).toEqual(['Mappers']);
    expect(highlighted('/rest-apis')).toEqual(['APIs']);
    expect(highlighted('/scripts/4')).toEqual(['Scripts']);
    expect(highlighted('/stepsfoo')).toEqual([]);
  });

  it('should indent APIs, Mappers and Scripts under Steps with the sidebar open, and show them as plain icons when collapsed', () => {
    accountService.authenticate(account);
    fixture.detectChanges();

    const steps: HTMLAnchorElement = fixture.nativeElement.querySelector('#steps-menu');
    expect(steps.getAttribute('href')).toBe('/steps');
    expect(steps.classList.contains('app-sidebar__link--nested')).toBe(false);
    const nested = (): boolean[] =>
      ['#apis-menu', '#mapper-menu', '#scripts-menu'].map(id =>
        fixture.nativeElement.querySelector(id).classList.contains('app-sidebar__link--nested'),
      );
    expect(nested()).toEqual([true, true, true]);

    layoutService.toggleCollapsed();
    fixture.detectChanges();

    expect(nested()).toEqual([false, false, false]);
    const mappers: HTMLAnchorElement = fixture.nativeElement.querySelector('#mapper-menu');
    expect(mappers.getAttribute('aria-label')).toBe('Mappers');
    expect(mappers.getAttribute('href')).toBe('/mappers');
    expect(fixture.nativeElement.querySelector('#steps-menu').getAttribute('aria-label')).toBe('Steps');
  });

  it('should name a category in a tooltip instead of a label when the sidebar shows icons only', () => {
    accountService.authenticate(account);
    layoutService.toggleCollapsed();
    fixture.detectChanges();

    const flows: HTMLAnchorElement = fixture.nativeElement.querySelector('#flows-menu');
    expect(flows.getAttribute('aria-label')).toBe('Flows');
    expect(flows.querySelector('.app-sidebar__label')).toBeNull();
    const scripts: HTMLAnchorElement = fixture.nativeElement.querySelector('#scripts-menu');
    expect(scripts.getAttribute('aria-label')).toBe('Scripts');
    expect(scripts.getAttribute('href')).toBe('/scripts');
  });

  it('should keep the manually opened menu open when the navbar is recreated', () => {
    comp.toggleAdmin();

    fixture.destroy();
    fixture = TestBed.createComponent(Navbar);
    comp = fixture.componentInstance;

    expect(comp.adminExpanded()).toBe(true);
  });

  it('should collapse the other submenus when one opens', () => {
    comp.toggleAdmin();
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
    expect(items.slice(0, 3)).toEqual(['System', 'Users', 'Configuration']);
    // They moved to Manage.
    for (const moved of ['/gateway-settings', '/certificate']) {
      expect(fixture.nativeElement.querySelector(`#admin-menu-items a[href="${moved}"]`)).toBeNull();
    }
    const diagnostics = items.indexOf('Diagnostics');
    expect(diagnostics).toBeGreaterThan(2);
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

  it('should draw one line, between the three levels and Manage, with Administration and the Gateway REST API after Manage', () => {
    jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const nav: HTMLElement = fixture.nativeElement.querySelector('nav');
    const items = Array.from<HTMLElement>(nav.children as HTMLCollectionOf<HTMLElement>).map(
      item => item.dataset['cy'] ?? item.textContent?.trim(),
    );
    expect(items).toEqual(['Integrations', 'Flows', 'Steps', 'APIs', 'Mappers', 'Scripts', 'manageMenu', 'adminMenu', 'apiMenu']);
    const divided = Array.from<HTMLElement>(nav.querySelectorAll('.app-sidebar__group--divided, [role="separator"]')).map(
      item => item.dataset['cy'],
    );
    expect(divided).toEqual(['manageMenu']);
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

  it('should count the Gateway settings and Certificates as Manage, not as Administration or Integrations', () => {
    const currentUrl = jest.spyOn(comp, 'currentUrl');

    for (const url of ['/gateway-settings', '/certificate']) {
      currentUrl.mockReturnValue(url);
      expect(comp.isManageActive()).toBe(true);
      expect(comp.isAdminActive()).toBe(false);
      expect(comp.isIntegrationsActive()).toBe(false);
    }
    currentUrl.mockReturnValue('/user-management');
    expect(comp.isAdminActive()).toBe(true);
    currentUrl.mockReturnValue('/integrations');
    expect(comp.isManageActive()).toBe(false);
    expect(comp.isIntegrationsActive()).toBe(true);
  });

  it('should collapse the other submenus when API Explorer opens', () => {
    comp.toggleAdmin();
    comp.toggleApi();
    expect(comp.adminExpanded()).toBe(false);
    expect(comp.apiExpanded()).toBe(true);

    comp.toggleAdmin();
    expect(comp.apiExpanded()).toBe(false);
  });

  it('should hide submenu items until the group is expanded', () => {
    accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
    fixture.detectChanges();

    const adminMenu: HTMLElement = fixture.nativeElement.querySelector('#admin-menu-items');
    const accountMenu: HTMLElement = fixture.nativeElement.querySelector('#account-menu-items');

    expect(adminMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
    expect(accountMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);

    fixture.nativeElement.querySelector('#admin-menu').click();
    fixture.detectChanges();

    expect(adminMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(false);
    expect(accountMenu.classList.contains('app-sidebar__subnav--collapsed')).toBe(true);
  });

  it('should show every signed-in user the Upgrade to Fluxygen link', () => {
    accountService.authenticate(account);
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="fluxygen"]');
    expect(link.textContent?.trim()).toBe('Upgrade to Fluxygen');
    expect(link.getAttribute('href')).toBe('/fluxygen');
  });

  describe('the Menu | Explorer switch', () => {
    const query = (selector: string): HTMLElement | null => fixture.nativeElement.querySelector(selector);
    const pressed = (): (string | null)[] =>
      ['sidebar-mode-menu', 'sidebar-mode-explorer'].map(cy => query(`[data-cy="${cy}"]`)!.getAttribute('aria-pressed'));

    afterEach(() => localStorage.removeItem(LayoutService.MODE_STORAGE_KEY));

    it('shows a signed-in user the switch under the header, the Menu chosen', () => {
      fixture.detectChanges();
      expect(query('[data-cy="sidebar-mode-menu"]')).toBeNull();

      accountService.authenticate(account);
      fixture.detectChanges();

      const group = query('.app-sidebar__mode')!;
      expect(group.getAttribute('role')).toBe('group');
      expect(group.getAttribute('aria-label')).toBe('Sidebar');
      expect(Array.from(group.querySelectorAll('button')).map(button => button.textContent?.trim())).toEqual(['Menu', 'Explorer']);
      expect(pressed()).toEqual(['true', 'false']);
    });

    it('puts the tree in place of the categories, Manage, Administration and the Gateway REST API, and keeps Tutorials and Account', () => {
      jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
      accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
      fixture.detectChanges();

      query('[data-cy="sidebar-mode-explorer"]')!.click();
      fixture.detectChanges();

      expect(pressed()).toEqual(['false', 'true']);
      expect(layoutService.sidebarMode()).toBe('explorer');
      expect(query('nav [data-cy="explorer-tree"]')).not.toBeNull();
      const menu = [
        '#integrations-menu',
        '#flows-menu',
        '#scripts-menu',
        '[data-cy="manageMenu"]',
        '[data-cy="adminMenu"]',
        '[data-cy="apiMenu"]',
      ];
      for (const selector of menu) {
        expect(query(selector)).toBeNull();
      }
      expect(query('[data-cy="fluxygen"]')).not.toBeNull();
      expect(query('[data-cy="accountMenu"]')).not.toBeNull();

      query('[data-cy="sidebar-mode-menu"]')!.click();
      fixture.detectChanges();
      expect(query('nav [data-cy="explorer-tree"]')).toBeNull();
      expect(query('#integrations-menu')).not.toBeNull();
    });

    it("shows the Menu's icons when collapsed to icons, whatever the mode, and the Explorer again when expanded", () => {
      accountService.authenticate(account);
      layoutService.setSidebarMode('explorer');
      layoutService.toggleCollapsed();
      fixture.detectChanges();

      expect(query('[data-cy="sidebar-mode-menu"]')).toBeNull();
      expect(query('[data-cy="explorer-tree"]')).toBeNull();
      expect(query('#flows-menu')!.getAttribute('aria-label')).toBe('Flows');

      layoutService.toggleCollapsed();
      fixture.detectChanges();
      expect(query('[data-cy="explorer-tree"]')).not.toBeNull();
      expect(query('#flows-menu')).toBeNull();
    });

    describe('while the tutorial panel is open', () => {
      const reason = 'The tutorials follow the Menu. Close the tutorial to use the Explorer.';
      const explorerButton = (): HTMLButtonElement => query('[data-cy="sidebar-mode-explorer"]') as HTMLButtonElement;
      let tutorialPanel: TutorialPanelState;

      beforeEach(() => {
        tutorialPanel = TestBed.inject(TutorialPanelState);
        tutorialPanel.show();
      });

      afterEach(() => localStorage.removeItem(TutorialPanelState.STORAGE_KEY));

      it('shows the Menu in place of a chosen Explorer, keeps the Explorer stored and brings it back when the panel closes', () => {
        jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
        accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
        layoutService.setSidebarMode('explorer');
        fixture.detectChanges();

        expect(query('[data-cy="explorer-tree"]')).toBeNull();
        for (const selector of ['#integrations-menu', '#flows-menu', '[data-cy="adminMenu"]', '#api-menu']) {
          expect(query(selector)).not.toBeNull();
        }
        expect(pressed()).toEqual(['true', 'false']);
        expect(explorerButton().disabled).toBe(true);
        expect(explorerButton().title).toBe(reason);
        expect(layoutService.sidebarMode()).toBe('explorer');
        expect(localStorage.getItem(LayoutService.MODE_STORAGE_KEY)).toBe('explorer');

        tutorialPanel.close();
        fixture.detectChanges();

        expect(query('nav [data-cy="explorer-tree"]')).not.toBeNull();
        expect(query('#flows-menu')).toBeNull();
        expect(pressed()).toEqual(['false', 'true']);
        expect(explorerButton().disabled).toBe(false);
        expect(explorerButton().title).toBe('');
      });

      it('with the Menu chosen, changes nothing but switching the Explorer button off', () => {
        accountService.authenticate(account);
        fixture.detectChanges();

        expect(query('[data-cy="explorer-tree"]')).toBeNull();
        expect(query('#flows-menu')).not.toBeNull();
        expect(pressed()).toEqual(['true', 'false']);
        expect((query('[data-cy="sidebar-mode-menu"]') as HTMLButtonElement).disabled).toBe(false);
        expect(explorerButton().disabled).toBe(true);
        expect(explorerButton().title).toBe(reason);
        expect(layoutService.sidebarMode()).toBe('menu');
      });
    });
  });

  it('should close the panel over the page when a page opens from the Explorer, as from a link of the Menu', () => {
    stubMatchMedia(false);
    accountService.authenticate(account);
    layoutService.setSidebarMode('explorer');
    layoutService.toggleMobile();
    fixture.detectChanges();

    fixture.debugElement.query(By.directive(ExplorerTree)).componentInstance.opened.emit();

    expect(layoutService.mobileOpen()).toBe(false);
    localStorage.removeItem(LayoutService.MODE_STORAGE_KEY);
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

  describe('the simple sidebar', () => {
    const query = (selector: string): HTMLElement | null => fixture.nativeElement.querySelector(selector);
    const showAllSwitch = (): HTMLButtonElement => query('[data-cy="sidebar-show-all"]') as HTMLButtonElement;
    const navItems = (): (string | undefined)[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelector('nav').children).map(
        item => item.dataset['cy'] ?? item.textContent?.trim(),
      );
    const hidden = ['#flows-menu', '#steps-menu', '#apis-menu', '[data-cy="manageMenu"]', '[data-cy="adminMenu"]', '[data-cy="apiMenu"]'];

    /** The Layout reads the stored choice when it is made, so the navbar is made again after the storage is set. */
    function openAs(stored: Record<string, string>): void {
      fixture.destroy();
      TestBed.resetTestingModule();
      localStorage.removeItem(LayoutService.SHOW_ALL_STORAGE_KEY);
      Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));
      configure();
      createNavbar();
      jest.spyOn(profileService, 'getProfileInfo').mockReturnValue(of({ openAPIEnabled: true }));
      accountService.authenticate({ ...account, authorities: ['ROLE_ADMIN'] });
      fixture.detectChanges();
    }

    afterEach(() => {
      localStorage.removeItem(LayoutService.MODE_STORAGE_KEY);
      localStorage.removeItem(TutorialPanelState.STORAGE_KEY);
    });

    it('shows a new user only the Integrations, with Tutorials, the switch, Upgrade to Fluxygen and Account', () => {
      openAs({});

      expect(navItems()).toEqual(['Integrations']);
      for (const selector of [...hidden, '[data-cy="sidebar-mode-menu"]', '[data-cy="sidebar-mode-explorer"]']) {
        expect(query(selector)).toBeNull();
      }
      for (const cy of ['tutorials', 'fluxygen', 'accountMenu']) {
        expect(query(`[data-cy="${cy}"]`)).not.toBeNull();
      }
      expect(showAllSwitch().getAttribute('role')).toBe('switch');
      expect(showAllSwitch().getAttribute('aria-checked')).toBe('false');
      expect(showAllSwitch().textContent?.trim()).toBe('Show all');
    });

    it('brings the whole menu back when the switch is clicked, and remembers it', () => {
      openAs({});

      showAllSwitch().click();
      fixture.detectChanges();

      expect(navItems()).toEqual(['Integrations', 'Flows', 'Steps', 'APIs', 'Mappers', 'Scripts', 'manageMenu', 'adminMenu', 'apiMenu']);
      expect(query('[data-cy="sidebar-mode-explorer"]')).not.toBeNull();
      expect(showAllSwitch().getAttribute('aria-checked')).toBe('true');
      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('true');
    });

    it('shows no Explorer, and keeps the Explorer stored for when everything shows', () => {
      openAs({ [LayoutService.SHOW_ALL_STORAGE_KEY]: 'false', [LayoutService.MODE_STORAGE_KEY]: 'explorer' });

      expect(query('jhi-explorer-tree')).toBeNull();
      expect(navItems()).toEqual(['Integrations']);
      expect(layoutService.sidebarMode()).toBe('explorer');
      expect(localStorage.getItem(LayoutService.MODE_STORAGE_KEY)).toBe('explorer');
    });

    it('shows the whole menu while a tutorial beyond the first track is open, without changing the choice', () => {
      openAs({});
      const tutorialPanel = TestBed.inject(TutorialPanelState);
      tutorialPanel.show();
      tutorialPanel.wholeMenu.set(true);
      fixture.detectChanges();

      for (const selector of hidden) {
        expect(query(selector)).not.toBeNull();
      }
      expect(showAllSwitch().getAttribute('aria-checked')).toBe('true');
      expect(showAllSwitch().disabled).toBe(true);
      expect(showAllSwitch().title).toContain('Close the tutorial');
      expect(layoutService.showAll()).toBe(false);
      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('false');

      tutorialPanel.close();
      fixture.detectChanges();
      expect(navItems()).toEqual(['Integrations']);
      expect(showAllSwitch().disabled).toBe(false);
    });

    it('stays simple while a tutorial of the first track is open', () => {
      openAs({});
      TestBed.inject(TutorialPanelState).show();
      fixture.detectChanges();

      expect(navItems()).toEqual(['Integrations']);
      expect(showAllSwitch().getAttribute('aria-checked')).toBe('false');
      expect(showAllSwitch().disabled).toBe(false);
    });
  });
});
