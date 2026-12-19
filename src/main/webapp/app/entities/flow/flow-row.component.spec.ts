import { ChangeDetectorRef, Component, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { IApiHandler } from 'app/entities/api/api.model';

import { FlowMoveDialogComponent } from './flow-move-dialog.component';
import { FlowRowComponent } from './flow-row.component';

/** A row of a stopped script Flow in a table, as the Flows list shows it; its requests are never answered. */
@Component({
  imports: [FlowRowComponent],
  template: `<table>
    <tbody>
      <tr
        jhi-flow-row
        [flow]="{ id: 7, name: 'Orders', editorType: 'script', integrationId: 3, steps: [] }"
        [integrationName]="integrationName()"
        [handler]="handler()"
      ></tr>
    </tbody>
  </table>`,
})
class RowHost {
  readonly integrationName = signal<string | undefined>(undefined);
  readonly handler = signal<IApiHandler | undefined>(undefined);
}

/** The same Flow as a tile of the Tiles view. */
@Component({
  imports: [FlowRowComponent],
  template: `<ul>
    <li
      jhi-flow-row
      class="record-tile"
      [view]="'tiles'"
      [flow]="{ id: 7, name: 'Orders', editorType: 'script', integrationId: 3, steps: [] }"
      [integrationName]="integrationName()"
      [handler]="handler()"
    ></li>
  </ul>`,
})
class TileHost extends RowHost {}

const ADMIN = ['ROLE_USER', 'ROLE_ADMIN'];

describe('Flow row', () => {
  /** Rendered rows are an Admin's, unless they are given other authorities. */
  function configure(authorities = ADMIN): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AccountService,
          useValue: { account: signal({ authorities }), hasAnyAuthority: (role: string) => authorities.includes(role) },
        },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  }

  /** A row of a saved visual Flow, without rendering it. */
  function row(): { component: FlowRowComponent; navigate: jest.Mock } {
    const component = Object.create(FlowRowComponent.prototype) as FlowRowComponent;
    const navigate = jest.fn();
    Object.assign(component, { flow: () => ({ id: 7, editorType: 'visual' }), router: { navigate } });
    return { component, navigate };
  }

  /** A row that shows this status, whose status readings answer with `reported`. */
  function polling(shown: string, reported: string) {
    const { component } = row();
    const setFlowStatus = jest.fn();
    const subscriptions = { add: jest.fn() };
    Object.assign(component, {
      statusFlow: shown,
      disableActionBtns: false,
      destroyed: false,
      subscriptions,
      setFlowStatus,
      flowService: { getFlowStatus: jest.fn(() => of({ body: reported })) },
    });
    return { component, setFlowStatus };
  }

  describe('on a Gateway on stage Production', () => {
    function live(choice: string) {
      const { component } = row();
      const stop = jest.fn();
      const restart = jest.fn();
      const pause = jest.fn();
      const open = jest.fn(() => ({ componentInstance: {}, result: Promise.resolve(choice) }));
      Object.assign(component, {
        flow: () => ({ id: 7, name: 'Orders', editorType: 'visual' }),
        stop,
        restart,
        pause,
        modalService: { open },
        gatewayStage: { production: () => true },
        changeDetector: { markForCheck: jest.fn() },
      });
      return { component, stop, restart, pause, open };
    }

    it('stops a Flow only after the user confirms it', async () => {
      const { component, stop, open } = live('stop');

      component.run('stop');
      expect(stop).not.toHaveBeenCalled();
      await Promise.resolve();

      expect(open).toHaveBeenCalled();
      expect(stop).toHaveBeenCalled();
    });

    it('keeps a Flow running when Restart is cancelled, and pauses without asking', async () => {
      const { component, restart, pause, open } = live('cancel');

      component.run('restart');
      await Promise.resolve();
      expect(restart).not.toHaveBeenCalled();

      open.mockClear();
      component.run('pause');
      expect(pause).toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    });
  });

  it('shows the status in words, and what it is doing while an action runs', () => {
    const { component } = row();
    Object.assign(component, { statusFlow: 'inactive', isDraft: false, disableActionBtns: false, flowStatus: 'unconfigured' });
    expect(component.statusLabel).toBe('Stopped');

    Object.assign(component, { disableActionBtns: true, flowStatus: 'Starting' });
    expect(component.statusLabel).toBe('Starting…');
  });

  it('takes the status of a Flow that was started elsewhere when it reads it again', () => {
    const { component, setFlowStatus } = polling('inactive', 'started');

    component.pollStatus();

    expect(setFlowStatus).toHaveBeenCalledWith('started');
  });

  it('leaves the row as it is when the status has not changed, or while an action of the row runs', () => {
    const same = polling('active', 'started');
    same.component.pollStatus();
    expect(same.setFlowStatus).not.toHaveBeenCalled();

    const busy = polling('inactive', 'started');
    busy.component.disableActionBtns = true;
    busy.component.pollStatus();
    expect(busy.setFlowStatus).not.toHaveBeenCalled();
  });

  it('opens the Flow in the editor in Test with Test', () => {
    const { component, navigate } = row();

    component.navigateToFlowEditor('test');

    expect(navigate).toHaveBeenCalledWith(['../../flow/editor', 7], { queryParams: { mode: 'edit', editor: 'flow', id: 7, view: 'test' } });
  });

  it("has a cell with the name of the Flow's Integration only when it is given one", () => {
    configure();
    const fixture = TestBed.createComponent(RowHost);
    fixture.detectChanges();
    const cells = (): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('td')).map(cell => cell.textContent!.trim());
    expect(cells().slice(0, 2)).toEqual(['Orders', 'Script']);

    fixture.componentInstance.integrationName.set('Order process');
    fixture.detectChanges();
    expect(cells().slice(0, 3)).toEqual(['Orders', 'Order process', 'Script']);
  });

  it("links the name of the Flow's Integration to its canvas", () => {
    configure();
    const fixture = TestBed.createComponent(RowHost);
    fixture.componentInstance.integrationName.set('Order process');
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="flow-row-integration"] a');
    expect(link.textContent!.trim()).toBe('Order process');
    expect(link.getAttribute('href')).toBe('/integrations/3');
  });

  describe('Move to Integration', () => {
    function render() {
      configure();
      const fixture = TestBed.createComponent(RowHost);
      fixture.detectChanges();
      const items = (): HTMLButtonElement[] => Array.from(fixture.nativeElement.querySelectorAll('[ngbDropdownItem]'));
      const move = (): HTMLButtonElement => items().find(item => item.textContent!.trim() === 'Move to Integration')!;
      const modal = fixture.debugElement.query(By.directive(FlowRowComponent)).injector.get(NgbModal);
      return { fixture, items, move, modal };
    }

    it('comes after Export and before Delete, and is disabled with a hint while the Gateway has one Integration', () => {
      const { items, move } = render();

      expect(items().map(item => item.textContent!.trim())).toEqual([
        'Edit',
        'Clone',
        'Test',
        'Send',
        'View log',
        'Export',
        'Move to Integration',
        'Delete',
      ]);
      expect(move().disabled).toBe(true);
      expect(move().title).toBe('Add a second Integration to move this Flow to.');
    });

    it("opens the Move dialog with the row's Flow when the Gateway has more Integrations", () => {
      const { fixture, move, modal } = render();
      const componentInstance: { flow?: unknown } = {};
      const open = jest.spyOn(modal, 'open').mockReturnValue({ componentInstance } as NgbModalRef);
      fixture.componentInstance.integrationName.set('Order process');
      fixture.detectChanges();

      expect(move().disabled).toBe(false);
      move().click();

      expect(open).toHaveBeenCalledWith(FlowMoveDialogComponent, { backdrop: 'static', ariaLabelledBy: 'flow-move-dialog-title' });
      expect(componentInstance.flow).toEqual(expect.objectContaining({ id: 7, name: 'Orders' }));
    });
  });

  describe('by role', () => {
    const handler = { apiId: 4, apiName: 'Shop', method: 'GET', fullPath: '/orders' } as IApiHandler;

    function render(authorities = ADMIN) {
      configure(authorities);
      const fixture = TestBed.createComponent(RowHost);
      fixture.componentInstance.integrationName.set('Order process');
      fixture.componentInstance.handler.set(handler);
      fixture.detectChanges();
      const element: HTMLElement = fixture.nativeElement;
      const items = (): string[] =>
        Array.from<HTMLElement>(element.querySelectorAll('[ngbDropdownItem]')).map(item => item.textContent!.trim());
      const badge = (text: string): HTMLElement =>
        Array.from<HTMLElement>(element.querySelectorAll('.badge')).find(found => found.textContent!.includes(text))!;
      return { element, items, badge };
    }

    it('gives an Admin the Flow name, the Handler and the Draft badge as links to the editor and the API', () => {
      const { element, badge } = render();

      expect(element.querySelector('.table-fx-identity a')!.getAttribute('href')).toContain('/flow/editor/7');
      expect(badge('Shop').tagName).toBe('A');
      expect(badge('Shop').getAttribute('href')).toBe('/rest-apis/4');
      expect(badge('Draft').tagName).toBe('A');
    });

    it('gives a plain user only View log and Export in the menu, and the name and badges as plain text', () => {
      const { element, items, badge } = render(['ROLE_USER']);

      expect(items()).toEqual(['View log', 'Export']);
      expect(element.querySelector('.table-fx-overflow')!.classList).not.toContain('d-none');
      expect(element.querySelector('.table-fx-identity a')).toBeNull();
      expect(element.querySelector('.table-fx-identity')!.textContent).toContain('Orders');
      expect(badge('Shop').tagName).toBe('SPAN');
      expect(badge('Draft').tagName).toBe('SPAN');
    });

    it('still lets a plain user operate the Flow and open its Integration', () => {
      const { element } = render(['ROLE_USER']);

      expect(element.querySelector('[aria-label="Start"]')).not.toBeNull();
      expect(element.querySelector('[data-cy="flow-row-integration"] a')!.getAttribute('href')).toBe('/integrations/3');
    });
  });

  describe('as a tile', () => {
    const handler = { apiId: 4, apiName: 'Shop', method: 'GET', fullPath: '/orders' } as IApiHandler;

    function render(host: typeof RowHost, authorities = ADMIN) {
      configure(authorities);
      const fixture = TestBed.createComponent(host);
      fixture.componentInstance.integrationName.set('Order process');
      fixture.componentInstance.handler.set(handler);
      fixture.detectChanges();
      return fixture;
    }

    /** What a user sees and can do with the Flow, read from a row or a tile alike. */
    function shown(element: HTMLElement) {
      const name = element.querySelector('h2, .table-fx-identity')!.querySelector('jhi-truncate')!;
      return {
        name: name.textContent!.trim(),
        link: name.closest('a')?.getAttribute('href') ?? null,
        integration: element.querySelector('[data-cy="flow-row-integration"] a')!.getAttribute('href'),
        state: element.querySelector('[data-cy="flow-row-state"]')!.textContent!.trim(),
        badges: Array.from<HTMLElement>(element.querySelectorAll('.badge')).map(badge => [badge.tagName, badge.textContent!.trim()]),
        controls: Array.from<HTMLElement>(element.querySelectorAll('jhi-status-controls button')).map(button => button.ariaLabel),
        items: Array.from<HTMLElement>(element.querySelectorAll('[ngbDropdownItem]')).map(item => item.textContent!.trim()),
      };
    }

    it.each([
      ['an Admin', ADMIN],
      ['a user without the Admin role', ['ROLE_USER']],
    ])('shows %s the name, link, state, badges and menu of the row, without cells', (_, authorities) => {
      const tile = render(TileHost, authorities);
      const element: HTMLElement = tile.nativeElement;
      const tileShown = shown(element);
      TestBed.resetTestingModule();
      const rowShown = shown(render(RowHost, authorities).nativeElement);

      expect(element.querySelector('td')).toBeNull();
      expect(element.querySelector('.record-tile__header jhi-row-actions')).not.toBeNull();
      expect(element.querySelector('.record-tile__footer')!.textContent).toContain('Completed');
      expect(tileShown).toEqual(rowShown);
      expect(tileShown.link).toBe(authorities.includes('ROLE_ADMIN') ? '/flow/editor/7?mode=edit&editor=flow&id=7' : null);
      expect(tileShown.badges.map(([, text]) => text)).toEqual([expect.stringContaining('Shop'), 'Draft']);
    });

    it.each([
      ['a row', RowHost],
      ['a tile', TileHost],
    ])('starts the Flow from %s with the same action', (_, host) => {
      const fixture = render(host);
      const row: FlowRowComponent = fixture.debugElement.query(By.directive(FlowRowComponent)).componentInstance;
      const start = jest.spyOn(row, 'start').mockImplementation(() => undefined);
      // A finished design, so that Start is enabled.
      Object.assign(row, { isDraft: false });
      fixture.debugElement.query(By.directive(FlowRowComponent)).injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[aria-label="Start"]').click();

      expect(start).toHaveBeenCalledTimes(1);
    });
  });

  it('opens the Flow in the editor in Design with Edit', () => {
    const { component, navigate } = row();

    component.navigateToFlowEditor('edit');

    expect(navigate).toHaveBeenCalledWith(['../../flow/editor', 7], { queryParams: { mode: 'edit', editor: 'flow', id: 7 } });
  });

  it('opens a Script Flow on the canvas and leaves the Flow and its role as they are', () => {
    const { component, navigate } = row();
    const flow = { id: 7, type: 'source', editorType: 'script' };
    Object.assign(component, { flow: () => flow });

    component.navigateToFlowEditor('edit');

    expect(navigate).toHaveBeenCalledWith(['../../flow/editor', 7], { queryParams: { mode: 'edit', editor: 'flow', id: 7 } });
    expect(flow).toEqual({ id: 7, type: 'source', editorType: 'script' });
  });
});
