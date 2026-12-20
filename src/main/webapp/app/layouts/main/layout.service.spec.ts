import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { LayoutService } from './layout.service';

function stubMatchMedia(matches: boolean): void {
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

describe('LayoutService', () => {
  afterEach(() => {
    localStorage.removeItem(LayoutService.STORAGE_KEY);
    TestBed.resetTestingModule();
  });

  describe('collapsed preference', () => {
    beforeEach(() => {
      stubMatchMedia(true);
      localStorage.removeItem(LayoutService.STORAGE_KEY);
      TestBed.configureTestingModule({
        providers: [provideRouter([])],
      });
    });

    it('defaults to expanded and persists collapsed preference', () => {
      const service = TestBed.inject(LayoutService);

      expect(service.collapsed()).toBe(false);
      expect(service.iconOnly()).toBe(false);

      service.toggleCollapsed();

      expect(service.collapsed()).toBe(true);
      expect(service.iconOnly()).toBe(true);
      expect(localStorage.getItem(LayoutService.STORAGE_KEY)).toBe('true');
    });

    it('collapses the other menus when a later route moves to another section', () => {
      const service = TestBed.inject(LayoutService);

      service.syncMenuExpansion({ manage: false, api: true, admin: false, account: false });
      service.syncMenuExpansion({ manage: false, api: false, admin: true, account: false });

      expect(service.apiExpanded()).toBe(false);
      expect(service.adminExpanded()).toBe(true);
      expect(service.accountExpanded()).toBe(false);
    });

    it('closes the open menu when the route leaves it for a page outside every menu, such as Flows', () => {
      const service = TestBed.inject(LayoutService);

      service.syncMenuExpansion({ manage: false, api: false, admin: true, account: false });
      expect(service.adminExpanded()).toBe(true);

      service.syncMenuExpansion({ manage: false, api: false, admin: false, account: false });
      expect(service.adminExpanded()).toBe(false);
    });

    it('opens Manage on one of its pages, in place of the menu that was open', () => {
      const service = TestBed.inject(LayoutService);

      service.syncMenuExpansion({ manage: false, api: false, admin: true, account: false });
      service.syncMenuExpansion({ manage: true, api: false, admin: false, account: false });

      expect(service.manageExpanded()).toBe(true);
      expect(service.adminExpanded()).toBe(false);
    });

    it('keeps a manually opened menu while the route stays outside every menu', () => {
      const service = TestBed.inject(LayoutService);

      service.syncMenuExpansion({ manage: false, api: false, admin: false, account: false });
      service.toggleMenu('admin');
      service.syncMenuExpansion({ manage: false, api: false, admin: false, account: false });

      expect(service.adminExpanded()).toBe(true);
    });

    it('opens one menu at a time and closes the open one when toggled again', () => {
      const service = TestBed.inject(LayoutService);

      service.toggleMenu('api');
      service.toggleMenu('admin');
      expect(service.apiExpanded()).toBe(false);
      expect(service.adminExpanded()).toBe(true);

      service.toggleMenu('admin');
      expect(service.adminExpanded()).toBe(false);
    });

    it('restores the collapsed preference from localStorage', () => {
      localStorage.setItem(LayoutService.STORAGE_KEY, 'true');
      const service = TestBed.inject(LayoutService);

      expect(service.collapsed()).toBe(true);
      expect(service.iconOnly()).toBe(true);
    });
  });

  describe('sidebar mode', () => {
    beforeEach(() => {
      stubMatchMedia(true);
      localStorage.removeItem(LayoutService.MODE_STORAGE_KEY);
      TestBed.configureTestingModule({
        providers: [provideRouter([])],
      });
    });

    afterEach(() => localStorage.removeItem(LayoutService.MODE_STORAGE_KEY));

    it('shows the Menu until the user chooses the Explorer, and remembers that choice', () => {
      const service = TestBed.inject(LayoutService);
      expect(service.sidebarMode()).toBe('menu');

      service.setSidebarMode('explorer');

      expect(service.sidebarMode()).toBe('explorer');
      expect(localStorage.getItem(LayoutService.MODE_STORAGE_KEY)).toBe('explorer');
    });

    it('opens with the stored mode, and the Menu for anything else stored', () => {
      localStorage.setItem(LayoutService.MODE_STORAGE_KEY, 'explorer');
      expect(TestBed.inject(LayoutService).sidebarMode()).toBe('explorer');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      localStorage.setItem(LayoutService.MODE_STORAGE_KEY, 'tree');
      expect(TestBed.inject(LayoutService).sidebarMode()).toBe('menu');
    });
  });

  describe('show all', () => {
    const keys = [LayoutService.STORAGE_KEY, LayoutService.MODE_STORAGE_KEY, LayoutService.SHOW_ALL_STORAGE_KEY];
    const freshService = (): LayoutService => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      return TestBed.inject(LayoutService);
    };

    beforeEach(() => {
      stubMatchMedia(true);
      keys.forEach(key => localStorage.removeItem(key));
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
    });

    afterEach(() => keys.forEach(key => localStorage.removeItem(key)));

    it('starts simple in a new browser, and stores that at once', () => {
      expect(TestBed.inject(LayoutService).showAll()).toBe(false);
      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('false');
    });

    it('remembers the choice for the next visit', () => {
      TestBed.inject(LayoutService).setShowAll(true);

      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('true');
      expect(freshService().showAll()).toBe(true);
    });

    it('keeps the whole menu for a browser that already stored a sidebar preference, and stores that', () => {
      localStorage.setItem(LayoutService.STORAGE_KEY, 'false');
      expect(TestBed.inject(LayoutService).showAll()).toBe(true);
      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('true');

      keys.forEach(key => localStorage.removeItem(key));
      localStorage.setItem(LayoutService.MODE_STORAGE_KEY, 'menu');
      expect(freshService().showAll()).toBe(true);
      expect(localStorage.getItem(LayoutService.SHOW_ALL_STORAGE_KEY)).toBe('true');
    });

    it('stays simple when that was stored, whatever else is stored', () => {
      localStorage.setItem(LayoutService.SHOW_ALL_STORAGE_KEY, 'false');
      localStorage.setItem(LayoutService.STORAGE_KEY, 'true');
      localStorage.setItem(LayoutService.MODE_STORAGE_KEY, 'explorer');

      expect(TestBed.inject(LayoutService).showAll()).toBe(false);
    });

    it('keeps a new user simple after collapsing the sidebar', () => {
      TestBed.inject(LayoutService).toggleCollapsed();

      expect(freshService().showAll()).toBe(false);
    });
  });

  describe('mobile overlay', () => {
    beforeEach(() => {
      stubMatchMedia(false);
      localStorage.removeItem(LayoutService.STORAGE_KEY);
      TestBed.configureTestingModule({
        providers: [provideRouter([])],
      });
    });

    it('toggles and closes the mobile overlay without persisting it', () => {
      const service = TestBed.inject(LayoutService);

      expect(service.isDesktop()).toBe(false);
      expect(service.iconOnly()).toBe(false);

      service.toggleMobile();
      expect(service.mobileOpen()).toBe(true);

      service.closeMobile();
      expect(service.mobileOpen()).toBe(false);
      expect(service.hamburgerFocusRequested()).toBe(true);
      expect(localStorage.getItem(LayoutService.STORAGE_KEY)).toBeNull();

      service.consumeHamburgerFocus();
      expect(service.hamburgerFocusRequested()).toBe(false);
    });

    it('closes the overlay on Escape', () => {
      const service = TestBed.inject(LayoutService);
      service.toggleMobile();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

      expect(service.mobileOpen()).toBe(false);
    });
  });
});
