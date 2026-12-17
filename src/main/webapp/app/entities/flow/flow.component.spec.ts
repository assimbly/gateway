import { Component, input, output, signal } from '@angular/core';
import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ParseLinks } from 'app/core/util/parse-links.service';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { ApiService } from 'app/entities/api/api.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { TutorialPanelState } from 'app/tutorials/tutorial-panel.state';

import { FlowComponent } from './flow.component';
import { FlowRowComponent } from './flow-row.component';
import { FlowService } from './flow.service';

/** A row without the requests of a real one; like a real one it has an Integration cell only when it is given a name. */
@Component({
  selector: '[jhi-flow-row]',
  template: `<td>{{ flow().name }}</td>
    @if (integrationName() !== undefined) {
      <td>{{ integrationName() }}</td>
    }`,
})
class FakeFlowRow {
  readonly flow = input.required<IFlow>();
  readonly handler = input<unknown>();
  readonly integrationName = input<string>();
  readonly runtimeChange = output<unknown>();
}

describe('Flows → Manage', () => {
  let query: jest.Mock;
  let integrationQuery: jest.Mock;
  let create: jest.Mock;
  const account = signal<{ authorities: string[] } | null>(null);

  function configure(flows: IFlow[], total: number, integrations: IIntegration[]): void {
    account.set({ authorities: ['ROLE_USER'] });
    query = jest.fn(() => of(new HttpResponse({ body: flows, headers: new HttpHeaders({ 'X-Total-Count': String(total) }) })));
    integrationQuery = jest.fn(() => of(new HttpResponse({ body: integrations })));
    create = jest.fn(() => of(new HttpResponse({ body: { id: 9, name: 'default' } })));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FlowService, useValue: { query, getIntegrationName: () => of(new HttpResponse({ body: 'default' })) } },
        { provide: IntegrationService, useValue: { query: integrationQuery, create } },
        {
          provide: AccountService,
          useValue: { identity: () => of(null), account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) },
        },
        { provide: ApiService, useValue: { handlers: () => of({}) } },
        { provide: ParseLinks, useValue: { parse: () => ({}) } },
        { provide: TutorialPanelState, useValue: { showOnFirstVisit: jest.fn() } },
      ],
    });
    TestBed.overrideComponent(FlowComponent, { remove: { imports: [FlowRowComponent] }, add: { imports: [FakeFlowRow] } });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  }

  function render(): ComponentFixture<FlowComponent> {
    const fixture = TestBed.createComponent(FlowComponent);
    fixture.detectChanges();
    return fixture;
  }

  function open(
    flows: IFlow[],
    total = flows.length,
    integrations: IIntegration[] = [{ id: 1, name: 'default' }],
  ): ComponentFixture<FlowComponent> {
    configure(flows, total, integrations);
    return render();
  }

  /** Opens the list from a link, such as the number of Flows on the Integrations page. */
  async function openAt(url: string, flows: IFlow[], integrations: IIntegration[]): Promise<ComponentFixture<FlowComponent>> {
    configure(flows, flows.length, integrations);
    await TestBed.inject(Router).navigateByUrl(url);
    return render();
  }

  const flows = (count: number): IFlow[] => Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Flow ${i + 1}` }));

  beforeEach(() => localStorage.clear());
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

  it('shows Menu, Add and Refresh in the toolbar, with Import in the Menu opening the Flow import', () => {
    const fixture = open(flows(1));
    const openImport = jest.spyOn(fixture.componentInstance, 'openImport').mockImplementation(() => undefined);
    const labels = (selector: string): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(action => action.textContent!.trim());

    expect(labels('.search-toolbar-actions .btn')).toEqual(['Menu', 'Add', 'Refresh']);
    expect(labels('jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections', 'Import']);

    fixture.nativeElement.querySelectorAll('jhi-overview-menu .btn-fx-dropdown-item')[2].click();
    expect(openImport).toHaveBeenCalled();
  });

  it('links to Variables from the empty state, which has no toolbar', () => {
    const fixture = open([]);

    expect(fixture.nativeElement.querySelector('.search-toolbar-actions')).toBeNull();
    expect(fixture.nativeElement.querySelector('jhi-empty-state a[href="/environment-variables"]').textContent.trim()).toBe('Variables');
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

  describe('on a Gateway with more than one Integration', () => {
    const orders: IIntegration = { id: 1, name: 'order process' };
    const invoices: IIntegration = { id: 2, name: 'Invoice process' };
    const mixed: IFlow[] = [
      { id: 1, name: 'Receive order', integrationId: 1 },
      { id: 2, name: 'Send invoice', integrationId: 2 },
      { id: 3, name: 'Book invoice', integrationId: 2 },
    ];
    const rows = (fixture: ComponentFixture<FlowComponent>): string[][] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr')).map(row =>
        Array.from<HTMLElement>(row.querySelectorAll('td')).map(cell => cell.textContent!.trim()),
      );
    const names = (fixture: ComponentFixture<FlowComponent>): string[] => rows(fixture).map(([name]) => name);
    const headers = (fixture: ComponentFixture<FlowComponent>): HTMLElement[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('thead th'));
    const filter = (fixture: ComponentFixture<FlowComponent>): HTMLSelectElement =>
      fixture.nativeElement.querySelector('select[aria-label="Filter by Integration"]');
    const choose = (fixture: ComponentFixture<FlowComponent>, value: string): void => {
      filter(fixture).value = value;
      filter(fixture).dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

    it('asks for every Flow of the Gateway once and shows each with the name of its Integration', () => {
      const fixture = open(mixed, mixed.length, [orders, invoices]);

      expect(query).toHaveBeenCalledTimes(1);
      expect(query).toHaveBeenCalledWith(expect.objectContaining({ page: 0, size: 1000 }));
      expect(
        headers(fixture)
          .map(th => th.textContent!.trim())
          .slice(0, 3),
      ).toEqual(['Name', 'Integration', 'Type']);
      expect(rows(fixture)).toEqual([
        ['Book invoice', 'Invoice process'],
        ['Receive order', 'order process'],
        ['Send invoice', 'Invoice process'],
      ]);
    });

    it('sorts on the name of the Integration, and on the Flow name within an Integration', () => {
      const fixture = open(mixed, mixed.length, [orders, invoices]);

      headers(fixture)[1].click();
      fixture.detectChanges();
      expect(names(fixture)).toEqual(['Book invoice', 'Send invoice', 'Receive order']);

      headers(fixture)[1].click();
      fixture.detectChanges();
      expect(names(fixture)).toEqual(['Receive order', 'Book invoice', 'Send invoice']);
    });

    it('narrows the rows to the Flows of the chosen Integration, together with the text filter, and remembers the choice', () => {
      const fixture = open(mixed, mixed.length, [orders, invoices]);
      const search: HTMLInputElement = fixture.nativeElement.querySelector('#searchTextId');
      expect(Array.from(filter(fixture).options).map(option => option.textContent!.trim())).toEqual([
        'All Integrations',
        'Invoice process',
        'order process',
      ]);

      choose(fixture, '2');
      expect(names(fixture)).toEqual(['Book invoice', 'Send invoice']);
      expect(localStorage.getItem('flowIntegrationFilter')).toBe('2');

      search.value = 'order';
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('tbody')).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('No Flows match this filter.');

      choose(fixture, '');
      expect(names(fixture)).toEqual(['Receive order']);
    });

    it('opens on the Integration chosen on an earlier visit, unless it no longer exists', () => {
      localStorage.setItem('flowIntegrationFilter', '1');
      let fixture = open(mixed, mixed.length, [orders, invoices]);
      expect(names(fixture)).toEqual(['Receive order']);
      expect(filter(fixture).value).toBe('1');

      TestBed.resetTestingModule();
      localStorage.setItem('flowIntegrationFilter', '7');
      fixture = open(mixed, mixed.length, [orders, invoices]);
      expect(names(fixture).length).toBe(3);
      expect(filter(fixture).value).toBe('');
    });

    it('opens on the Integration of a link rather than the remembered one, remembers it, and drops the link once another is chosen', async () => {
      localStorage.setItem('flowIntegrationFilter', '1');
      const fixture = await openAt('/?integration=2', mixed, [orders, invoices]);
      expect(names(fixture)).toEqual(['Book invoice', 'Send invoice']);
      expect(localStorage.getItem('flowIntegrationFilter')).toBe('2');

      const router = TestBed.inject(Router);
      const navigate = jest.spyOn(router, 'navigate');
      choose(fixture, '1');
      expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { integration: null }, replaceUrl: true }));
      await navigate.mock.results[0].value;
      expect(router.url).toBe('/');
      expect(names(fixture)).toEqual(['Receive order']);
    });

    it('adds a Standalone Flow, so it gives New Flow no Integration, not even the one the list is filtered on', () => {
      localStorage.setItem('flowIntegrationFilter', '2');
      const fixture = open(mixed, mixed.length, [orders, invoices]);
      const dialog = { componentInstance: {} as Record<string, unknown> };
      const modal = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockReturnValue(dialog as never);

      fixture.componentInstance.openNewFlow();

      expect(modal).toHaveBeenCalledTimes(1);
      expect(dialog.componentInstance).toEqual({});
    });

    it('reads the Integrations again when they change', () => {
      open(mixed, mixed.length, [orders, invoices]);

      TestBed.inject(EventManager).broadcast(new EventWithContent('integrationListModification', 'saved'));

      expect(integrationQuery).toHaveBeenCalledTimes(2);
    });
  });

  it('has no Integration column or filter with one Integration, whatever the link or the remembered choice', async () => {
    localStorage.setItem('flowIntegrationFilter', '1');
    // The second Flow carries no Integration, so a filter that still applied would hide it.
    const fixture = await openAt(
      '/?integration=1',
      [
        { id: 1, name: 'Receive order', integrationId: 1 },
        { id: 2, name: 'Send invoice' },
      ],
      [{ id: 1, name: 'default' }],
    );
    const headers = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('thead th')).map(th => th.textContent!.trim());

    expect(headers).not.toContain('Integration');
    expect(fixture.nativeElement.querySelector('select[aria-label="Filter by Integration"]')).toBeNull();
    expect(
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr')).map(row => row.querySelectorAll('td').length),
    ).toEqual([1, 1]);
  });

  it('asks the backend for name order on a Refresh, as it cannot sort on Status, Completed or Failed', () => {
    const fixture = open(flows(2));
    const status = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('thead th')).find(
      th => th.textContent!.trim() === 'Status',
    )!;
    status.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sortState.predicate).toBe('status');

    fixture.nativeElement.querySelector('button[aria-label="Refresh"]').click();

    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ sort: ['name,asc'] }));
  });

  it('asks for no Integration in the empty state, even with the list filtered on one', () => {
    localStorage.setItem('flowIntegrationFilter', '2');
    const fixture = open([], 0, [
      { id: 1, name: 'Order process' },
      { id: 2, name: 'Invoice process' },
    ]);

    expect(fixture.nativeElement.querySelector('jhi-empty-state jhi-flow-type-choices')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('jhi-empty-state select')).toBeNull();
    expect(fixture.nativeElement.querySelector('jhi-empty-state a[href*="integration="]')).toBeNull();
  });

  describe('with an Editor type in the link', () => {
    const typed: IFlow[] = [
      { id: 1, name: 'Receive order', editorType: 'visual' },
      { id: 2, name: 'Clean up', editorType: 'script' },
      { id: 3, name: 'Order route', editorType: 'route' },
      { id: 4, name: 'Archive', editorType: 'script' },
    ];
    const names = (fixture: ComponentFixture<FlowComponent>): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr')).map(row => row.textContent!.trim());
    const chip = (fixture: ComponentFixture<FlowComponent>): HTMLAnchorElement | null =>
      fixture.nativeElement.querySelector('[data-cy="flow-editor-filter"]');

    it('shows only the Script Flows, says so, and follows the link while the list stays open, without remembering it', async () => {
      const fixture = await openAt('/?editor=script', typed, [{ id: 1, name: 'default' }]);
      expect(names(fixture)).toEqual(['Archive', 'Clean up']);
      expect(chip(fixture)!.textContent).toContain('Script Flows');

      await TestBed.inject(Router).navigateByUrl('/');
      fixture.detectChanges();
      expect(names(fixture)).toEqual(['Archive', 'Clean up', 'Order route', 'Receive order']);
      expect(chip(fixture)).toBeNull();

      await TestBed.inject(Router).navigateByUrl('/?editor=script');
      fixture.detectChanges();
      expect(names(fixture)).toEqual(['Archive', 'Clean up']);
      expect(Object.values({ ...localStorage })).not.toContain('script');
    });

    it('shows every Flow again from the filter in the toolbar', async () => {
      const fixture = await openAt('/?editor=script', typed, [{ id: 1, name: 'default' }]);

      const router = TestBed.inject(Router);
      const navigate = jest.spyOn(router, 'navigateByUrl');
      chip(fixture)!.click();
      await navigate.mock.results[0].value;
      fixture.detectChanges();

      expect(router.url).toBe('/');
      expect(names(fixture).length).toBe(4);
    });

    const search = (fixture: ComponentFixture<FlowComponent>, text: string): void => {
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchTextId');
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    it('says there are no Script Flows yet when the Gateway has Flows of other types only', async () => {
      const fixture = await openAt(
        '/?editor=script',
        typed.filter(flow => flow.editorType !== 'script'),
        [{ id: 1, name: 'default' }],
      );

      expect(names(fixture)).toEqual([]);
      expect(fixture.nativeElement.textContent).toContain('No Script Flows yet. Click Add to make one.');
      expect(fixture.nativeElement.textContent).not.toContain('No Flows match this filter.');
    });

    it('says the filter matches nothing when there are Script Flows but the text filter misses them', async () => {
      const fixture = await openAt('/?editor=script', typed, [{ id: 1, name: 'default' }]);

      search(fixture, 'nothing like this');

      expect(names(fixture)).toEqual([]);
      expect(fixture.nativeElement.textContent).toContain('No Flows match this filter.');
      expect(fixture.nativeElement.textContent).not.toContain('Script Flows yet');
    });

    it('says the filter matches nothing without an Editor type in the link', async () => {
      const fixture = await openAt(
        '/',
        typed.filter(flow => flow.editorType !== 'script'),
        [{ id: 1, name: 'default' }],
      );

      search(fixture, 'nothing like this');

      expect(fixture.nativeElement.textContent).toContain('No Flows match this filter.');
      expect(fixture.nativeElement.textContent).not.toContain('Script Flows yet');
    });

    it('ignores an Editor type it does not filter on', async () => {
      const fixture = await openAt('/?editor=route', typed, [{ id: 1, name: 'default' }]);

      expect(names(fixture).length).toBe(4);
      expect(chip(fixture)).toBeNull();
    });
  });

  it('creates an Integration named after the Gateway only when there is none, and then lists the Flows', () => {
    open(flows(1));
    expect(create).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const fixture = open([], 0, []);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'default', stage: 'DEVELOPMENT' }));
    expect(query).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.integrations).toEqual([{ id: 9, name: 'default' }]);
    expect(fixture.nativeElement.textContent).toContain('Add your first Flow');
  });
});
