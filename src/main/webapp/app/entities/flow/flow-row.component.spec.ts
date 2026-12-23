import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';

import { FlowRowComponent } from './flow-row.component';

describe('Flow row', () => {
  /** A row of a saved visual Flow, without rendering it. */
  function row(): { component: FlowRowComponent; navigate: jest.Mock } {
    const component = Object.create(FlowRowComponent.prototype) as FlowRowComponent;
    const navigate = jest.fn();
    Object.assign(component, { flow: () => ({ id: 7, type: 'flow' }), router: { navigate } });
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

  describe('for a role', () => {
    /** What the row of a Draft that handles an API's Operation offers to this account. */
    function offered(...authorities: string[]): { menu: string[]; links: string[]; badges: string[]; controls: boolean } {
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
      const fixture = TestBed.createComponent(FlowRowComponent);
      fixture.componentRef.setInput('flow', { id: 7, name: 'Orders', type: 'flow', steps: [] });
      fixture.componentRef.setInput('handler', { apiId: 5, apiName: 'Customers', method: 'GET', fullPath: '/customers' });
      fixture.componentInstance.isDraft = true;
      fixture.detectChanges();
      const texts = (selector: string): string[] =>
        Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(element => element.textContent!.trim());
      return {
        menu: texts('.btn-fx-dropdown-item'),
        links: Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('a')).map(link => link.getAttribute('href')!.split('?')[0]),
        badges: texts('.badge'),
        controls: !!fixture.nativeElement.querySelector('jhi-status-controls'),
      };
    }

    it('lets a user operate a Flow, without anything that opens an editor', () => {
      expect(offered('ROLE_USER')).toEqual({
        menu: ['View log', 'Export'],
        links: [],
        badges: ['Customers · GET /customers', 'Draft'],
        controls: true,
      });
    });

    it('lets an administrator change a Flow too', () => {
      expect(offered('ROLE_USER', 'ROLE_ADMIN')).toEqual({
        menu: ['Edit', 'Clone', 'Test', 'Send', 'View log', 'Export', 'Delete'],
        links: ['/flow/editor/7', '/rest-apis/5', '/flow/editor/7'],
        badges: ['Customers · GET /customers', 'Draft'],
        controls: true,
      });
    });
  });

  describe('on a Gateway on stage Production', () => {
    function live(choice: string) {
      const { component } = row();
      const stop = jest.fn();
      const restart = jest.fn();
      const pause = jest.fn();
      const open = jest.fn(() => ({ componentInstance: {}, result: Promise.resolve(choice) }));
      Object.assign(component, {
        flow: () => ({ id: 7, name: 'Orders', type: 'flow' }),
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

  it('opens the Flow in the editor in Design with Edit', () => {
    const { component, navigate } = row();

    component.navigateToFlowEditor('edit');

    expect(navigate).toHaveBeenCalledWith(['../../flow/editor', 7], { queryParams: { mode: 'edit', editor: 'flow', id: 7 } });
  });
});
