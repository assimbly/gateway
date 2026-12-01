import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { Observable, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

import { ApiListComponent } from './api-list.component';
import { IApi } from './api.model';
import { ApiService } from './api.service';
import { HandlerFlowsService } from './handler-flows.service';

describe('APIs → Manage', () => {
  const customers: IApi = { id: 5, name: 'Customers', basePath: '/customers', operationCount: 0 };

  function open(apis: Observable<IApi[]>, states = new Map<number, unknown>()): ComponentFixture<ApiListComponent> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { query: () => apis } },
        { provide: HandlerFlowsService, useValue: { states: () => of(states) } },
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

  it('adds an API with the N key, but not while typing in a field', () => {
    const fixture = open(of([customers]));
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    fixture.nativeElement.querySelector('#searchApisId').dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).not.toHaveBeenCalled();

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
    expect(navigate).toHaveBeenCalledWith(['/rest-apis/new']);
  });
});
