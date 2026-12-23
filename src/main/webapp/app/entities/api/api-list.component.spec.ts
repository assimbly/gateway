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

  function open(apis: Observable<IApi[]>, states = new Map<number, unknown>()): ComponentFixture<ApiListComponent> {
    localStorage.clear();
    account.set({ authorities: ['ROLE_USER'] });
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

  const becomeAdmin = (fixture: ComponentFixture<ApiListComponent>): void => {
    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    fixture.detectChanges();
  };

  it('explains APIs when there is none yet, and how to add one to admins', () => {
    const fixture = open(of([]));
    const links = (): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('a[href^="/"]')).map(link => link.getAttribute('href')!);

    expect(text(fixture)).toContain('No APIs yet');
    expect(links()).toEqual([]);

    becomeAdmin(fixture);
    expect(text(fixture)).toContain('Design your first API');
    expect(links()).toEqual(['/rest-apis/new', '/rest-apis/import']);
  });

  it('only exports an API for a user, and changes, tests and calls it for admins', () => {
    const fixture = open(of([customers]));
    const menu = (): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.btn-fx-dropdown-item')).map(item => item.textContent!.trim());
    const nameLink = (): HTMLElement | null => fixture.nativeElement.querySelector('.table-fx-identity a');

    expect(menu()).toEqual(['Export OpenAPI (YAML)', 'Export OpenAPI (JSON)']);
    expect(nameLink()).toBeNull();
    expect(fixture.nativeElement.querySelector('.table-fx-identity').textContent.trim()).toBe('Customers');

    becomeAdmin(fixture);
    expect(menu()).toEqual(['Edit', 'Test', 'Send', 'Export OpenAPI (YAML)', 'Export OpenAPI (JSON)', 'Delete']);
    expect(nameLink()?.getAttribute('href')).toBe('/rest-apis/5');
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

  it('opens Send, Add and Import from the toolbar for admins only, as their pages require', () => {
    const fixture = open(of([customers]));
    const actions = (): string[][] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn')).map(action => [
        action.textContent!.trim(),
        action.getAttribute('href') ?? '',
      ]);

    expect(actions().map(([label]) => label)).toEqual(['Refresh']);

    becomeAdmin(fixture);
    expect(actions()).toEqual([
      ['Send', '/rest-apis/send'],
      ['Add', '/rest-apis/new'],
      ['Import', '/rest-apis/import'],
      ['Refresh', ''],
    ]);
  });

  it('adds an API with the N key for admins, but not while typing in a field', () => {
    const fixture = open(of([customers]));
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).not.toHaveBeenCalled();

    becomeAdmin(fixture);
    fixture.nativeElement.querySelector('#searchApisId').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).not.toHaveBeenCalled();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith(['/rest-apis/new']);
  });
});
