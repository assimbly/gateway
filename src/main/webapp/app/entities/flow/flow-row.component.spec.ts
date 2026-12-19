import { Component, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';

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
      ></tr>
    </tbody>
  </table>`,
})
class RowHost {
  readonly integrationName = signal<string | undefined>(undefined);
}

describe('Flow row', () => {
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
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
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
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(RowHost);
    fixture.componentInstance.integrationName.set('Order process');
    fixture.detectChanges();

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="flow-row-integration"] a');
    expect(link.textContent!.trim()).toBe('Order process');
    expect(link.getAttribute('href')).toBe('/integrations/3');
  });

  describe('Move to Integration', () => {
    function render() {
      TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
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
