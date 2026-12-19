import { HttpResponse } from '@angular/common/http';
import { ChangeDetectorRef, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ApiService } from 'app/entities/api/api.service';

import { FlowCanvasComponent } from '../designer/flow-canvas.component';
import { FlowService } from '../flow.service';
import { FlowRunStatsComponent } from './flow-run-stats.component';
import { FlowStatsPageComponent } from './flow-stats-page.component';

describe('Flow stats page', () => {
  function page(): FlowStatsPageComponent {
    return Object.assign(Object.create(FlowStatsPageComponent.prototype) as FlowStatsPageComponent, {
      cdr: { markForCheck: jest.fn() } as unknown as ChangeDetectorRef,
    });
  }

  it.each([
    ['active', 'Running', 'text-bg-success'],
    ['paused', 'Paused', 'text-bg-warning'],
    ['inactive', 'Stopped', 'text-bg-secondary'],
  ] as const)('names a Flow that is %s as the Flows list does', (status, label, badge) => {
    const component = page();

    component.onStatusChange(status);

    expect(component.read).toBe(true);
    expect(component.statusLabel).toBe(label);
    expect(component.statusBadge).toBe(badge);
    expect(component.running).toBe(status === 'active');
  });

  it('opens a Mapper Flow in the visual editor', () => {
    const component = Object.assign(page(), { flow: { id: 7, editorType: 'mapper' } });

    expect(component.editorQueryParams).toEqual({ mode: 'edit', editor: 'flow', id: 7 });
  });

  describe('Edit Flow', () => {
    const account = signal<{ authorities: string[] } | null>(null);

    /** The page of Flow 7 without its canvas and stats panel, which the header doesn't need. */
    function open(authorities: string[]): HTMLElement {
      account.set({ authorities });
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '7' }) } } },
          { provide: FlowService, useValue: { find: () => of(new HttpResponse({ body: { id: 7, name: 'Orders', steps: [] } })) } },
          { provide: ApiService, useValue: { handlerOf: () => of(undefined) } },
          { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => !!account()?.authorities.includes(role) } },
        ],
      });
      TestBed.overrideComponent(FlowStatsPageComponent, {
        remove: { imports: [FlowCanvasComponent, FlowRunStatsComponent] },
        add: { schemas: [NO_ERRORS_SCHEMA] },
      });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
      const fixture = TestBed.createComponent(FlowStatsPageComponent);
      fixture.detectChanges();
      return fixture.nativeElement;
    }

    const editorLink = (page: HTMLElement): HTMLAnchorElement | null => page.querySelector('a[href^="/flow/editor"]');

    it('opens the Flow editor for an Admin', () => {
      const shown = open(['ROLE_USER', 'ROLE_ADMIN']);

      expect(shown.querySelector('h1')!.textContent).toBe('Orders');
      expect(editorLink(shown)!.textContent!.trim()).toBe('Edit Flow');
      expect(editorLink(shown)!.getAttribute('href')).toContain('/flow/editor/7?');
    });

    it('is not offered to a user without the Admin role, who still gets the stats and Refresh', () => {
      const shown = open(['ROLE_USER']);

      expect(shown.querySelector('h1')!.textContent).toBe('Orders');
      expect(editorLink(shown)).toBeNull();
      expect(shown.querySelector('jhi-flow-run-stats')).not.toBeNull();
      expect(Array.from(shown.querySelectorAll('button')).map(button => button.textContent!.trim())).toEqual(['Refresh']);
    });
  });
});
