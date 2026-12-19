import { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';

import { Observable, Subject, map, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { FlowAlertsDrawerComponent } from 'app/entities/flow/flow-alerts-drawer.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { IIntegration } from 'app/shared/model/integration.model';

import { IntegrationOverviewComponent } from './integration-overview.component';
import { IntegrationFlowState, IntegrationFlowsService, IntegrationRun } from './integration-flows.service';
import { IntegrationService } from './integration.service';
import { IntegrationDialogComponent } from './integration-dialog.component';
import { IntegrationDeleteDialogComponent } from './integration-delete-dialog.component';
import { IntegrationImportDialogComponent } from './integration-import-dialog.component';

describe('Integrations → overview', () => {
  const orders: IIntegration = { id: 1, name: 'Order process', description: 'Takes orders from the webshop to the ERP.' };
  const invoices: IIntegration = { id: 2, name: 'Invoice process', description: null };
  const account = signal<{ authorities: string[] } | null>(null);
  let query: jest.Mock;
  let exportIntegrationConfiguration: jest.Mock;
  let states$: jest.Mock;
  let run: jest.Mock;
  const flow = (id: number, status: IntegrationFlowState['status'], draft = false, alerts = 0): IntegrationFlowState => ({
    id,
    name: `Flow${id}`,
    status,
    draft,
    alerts,
    design: { id },
  });

  function open(
    integrations: Observable<IIntegration[]>,
    states = new Map<number, IntegrationFlowState[] | null>(),
    authorities = ['ROLE_USER', 'ROLE_ADMIN'],
    stored: Record<string, string> = {},
  ): ComponentFixture<IntegrationOverviewComponent> {
    localStorage.clear();
    Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));
    account.set({ authorities });
    query = jest.fn(() => integrations.pipe(map(body => new HttpResponse({ body }))));
    exportIntegrationConfiguration = jest.fn();
    states$ = jest.fn(() => of(states));
    run = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: IntegrationService, useValue: { query } },
        { provide: IntegrationFlowsService, useValue: { states: states$, run } },
        { provide: FlowService, useValue: { exportIntegrationConfiguration } },
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(IntegrationOverviewComponent);
    fixture.detectChanges();
    return fixture;
  }

  const text = (fixture: ComponentFixture<IntegrationOverviewComponent>): string => fixture.nativeElement.textContent;

  /** Dialogs open on the NgbModal the overview injects itself, not on the root one. */
  const openedDialogs = (fixture: ComponentFixture<IntegrationOverviewComponent>): jest.SpyInstance =>
    jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => ({ componentInstance: {} }) as never);

  const tileNames = (fixture: ComponentFixture<IntegrationOverviewComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.integration-tile__name')).map(name => name.textContent!.trim());

  it('shows each Integration as a tile with its name, description, number of Flows and Integration status', () => {
    const fixture = open(
      of([orders, invoices]),
      new Map([
        [1, [flow(1, 'active'), flow(2, 'inactive', true)]],
        [2, [flow(3, 'active')]],
      ]),
    );
    const tiles = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="integration-tile"]'));

    expect(tiles.map(tile => tile.querySelector('h2')?.textContent?.trim())).toEqual(['Order process', 'Invoice process']);
    expect(tiles[0].querySelector('.integration-tile__description')?.textContent?.trim()).toBe('Takes orders from the webshop to the ERP.');
    expect(tiles[1].querySelector('.integration-tile__description')).toBeNull();
    expect(tiles.map(tile => tile.querySelector('[data-cy="integration-flow-count"]')?.textContent?.trim())).toEqual(['2 Flows', '1 Flow']);
    const states = tiles.map(tile => tile.querySelector<HTMLElement>('[data-cy="integration-state"]')!);
    expect(states.map(state => state.textContent?.trim())).toEqual(['1 of 2 running, 1 Draft', 'Running']);
    expect(states[1].querySelector('.table-fx-state__dot')?.getAttribute('data-tone')).toBe('started');
  });

  it("links the number of Flows to the Flows list filtered on the tile's Integration, but not when it has none", () => {
    const fixture = open(
      of([orders, invoices]),
      new Map([
        [1, [flow(1, 'active')]],
        [2, []],
      ]),
    );
    const counts = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="integration-flow-count"]'));

    expect(counts.map(count => [count.tagName, count.textContent!.trim(), count.getAttribute('href')])).toEqual([
      ['A', '1 Flow', '/flow?integration=1'],
      ['SPAN', '0 Flows', null],
    ]);
  });

  it('shows the number of Systems after the number of Flows, and nothing for an Integration without Systems', () => {
    const fixture = open(
      of([
        { ...orders, systemCount: 2 },
        { ...invoices, systemCount: 1 },
        { id: 3, name: 'Mail process', systemCount: 0 },
      ]),
      new Map([
        [1, [flow(1, 'active'), flow(2, 'active')]],
        [2, [flow(3, 'active')]],
        [3, [flow(4, 'active')]],
      ]),
    );
    const counts = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.integration-tile__counts'));

    expect(counts.map(count => count.querySelector('[data-cy="integration-system-count"]')?.textContent?.trim())).toEqual([
      '2 Systems',
      '1 System',
      undefined,
    ]);
    const parts = (count: HTMLElement): string =>
      Array.from(count.children)
        .map(part => part.textContent!.trim())
        .join(' ');
    expect(counts.map(parts)).toEqual(['2 Flows · 2 Systems', '1 Flow · 1 System', '1 Flow']);
  });

  it("links the tile's name to the Integration's canvas", () => {
    const fixture = open(of([orders, invoices]));
    const links = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('h2 [data-cy="integration-open"]'));

    expect(links.map(link => [link.textContent!.trim(), link.getAttribute('href')])).toEqual([
      ['Order process', '/integrations/1'],
      ['Invoice process', '/integrations/2'],
    ]);
  });

  it('explains Integrations when there is none, and creates the first one with Add an Integration', () => {
    const fixture = open(of([]));
    const dialogs = openedDialogs(fixture);

    expect(text(fixture)).toContain('No Integrations yet');
    expect(text(fixture)).toContain('An Integration is a business process');
    expect(fixture.nativeElement.querySelector('[data-cy="integration-tile"]')).toBeNull();

    fixture.nativeElement.querySelector('.empty-state__primary button').click();
    expect(dialogs).toHaveBeenCalledWith(IntegrationDialogComponent, expect.anything());
    expect(dialogs.mock.results[0].value.componentInstance).toEqual({});
  });

  it('says the Integrations could not be loaded instead of explaining them', () => {
    const fixture = open(throwError(() => new Error('down')));

    expect(fixture.componentInstance.showEmptyState).toBe(false);
    expect(text(fixture)).toContain('The Integrations could not be loaded.');
  });

  it('narrows the tiles by name or description', () => {
    const fixture = open(of([orders, invoices]));
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchIntegrationsId');

    input.value = 'webshop';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(tileNames(fixture)).toEqual(['Order process']);

    input.value = 'INVOICE';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(tileNames(fixture)).toEqual(['Invoice process']);
  });

  it('edits, exports and deletes the Integration of the tile, telling Delete which Flows it still has and whether it is the only one', () => {
    const fixture = open(of([orders, invoices]), new Map([[2, [flow(1, 'active')]]]));
    const dialogs = openedDialogs(fixture);
    const choose = (action: string): void =>
      fixture.nativeElement
        .querySelectorAll('[data-cy="integration-tile"]')[1]
        .querySelectorAll('.btn-fx-dropdown-item')
        .forEach((item: HTMLElement) => item.textContent!.trim() === action && item.click());

    choose('Edit');
    expect(dialogs).toHaveBeenLastCalledWith(IntegrationDialogComponent, expect.anything());
    expect(dialogs.mock.results[0].value.componentInstance).toEqual({ integration: invoices });

    choose('Export');
    expect(exportIntegrationConfiguration).toHaveBeenCalledWith(invoices);

    choose('Delete');
    expect(dialogs).toHaveBeenLastCalledWith(IntegrationDeleteDialogComponent, expect.anything());
    expect(dialogs.mock.results[1].value.componentInstance).toEqual({ integration: invoices, flows: [flow(1, 'active')], only: false });
  });

  it("tells Delete when the Integration is the Gateway's only one", () => {
    const fixture = open(of([orders]), new Map([[1, []]]));
    const dialogs = openedDialogs(fixture);

    fixture.componentInstance.delete(orders);

    expect(dialogs.mock.results[0].value.componentInstance).toEqual({ integration: orders, flows: [], only: true });
  });

  /** A button's text, or its name when it shows only an icon. */
  const label = (action: HTMLElement): string | null => action.textContent!.trim() || action.getAttribute('aria-label');

  it('shows Tiles | List, Menu, Add and Refresh in the toolbar, as the other overviews do, and Add opens a new Integration', () => {
    const fixture = open(of([orders]));
    const dialogs = openedDialogs(fixture);
    const actions: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn'));

    expect(actions.map(label)).toEqual(['Tiles', 'List', 'Menu', 'Add', 'Refresh']);
    actions[3].click();
    expect(dialogs).toHaveBeenCalledWith(IntegrationDialogComponent, expect.anything());
  });

  const pressN = (): void => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', cancelable: true }));
  };

  it('opens a new Integration with N too', () => {
    const fixture = open(of([orders]));
    const dialogs = openedDialogs(fixture);

    pressN();
    expect(dialogs).toHaveBeenCalledWith(IntegrationDialogComponent, expect.anything());
  });

  it('offers Import in the Menu to administrators only', () => {
    const fixture = open(of([orders]), undefined, ['ROLE_USER']);
    const importButton = (): HTMLButtonElement | undefined =>
      Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('jhi-overview-menu .btn-fx-dropdown-item')).find(
        item => item.textContent!.trim() === 'Import',
      );
    expect(importButton()).toBeUndefined();

    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    fixture.detectChanges();
    const dialogs = openedDialogs(fixture);
    importButton()!.click();
    expect(dialogs).toHaveBeenCalledWith(IntegrationImportDialogComponent, expect.anything());
  });

  it('reloads when an Integration is added, changed, deleted or imported, until the page closes', () => {
    const fixture = open(of([orders]));
    const eventManager = TestBed.inject(EventManager);
    expect(query).toHaveBeenCalledTimes(1);

    eventManager.broadcast(new EventWithContent('integrationListModification', 'saved'));
    expect(query).toHaveBeenCalledTimes(2);

    fixture.destroy();
    eventManager.broadcast(new EventWithContent('integrationListModification', 'saved'));
    expect(query).toHaveBeenCalledTimes(2);
  });

  const third: IIntegration = { id: 3, name: 'Draft process' };
  const tile = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): HTMLElement =>
    fixture.nativeElement.querySelectorAll('[data-cy="integration-tile"]')[i];
  const mainButton = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): HTMLButtonElement =>
    tile(fixture, i).querySelector('jhi-status-controls button')!;
  const menu = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): string[] =>
    Array.from<HTMLElement>(tile(fixture, i).querySelectorAll('.btn-fx-dropdown-item')).map(item => item.textContent!.trim());

  it('offers the main action that fits the Integration status, and Stop, Pause and Restart in the menu only when they apply', () => {
    const fixture = open(
      of([orders, invoices, third]),
      new Map([
        [1, [flow(1, 'active'), flow(2, 'inactive')]],
        [2, [flow(3, 'paused')]],
        [3, [flow(5, 'inactive'), flow(4, 'inactive', true)]],
      ]),
    );

    expect([0, 1, 2].map(i => mainButton(fixture, i).getAttribute('aria-label'))).toEqual(['Start', 'Resume', 'Start']);
    expect(mainButton(fixture, 2).disabled).toBe(true);
    expect(menu(fixture, 0)).toEqual(['Stop', 'Pause', 'Restart', 'Edit', 'Test', 'Export', 'Delete']);
    expect(menu(fixture, 1)).toEqual(['Stop', 'Edit', 'Test', 'Export', 'Delete']);
    expect(menu(fixture, 2)).toEqual(['Edit', 'Test', 'Export', 'Delete']);
  });

  it("offers Test after Edit in the tile's menu, which opens the Integration's canvas in Test mode", () => {
    const fixture = open(of([orders, invoices]), new Map([[2, [flow(1, 'active')]]]));
    const items = Array.from<HTMLElement>(tile(fixture, 1).querySelectorAll('.btn-fx-dropdown-item'));
    const labels = items.map(item => item.textContent!.trim());
    const test = items[labels.indexOf('Test')];

    expect(labels.indexOf('Test')).toBe(labels.indexOf('Edit') + 1);
    expect(test.tagName).toBe('A');
    expect(test.getAttribute('href')).toBe('/integrations/2?view=test');
  });

  it('shows the progress while an action runs, then says what it did, why a Flow failed, and reads the Flows again', () => {
    const decrypt = "Could not decrypt the 'password' of connection 'Gateway broker'. Enter the value again and reinstall the flow.";
    const fixture = open(of([orders]), new Map([[1, [flow(1, 'inactive'), flow(2, 'inactive')]]]));
    const progress = new Subject<IntegrationRun>();
    run.mockReturnValue(progress);

    mainButton(fixture, 0).click();
    expect(run).toHaveBeenCalledWith('start', [flow(1, 'inactive'), flow(2, 'inactive')]);
    progress.next({ done: 1, total: 2 });
    fixture.detectChanges();
    expect(tile(fixture, 0).querySelector('[data-cy="integration-progress"]')!.textContent!.trim()).toBe('Starting… 1 of 2');
    expect(mainButton(fixture, 0).disabled).toBe(true);

    states$.mockReturnValue(of(new Map([[1, [flow(1, 'active'), flow(2, 'inactiveError')]]])));
    progress.next({
      done: 2,
      total: 2,
      outcome: { done: [flow(1, 'inactive')], failed: [{ ...flow(2, 'inactive'), reason: decrypt }], skipped: [] },
    });
    fixture.detectChanges();

    const message: HTMLElement = fixture.nativeElement.querySelector('[data-cy="integration-message"]');
    expect(message.querySelector('[data-cy="integration-message-text"]')!.textContent).toBe(
      'Order process: started 1 Flow. 1 did not start: Flow2.',
    );
    expect(message.classList).toContain('alert-danger');
    const failed = Array.from(message.querySelectorAll('[data-cy="integration-message-flows"] li'));
    expect(failed.map(item => item.textContent!.trim().replace(/\s+/g, ' '))).toEqual([`Flow2: ${decrypt}`]);
    expect(failed[0].querySelector('a')!.getAttribute('href')).toContain('/flow/editor/2?');
    expect(states$).toHaveBeenLastCalledWith([1]);
    expect(tile(fixture, 0).querySelector('[data-cy="integration-state"]')!.textContent!.trim()).toBe('1 of 2 running, 1 Error');
  });

  it('says on the tile that its Flows could not be read, without Start or Stop, and shows the other tiles as usual', () => {
    const fixture = open(
      of([orders, invoices]),
      new Map([
        [1, null],
        [2, [flow(3, 'active')]],
      ]),
    );
    const dialogs = openedDialogs(fixture);

    expect(tile(fixture, 0).querySelector('[data-cy="integration-unread"]')!.textContent).toBe(
      'Its Flows could not be read. Click Refresh to try again.',
    );
    expect(mainButton(fixture, 0)).toBeNull();
    expect(menu(fixture, 0)).toEqual(['Edit', 'Test', 'Export', 'Delete']);
    expect(mainButton(fixture, 1).getAttribute('aria-label')).toBe('Stop');

    fixture.componentInstance.delete(orders);
    expect(dialogs.mock.results[0].value.componentInstance.flows).toBeUndefined();
  });

  it('says so too when the Flows can not be read again after an action', () => {
    const fixture = open(of([orders]), new Map([[1, [flow(1, 'inactive')]]]));
    run.mockReturnValue(of({ done: 1, total: 1, outcome: { done: [flow(1, 'inactive')], failed: [], skipped: [] } }));
    states$.mockReturnValue(of(new Map([[1, null]])));

    mainButton(fixture, 0).click();
    fixture.detectChanges();

    expect(tile(fixture, 0).querySelector('[data-cy="integration-unread"]')).not.toBeNull();
  });

  describe('the Alerts', () => {
    const alertsBadge = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): HTMLButtonElement | null =>
      tile(fixture, i).querySelector('[data-cy="integration-alerts"]');
    const alertsFlows = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): HTMLButtonElement[] =>
      Array.from(tile(fixture, i).querySelectorAll('[data-cy="integration-alerts-flow"]'));
    /** The drawer itself is not rendered: what matters is which Flow it opens for, and what happens after Clear. */
    let drawer: jest.SpyInstance;
    beforeEach(() => (drawer = jest.spyOn(FlowAlertsDrawerComponent, 'open').mockImplementation(() => undefined)));
    afterEach(() => drawer.mockRestore());

    it("opens the drawer of the tile's only Flow with Alerts, and shows no badge without Alerts", () => {
      const fixture = open(
        of([orders, invoices]),
        new Map([
          [1, [flow(1, 'active'), { ...flow(2, 'inactive', false, 4), design: { id: 2, editorType: 'visual' } }]],
          [2, [flow(4, 'active')]],
        ]),
      );
      const badge = alertsBadge(fixture, 0)!;

      expect([badge.tagName, badge.textContent!.trim(), badge.title]).toEqual(['BUTTON', 'Alerts · 4', 'Show the alerts']);
      expect(alertsFlows(fixture, 0)).toEqual([]);
      badge.click();
      expect(drawer).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 2, name: 'Flow2', editorType: 'visual' }),
        expect.any(Function),
      );
      expect(alertsBadge(fixture, 1)).toBeNull();
    });

    it('lists each Flow with Alerts and its count when there are several, and opens the drawer of the one picked', () => {
      const fixture = open(of([orders]), new Map([[1, [flow(1, 'active', false, 2), flow(2, 'inactive'), flow(3, 'inactive', false, 1)]]]));

      expect(alertsBadge(fixture, 0)!.textContent!.trim()).toBe('Alerts · 3');
      expect(alertsBadge(fixture, 0)!.getAttribute('aria-expanded')).toBe('false');
      const items = alertsFlows(fixture, 0);
      expect(items.map(item => item.textContent!.trim())).toEqual(['Flow1 · 2', 'Flow3 · 1']);

      items[1].click();
      expect(drawer).toHaveBeenCalledTimes(1);
      expect(drawer.mock.calls[0][1]).toMatchObject({ id: 3, name: 'Flow3' });
    });

    it('reads the Flows of the Integration again once its Alerts are cleared, so the tile no longer counts them', () => {
      const fixture = open(of([orders]), new Map([[1, [flow(1, 'inactiveError', false, 2)]]]));
      const state = (): string => tile(fixture, 0).querySelector('[data-cy="integration-state"]')!.textContent!.trim();
      expect(state()).toBe('Stopped, 1 Error');
      alertsBadge(fixture, 0)!.click();
      const onCleared: () => void = drawer.mock.calls[0][2];

      states$.mockReturnValue(of(new Map([[1, [flow(1, 'inactive')]]])));
      onCleared();
      fixture.detectChanges();

      expect(states$).toHaveBeenLastCalledWith([1]);
      expect(alertsBadge(fixture, 0)).toBeNull();
      expect(state()).toBe('Stopped');
    });
  });

  describe('a user without the Admin role', () => {
    const user = ['ROLE_USER'];

    it('gets no Add in the toolbar, and N adds nothing', () => {
      const fixture = open(of([orders]), undefined, user);
      const dialogs = openedDialogs(fixture);
      const actions: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.search-toolbar-actions .btn'));

      expect(actions.map(label)).toEqual(['Tiles', 'List', 'Menu', 'Refresh']);
      pressN();
      expect(dialogs).not.toHaveBeenCalled();
    });

    it('still gets the explanation of Integrations when there is none, but without Add an Integration', () => {
      const fixture = open(of([]), undefined, user);

      expect(text(fixture)).toContain('No Integrations yet');
      expect(text(fixture)).toContain('An Integration is a business process');
      expect(fixture.nativeElement.querySelector('.empty-state__primary button')).toBeNull();
    });

    it("operates and exports an Integration from its tile, but gets no Edit, Test or Delete in the tile's menu", () => {
      const fixture = open(
        of([orders, invoices, third]),
        new Map([
          [1, [flow(1, 'active'), flow(2, 'inactive')]],
          [2, [flow(3, 'inactive')]],
          [3, null],
        ]),
        user,
      );
      const dividers = (i: number): number => tile(fixture, i).querySelectorAll('.dropdown-divider').length;

      expect([0, 1].map(i => mainButton(fixture, i).getAttribute('aria-label'))).toEqual(['Start', 'Start']);
      expect(menu(fixture, 0)).toEqual(['Stop', 'Pause', 'Restart', 'Export']);
      expect(dividers(0)).toBe(1);
      expect([menu(fixture, 1), menu(fixture, 2)]).toEqual([['Export'], ['Export']]);
      expect([dividers(1), dividers(2)]).toEqual([0, 0]);
      expect(tile(fixture, 1).querySelector('.table-fx-overflow')!.classList).not.toContain('d-none');
      expect(tile(fixture, 0).querySelector('[data-cy="integration-open"]')!.getAttribute('href')).toBe('/integrations/1');

      tile(fixture, 1)
        .querySelectorAll<HTMLElement>('.btn-fx-dropdown-item')
        .forEach(item => item.textContent!.trim() === 'Export' && item.click());
      expect(exportIntegrationConfiguration).toHaveBeenCalledWith(invoices);
    });

    it('reads why a Flow did not start, without a link to the Flow editor', () => {
      const fixture = open(of([orders]), new Map([[1, [flow(1, 'inactive')]]]), user);
      run.mockReturnValue(
        of({ done: 1, total: 1, outcome: { done: [], failed: [{ ...flow(1, 'inactive'), reason: 'No broker.' }], skipped: [] } }),
      );

      mainButton(fixture, 0).click();
      fixture.detectChanges();

      const failed: HTMLElement = fixture.nativeElement.querySelector('[data-cy="integration-message-flows"] li');
      expect(failed.textContent!.trim()).toBe('Flow1: No broker.');
      expect(failed.querySelector('a')).toBeNull();
    });
  });

  describe('the Default Integration', () => {
    const standalone: IIntegration = { id: 4, name: 'Default', description: null, standalone: true };
    const deleteItem = (fixture: ComponentFixture<IntegrationOverviewComponent>, i: number): HTMLButtonElement =>
      Array.from<HTMLButtonElement>(tile(fixture, i).querySelectorAll('.btn-fx-dropdown-item')).find(
        item => item.textContent!.trim() === 'Delete',
      )!;

    it('is the first tile whatever the order of the others, and is filtered like them', () => {
      const fixture = open(of([orders, invoices, standalone]));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchIntegrationsId');
      expect(tileNames(fixture)).toEqual(['Default', 'Order process', 'Invoice process']);

      input.value = 'process';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tileNames(fixture)).toEqual(['Order process', 'Invoice process']);
    });

    it('has a Standalone Flows badge and says what it is for, unless it has a description of its own', () => {
      const fixture = open(of([orders, standalone, invoices]));
      const description = (i: number): string | undefined =>
        tile(fixture, i).querySelector('.integration-tile__description')?.textContent?.trim();

      expect(tile(fixture, 0).querySelector('[data-cy="integration-standalone"]')!.textContent!.trim()).toBe('Standalone Flows');
      expect(description(0)).toBe('Flows that are not part of a process.');
      expect([1, 2].map(i => tile(fixture, i).querySelector('[data-cy="integration-standalone"]'))).toEqual([null, null]);
      expect([1, 2].map(description)).toEqual(['Takes orders from the webshop to the ERP.', undefined]);

      fixture.componentInstance.integrations.set([{ ...standalone, description: 'Flows on their own.' }]);
      fixture.detectChanges();
      expect(description(0)).toBe('Flows on their own.');
    });

    it('can not be deleted, which its Delete says, while the other tiles keep their Delete', () => {
      const fixture = open(of([standalone, orders]), new Map([[1, []]]));
      const dialogs = openedDialogs(fixture);

      expect(deleteItem(fixture, 0).disabled).toBe(true);
      expect(deleteItem(fixture, 0).title).toBe("The Default Integration holds the Standalone Flows, so it can't be deleted.");
      deleteItem(fixture, 0).click();
      expect(dialogs).not.toHaveBeenCalled();

      expect([deleteItem(fixture, 1).disabled, deleteItem(fixture, 1).title]).toEqual([false, '']);
      deleteItem(fixture, 1).click();
      expect(dialogs).toHaveBeenLastCalledWith(IntegrationDeleteDialogComponent, expect.anything());
    });

    it('needs no Channels between its Flows, while another Integration with two unjoined Flows says Not connected', () => {
      const unjoined = (id: number, integrationId: number): IntegrationFlowState => ({
        ...flow(id, 'inactive'),
        design: { id, name: `Flow${id}`, integrationId },
      });
      const fixture = open(
        of([standalone, orders]),
        new Map([
          [4, [unjoined(1, 4), unjoined(2, 4)]],
          [1, [unjoined(3, 1), unjoined(4, 1)]],
        ]),
      );
      const notConnected = (i: number): HTMLElement | null => tile(fixture, i).querySelector('[data-cy="integration-not-connected"]');

      expect(notConnected(0)).toBeNull();
      expect(notConnected(1)!.textContent!.trim()).toBe('Not connected');
      expect(fixture.componentInstance.tiles().get(1)!.notConnected).toBe('Not joined to the other Flows: Flow4.');
    });
  });

  describe('Tiles and List', () => {
    const standalone: IIntegration = { id: 4, name: 'Default', description: null, standalone: true };
    const states = (): Map<number, IntegrationFlowState[] | null> =>
      new Map([
        [4, [flow(4, 'inactive')]],
        [1, [flow(1, 'active'), flow(2, 'inactive')]],
        [2, [flow(3, 'inactive')]],
      ]);
    const asList = { integrationsView: 'list' };
    const rows = (fixture: ComponentFixture<IntegrationOverviewComponent>): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[data-cy="integration-row"]'));
    const tiles = (fixture: ComponentFixture<IntegrationOverviewComponent>): HTMLElement[] =>
      Array.from(fixture.nativeElement.querySelectorAll('[data-cy="integration-tile"]'));
    const items = (item: HTMLElement): HTMLButtonElement[] => Array.from(item.querySelectorAll('.btn-fx-dropdown-item'));

    it('opens as Tiles', () => {
      const fixture = open(of([orders, invoices]), states());

      expect(tiles(fixture).length).toBe(2);
      expect(rows(fixture)).toEqual([]);
      expect(fixture.nativeElement.querySelector('[data-cy="view-tiles"]').getAttribute('aria-pressed')).toBe('true');
    });

    it('opens as List when List was chosen before, with a row for each Integration in the order of the tiles', () => {
      const fixture = open(of([orders, invoices, standalone]), states(), undefined, asList);

      expect(tiles(fixture)).toEqual([]);
      expect(rows(fixture).map(row => row.getAttribute('data-integration-name'))).toEqual(['Default', 'Order process', 'Invoice process']);
      const [first, second] = rows(fixture);
      expect(first.querySelector('[data-cy="integration-standalone"]')!.textContent!.trim()).toBe('Standalone Flows');
      expect(first.textContent).toContain('Flows that are not part of a process.');
      expect(second.querySelector('[data-cy="integration-open"]')!.getAttribute('href')).toBe('/integrations/1');
      expect(second.querySelector('[data-cy="integration-flow-count"]')!.getAttribute('href')).toBe('/flow?integration=1');
      expect(second.querySelector('[data-cy="integration-state"]')!.textContent!.trim()).toBe('1 of 2 running');
    });

    it('switches to List and back from the toolbar, and remembers it', () => {
      const fixture = open(of([orders, invoices]), states());

      fixture.nativeElement.querySelector('[data-cy="view-list"]').click();
      fixture.detectChanges();
      expect(rows(fixture).length).toBe(2);
      expect(localStorage.getItem('integrationsView')).toBe('list');

      fixture.nativeElement.querySelector('[data-cy="view-tiles"]').click();
      fixture.detectChanges();
      expect(tiles(fixture).length).toBe(2);
      expect(localStorage.getItem('integrationsView')).toBe('tiles');
    });

    it('offers the same actions on a row as on its tile, and the Default Integration can not be deleted in either', () => {
      const menus = (elements: HTMLElement[]): (string | boolean)[][][] =>
        elements.map(element => items(element).map(action => [action.textContent!.trim(), action.disabled]));
      const tileMenus = menus(tiles(open(of([standalone, orders]), states())));
      TestBed.resetTestingModule();
      const rowMenus = menus(rows(open(of([standalone, orders]), states(), undefined, asList)));

      expect(rowMenus).toEqual(tileMenus);
      expect(rowMenus[0]).toContainEqual(['Delete', true]);
      expect(rowMenus[1]).toContainEqual(['Delete', false]);
    });

    it('runs the main action of a row as the tile does', () => {
      const fixture = open(of([orders]), states(), undefined, asList);
      run.mockReturnValue(new Subject<IntegrationRun>());

      rows(fixture)[0].querySelector<HTMLButtonElement>('jhi-status-controls button')!.click();

      expect(run).toHaveBeenCalledWith('start', [flow(1, 'active'), flow(2, 'inactive')]);
    });

    it('narrows the rows with the filter', () => {
      const fixture = open(of([orders, invoices]), states(), undefined, asList);
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchIntegrationsId');

      input.value = 'webshop';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(rows(fixture).map(row => row.getAttribute('data-integration-name'))).toEqual(['Order process']);
    });
  });
});
