import { Component, input, output } from '@angular/core';
import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ParseLinks } from 'app/core/util/parse-links.service';
import { ApiService } from 'app/entities/api/api.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { IFlow } from 'app/shared/model/flow.model';
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';

import { FlowComponent } from './flow.component';
import { FlowRowComponent } from './flow-row.component';
import { FlowService } from './flow.service';

/** A row without the requests of a real one. */
@Component({ selector: '[jhi-flow-row]', template: '<td>{{ flow().name }}</td>' })
class FakeFlowRow {
  readonly flow = input.required<IFlow>();
  readonly handler = input<unknown>();
  readonly runtimeChange = output<unknown>();
}

describe('Flows → Manage', () => {
  let query: jest.Mock;

  function open(flows: IFlow[], total = flows.length): ComponentFixture<FlowComponent> {
    localStorage.clear();
    query = jest.fn(() => of(new HttpResponse({ body: flows, headers: new HttpHeaders({ 'X-Total-Count': String(total) }) })));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FlowService, useValue: { query, getIntegrationName: () => of(new HttpResponse({ body: 'default' })) } },
        { provide: IntegrationService, useValue: { query: () => of(new HttpResponse({ body: [{ id: 1, name: 'default' }] })) } },
        { provide: AccountService, useValue: { identity: () => of(null) } },
        { provide: ApiService, useValue: { handlers: () => of({}) } },
        { provide: ParseLinks, useValue: { parse: () => ({}) } },
        { provide: TutorialPanelState, useValue: { showOnFirstVisit: jest.fn() } },
      ],
    });
    TestBed.overrideComponent(FlowComponent, { remove: { imports: [FlowRowComponent] }, add: { imports: [FakeFlowRow] } });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(FlowComponent);
    fixture.detectChanges();
    return fixture;
  }

  const flows = (count: number): IFlow[] => Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Flow ${i + 1}` }));

  afterEach(() => jest.useRealTimers());

  it('asks for every Flow at once, as the filter only searches the Flows that are loaded', () => {
    const fixture = open(flows(30));

    expect(query).toHaveBeenCalledWith(expect.objectContaining({ page: 0, size: 1000 }));
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(30);
    expect(fixture.nativeElement.querySelector('[data-cy="flows-truncated"]')).toBeNull();
  });

  it('says so when the Gateway has more Flows than the list shows', () => {
    const fixture = open(flows(2), 1500);

    expect(fixture.nativeElement.querySelector('[data-cy="flows-truncated"]').textContent.trim()).toBe(
      'Showing the first 2 of 1500 Flows.',
    );
  });

  it('reads the Flows again every 10 seconds, but not while the browser tab is hidden', () => {
    jest.useFakeTimers();
    const fixture = open(flows(1));
    const row = { pollMessages: jest.fn(), pollAlerts: jest.fn(), pollStatus: jest.fn() };
    (fixture.componentInstance as any).flowRows = [row];
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    jest.advanceTimersByTime(10000);
    expect(row.pollStatus).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    jest.advanceTimersByTime(10000);
    expect(row.pollMessages).toHaveBeenCalledTimes(1);
    expect(row.pollAlerts).toHaveBeenCalledTimes(1);
    expect(row.pollStatus).toHaveBeenCalledTimes(1);

    hidden.mockRestore();
    fixture.destroy();
  });
});
