import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { Observable, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import { ApiListComponent } from './api-list.component';
import { IApi } from './api.model';
import { ApiService } from './api.service';
import { HandlerFlowsService } from './handler-flows.service';

describe('APIs → Manage', () => {
  const customers: IApi = { id: 5, name: 'Customers', basePath: '/customers', operationCount: 0 };
  const account = signal<{ authorities: string[] } | null>(null);

  /** Opened by an Admin, unless it is given other authorities. */
  function open(
    apis: Observable<IApi[]>,
    states = new Map<number, unknown>(),
    authorities = ['ROLE_USER', 'ROLE_ADMIN'],
    stored: Record<string, string> = {},
  ): ComponentFixture<ApiListComponent> {
    localStorage.clear();
    Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));
    account.set({ authorities });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { query: () => apis } },
        { provide: HandlerFlowsService, useValue: { states: () => of(states) } },
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(ApiListComponent);
    fixture.detectChanges();
    return fixture;
  }

  const text = (fixture: ComponentFixture<ApiListComponent>): string => fixture.nativeElement.textContent;
  /** The toolbar's buttons by their text, or by their name when they show only an icon. */
  const toolbar = (fixture: ComponentFixture<ApiListComponent>): (string | null)[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn')).map(
      action => action.textContent!.trim() || action.getAttribute('aria-label'),
    );
  const asList = { apisView: 'list' };

  it('explains APIs when there is none yet', () => {
    const fixture = open(of([]));

    expect(text(fixture)).toContain('Design your first API');
  });

  it('says the APIs could not be loaded instead of offering to design the first one', () => {
    const fixture = open(throwError(() => new Error('down')));

    expect(fixture.componentInstance.showEmptyState).toBe(false);
    expect(text(fixture)).not.toContain('Design your first API');
    expect(text(fixture)).toContain('The APIs could not be loaded. Click Refresh to try again.');
  });

  it('shows the API status as a Flow row does: a dot in its colour and the status in words', () => {
    const fixture = open(of([customers]), new Map([[80, { status: 'active', draft: false }]]));
    fixture.detectChanges();
    const state: HTMLElement = fixture.nativeElement.querySelector('[data-cy="api-row-state"]');

    expect(state.textContent?.trim()).toBe('1 of 1 Operation running');
    expect(state.querySelector('.table-fx-state__dot')?.getAttribute('data-tone')).toBe('started');
  });

  it('keeps the filter text for the next visit', () => {
    const fixture = open(of([customers]));
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchApisId');

    input.value = 'cust';
    input.dispatchEvent(new Event('input'));

    expect(localStorage.getItem('searchApiText')).toBe('cust');
  });

  it('shows Tiles | List, Menu, Add and Refresh in the toolbar, with the API import and the API sender in the Menu', () => {
    const fixture = open(of([customers]));
    const links = (selector: string): string[][] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(action => [
        action.textContent!.trim(),
        action.getAttribute('href') ?? '',
      ]);

    expect(toolbar(fixture)).toEqual(['Tiles', 'List', 'Menu', 'Add', 'Refresh']);
    expect(links('jhi-overview-menu .btn-fx-dropdown-item').slice(2)).toEqual([
      ['Import', '/rest-apis/import'],
      ['Send', '/rest-apis/send'],
    ]);
  });

  it('adds an API with the N key, but not while typing in a field', () => {
    const fixture = open(of([customers]));
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.nativeElement.querySelector('#searchApisId').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).not.toHaveBeenCalled();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith(['/rest-apis/new']);
  });

  describe('for a user without the Admin role', () => {
    const user = ['ROLE_USER'];
    const texts = (fixture: ComponentFixture<ApiListComponent>, selector: string): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(element => element.textContent!.trim());

    it('reads the list and exports an API, without Add, Import, Send, a link to the editor, Edit, Test or Delete', () => {
      const fixture = open(of([customers]), new Map(), user, asList);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      expect(toolbar(fixture)).toEqual(['Tiles', 'List', 'Menu', 'Refresh']);
      expect(texts(fixture, 'jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections']);
      expect(texts(fixture, 'tbody .table-fx-identity')).toEqual(['Customers']);
      expect(fixture.nativeElement.querySelectorAll('tbody a').length).toBe(0);
      expect(texts(fixture, 'tbody .btn-fx-dropdown-item')).toEqual(['Export OpenAPI (YAML)', 'Export OpenAPI (JSON)']);

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
      expect(navigate).not.toHaveBeenCalled();
    });

    it('reads that there are no APIs yet, without Add or the import of an OpenAPI document', () => {
      const fixture = open(of([]), new Map(), user);

      expect(texts(fixture, 'jhi-empty-state h2')).toEqual(['No APIs yet']);
      expect(fixture.nativeElement.querySelectorAll('jhi-empty-state a[href^="/rest-apis"]').length).toBe(0);
      expect(text(fixture)).not.toContain('import an OpenAPI document');
    });
  });

  describe('Tiles and List', () => {
    const orders: IApi = { id: 6, name: 'Orders', basePath: '/orders', versionLabel: 'v2', operationCount: 1 };
    const states = new Map([[80, { status: 'active', draft: false }]]);
    const tiles = (fixture: ComponentFixture<ApiListComponent>): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[data-cy="api-tile"]'));
    const rows = (fixture: ComponentFixture<ApiListComponent>): HTMLTableRowElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
    /** The name of a tile or a row, where it leads, and the actions of its menu. */
    const shown = (item: HTMLElement): (string | null | string[])[] => [
      item.querySelector('h2, .table-fx-identity')!.textContent!.trim(),
      item.querySelector('h2 a, .table-fx-identity a')?.getAttribute('href') ?? null,
      Array.from<HTMLElement>(item.querySelectorAll('.btn-fx-dropdown-item')).map(action => action.textContent!.trim()),
    ];

    it('opens as Tiles in the order of the list, each with the facts of its row', () => {
      const fixture = open(of([orders, customers]), states);

      expect(rows(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('[data-cy="view-tiles"]').getAttribute('aria-pressed')).toBe('true');
      expect(tiles(fixture).map(tile => tile.getAttribute('data-api-name'))).toEqual(['Customers', 'Orders']);
      const [first, second] = tiles(fixture);
      expect(second.querySelector('code')!.textContent).toBe('/orders');
      expect(Array.from(second.querySelector('.record-tile__footer')!.children, fact => fact.textContent!.trim())).toEqual([
        'v2',
        '1 of 1 Operation running',
        '1 Operation',
      ]);
      expect(first.querySelector('[data-cy="api-row-state"] .table-fx-state__dot')!.getAttribute('data-tone')).toBe('started');
      expect(first.querySelector('.record-tile__footer')!.textContent).toContain('0 Operations');
    });

    it('opens as List when List was chosen before, with the rows as before', () => {
      const fixture = open(of([orders, customers]), states, undefined, asList);

      expect(tiles(fixture)).toEqual([]);
      expect(rows(fixture).map(row => Array.from(row.cells, cell => cell.textContent!.trim()).slice(0, 5))).toEqual([
        ['Customers', '/customers', '—', '1 of 1 Operation running', '0'],
        ['Orders', '/orders', 'v2', '1 of 1 Operation running', '1'],
      ]);
    });

    it.each([
      ['an Admin', ['ROLE_USER', 'ROLE_ADMIN']],
      ['a user without the Admin role', ['ROLE_USER']],
    ])('shows %s a tile with the name, the link and the menu of its row', (_, authorities) => {
      const tileShown = tiles(open(of([customers]), new Map(), authorities)).map(shown);
      TestBed.resetTestingModule();
      const rowShown = rows(open(of([customers]), new Map(), authorities, asList)).map(shown);

      expect(tileShown).toEqual(rowShown);
      expect(tileShown[0][1]).toBe(authorities.includes('ROLE_ADMIN') ? '/rest-apis/5' : null);
    });

    it('narrows the tiles with the filter, and says so when none match', () => {
      const fixture = open(of([orders, customers]));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchApisId');

      input.value = 'ord';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture).map(tile => tile.getAttribute('data-api-name'))).toEqual(['Orders']);

      input.value = 'nothing';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('p[role="status"]').textContent.trim()).toBe('No APIs match this filter.');
    });

    it('says in Tiles that the APIs could not be loaded', () => {
      const fixture = open(throwError(() => new Error('down')));

      expect(fixture.nativeElement.querySelector('table')).toBeNull();
      expect(fixture.nativeElement.querySelector('p[role="status"]').textContent.trim()).toBe(
        'The APIs could not be loaded. Click Refresh to try again.',
      );
    });
  });
});
