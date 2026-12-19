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
  ): ComponentFixture<ApiListComponent> {
    localStorage.clear();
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

  it('shows Menu, Add and Refresh in the toolbar, with the API import and the API sender in the Menu', () => {
    const fixture = open(of([customers]));
    const links = (selector: string): string[][] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(action => [
        action.textContent!.trim(),
        action.getAttribute('href') ?? '',
      ]);

    expect(links('.search-toolbar-actions .btn').map(([label]) => label)).toEqual(['Menu', 'Add', 'Refresh']);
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
      const fixture = open(of([customers]), new Map(), user);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      expect(texts(fixture, '.search-toolbar-actions .btn')).toEqual(['Menu', 'Refresh']);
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
});
