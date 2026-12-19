import { Location } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { Subject, of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { ApiService } from 'app/entities/api/api.service';
import { ConfirmDialogComponent } from 'app/entities/flow/editor/confirm-dialog.component';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { LinkService } from 'app/entities/link/link.service';
import { StepService } from 'app/entities/step/step.service';
import { IFlow } from 'app/shared/model/flow.model';
import { ILink } from 'app/shared/model/link.model';
import { IStep } from 'app/shared/model/step.model';

import ExplorerTree from './explorer-tree';

@Component({ template: '' })
class Page {}

const link = (name: string, bound: 'in' | 'out'): ILink => ({ name, bound, transport: 'sync' });
const step = (id: number, stepType: string, links: ILink[], extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType: 'file', uri: `file:dir${id}`, links, ...extra }) as IStep;

/** Saved Sink first: the tree follows the Links from the Source, not the order the Steps were read in. */
const orders: IFlow = {
  id: 7,
  name: 'Orders',
  editorType: 'visual',
  integrationId: 3,
  steps: [
    step(13, 'SINK', [link('7-13', 'in')]),
    step(10, 'SOURCE', [link('7-12', 'out')]),
    step(12, 'ACTION', [link('7-12', 'in'), link('7-13', 'out')], { name: 'Check', componentType: 'log', uri: 'log:check' }),
  ],
};
const routes: IFlow = { id: 8, name: 'Routes', editorType: 'route', integrationId: 3 };

describe('ExplorerTree', () => {
  let fixture: ComponentFixture<ExplorerTree>;
  let integrationQuery: jest.Mock;
  let flowsOf: jest.Mock;
  let flowFind: jest.Mock;
  let flowUpdate: jest.Mock;
  let stepsUpdate: jest.Mock;
  let stepDelete: jest.Mock;
  const admin = signal(true);

  const respond = <T>(body: T) => of(new HttpResponse({ body }));
  const nodes = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('[data-cy="explorer-node"]'));
  const node = (kind: string, id: number | string): HTMLElement =>
    fixture.nativeElement.querySelector(`[data-kind="${kind}"][data-node-id="${id}"]`);
  const names = (): string[] => nodes().map(item => item.querySelector('.explorer__label')!.textContent!.trim());
  const statuses = (): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="explorer-status"]')).map(item => item.textContent!.trim());
  const toggle = (kind: string, id: number): void => {
    node(kind, id).querySelector<HTMLElement>('[data-cy="explorer-toggle"]')!.click();
    fixture.detectChanges();
  };
  const create = (): void => {
    fixture = TestBed.createComponent(ExplorerTree);
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.removeItem('jhi-explorer-open');
    admin.set(true);
    integrationQuery = jest.fn(() =>
      respond([
        { id: 3, name: 'Order process' },
        { id: 1, name: 'default', standalone: true },
      ]),
    );
    flowsOf = jest.fn((id: number) => respond(id === 3 ? [orders, routes] : []));
    flowFind = jest.fn((id: number) => respond(id === 7 ? orders : routes));
    flowUpdate = jest.fn((flow: IFlow) => respond(flow));
    stepsUpdate = jest.fn((steps: IStep[]) => respond(steps));
    stepDelete = jest.fn(() => respond(null));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Page }]),
        { provide: IntegrationService, useValue: { query: integrationQuery } },
        { provide: FlowService, useValue: { getFlowByIntegrationId: flowsOf, find: flowFind, update: flowUpdate } },
        { provide: StepService, useValue: { updateMultiple: stepsUpdate, delete: stepDelete } },
        { provide: LinkService, useValue: { deleteByStepId: () => respond(null), create: (sent: ILink) => respond(sent) } },
        { provide: ApiService, useValue: { handlerOf: jest.fn(() => of({ method: 'GET', fullPath: '/orders', declaredStatuses: [] })) } },
        { provide: AccountService, useValue: { hasAnyAuthority: () => admin() } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  });

  afterEach(() => localStorage.removeItem('jhi-explorer-open'));

  it('reads only the Integrations at start, the Default Integration first, as a tree with one tab stop', () => {
    create();

    expect(names()).toEqual(['default', 'Order process']);
    expect(integrationQuery.mock.calls[0][1].get(HANDLES_OWN_ERRORS)).toBe(true);
    expect(flowsOf).not.toHaveBeenCalled();
    const tree: HTMLElement = fixture.nativeElement.querySelector('[data-cy="explorer-tree"]');
    expect(tree.getAttribute('role')).toBe('tree');
    expect(tree.getAttribute('aria-label')).toBeTruthy();
    const integration = node('integration', 3);
    expect([integration.getAttribute('role'), integration.getAttribute('aria-level'), integration.getAttribute('aria-expanded')]).toEqual([
      'treeitem',
      '1',
      'false',
    ]);
    expect(integration.querySelector('a')!.getAttribute('href')).toBe('/integrations/3');
    expect(nodes().map(item => item.getAttribute('tabindex'))).toEqual(['0', '-1']);
  });

  it('reads the Flows of an Integration when it first opens, and not again when it opens again', () => {
    create();

    toggle('integration', 3);
    toggle('integration', 3);
    toggle('integration', 3);

    expect(flowsOf).toHaveBeenCalledTimes(1);
    expect(flowsOf).toHaveBeenCalledWith(3, { size: 1000 }, expect.anything());
    expect(flowsOf.mock.calls[0][2].get(HANDLES_OWN_ERRORS)).toBe(true);
    const group = node('integration', 3).querySelector(':scope > [role="group"]')!;
    expect(Array.from(group.querySelectorAll(':scope > [role="treeitem"]')).map(item => item.getAttribute('data-node-id'))).toEqual([
      '7',
      '8',
    ]);
    expect(node('flow', 7).getAttribute('aria-level')).toBe('2');
    expect(node('flow', 7).querySelector('a')!.getAttribute('href')).toBe('/flow/editor/7?mode=edit&editor=flow&id=7');
  });

  it("lists a Flow's saved Steps as a message passes them, each opening in the Step editor, without reading the Flow", () => {
    create();
    toggle('integration', 3);

    toggle('flow', 7);

    expect(flowFind).not.toHaveBeenCalled();
    const steps = Array.from(node('flow', 7).querySelectorAll<HTMLElement>('[data-kind="step"]'));
    expect(steps.map(item => [item.getAttribute('data-node-id'), item.textContent!.trim()])).toEqual([
      ['10', 'File'],
      ['12', 'Check'],
      ['13', 'File'],
    ]);
    expect(steps[1].getAttribute('aria-level')).toBe('3');
    expect(steps[1].hasAttribute('aria-expanded')).toBe(false);
    expect(steps[1].querySelector('a')!.getAttribute('href')).toBe('/flow/editor/7?mode=edit&editor=flow&id=7&step=12');
  });

  it('draws a Camel route Flow as a leaf', () => {
    create();
    toggle('integration', 3);

    const route = node('flow', 8);
    expect(route.hasAttribute('aria-expanded')).toBe(false);
    expect(route.querySelector('[data-cy="explorer-toggle"]')).toBeNull();
    expect(route.querySelector('a')!.getAttribute('href')).toBe('/flow/editor/8?mode=edit&editor=route&id=8');
  });

  it('says while a level is read, when it holds nothing, and when it could not be read', () => {
    const flows = new Subject<HttpResponse<IFlow[]>>();
    flowsOf.mockReturnValueOnce(flows);
    create();

    toggle('integration', 3);
    expect(statuses()).toEqual(['Loading…']);
    flows.error(new Error('offline'));
    fixture.detectChanges();
    expect(statuses()).toEqual(['Could not be read']);

    toggle('integration', 1);
    // The Default Integration comes first.
    expect(statuses()).toEqual(['Nothing here yet', 'Could not be read']);
  });

  it('says so when the Integrations could not be read', () => {
    integrationQuery.mockReturnValue(throwError(() => new Error('offline')));
    create();

    expect(nodes()).toEqual([]);
    expect(statuses()).toEqual(['Could not be read']);
  });

  it('remembers the open nodes and opens them again, forgetting what no longer exists', () => {
    localStorage.setItem('jhi-explorer-open', JSON.stringify(['integration:99', 'integration:3/flow:66']));
    create();
    toggle('integration', 3);
    toggle('flow', 7);

    expect(JSON.parse(localStorage.getItem('jhi-explorer-open')!)).toEqual(['integration:3', 'integration:3/flow:7']);

    fixture.destroy();
    create();
    expect(node('integration', 3).getAttribute('aria-expanded')).toBe('true');
    expect(node('flow', 7).getAttribute('aria-expanded')).toBe('true');
    expect(node('step', 12)).not.toBeNull();
    expect(flowsOf).toHaveBeenCalledTimes(2);
  });

  describe('the address', () => {
    const current = (): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[aria-current="page"]')).map(
        item => `${item.dataset['kind']}:${item.dataset['nodeId']}`,
      );

    it("marks the Integration of an Integration's canvas", async () => {
      create();
      await TestBed.inject(Router).navigateByUrl('/integrations/3?view=list');
      fixture.detectChanges();

      expect(current()).toEqual(['integration:3']);
      expect(node('integration', 3).querySelector('.explorer__row')!.classList.contains('active')).toBe(true);
      expect(flowsOf).not.toHaveBeenCalled();
    });

    it('marks the Flow of the Flow editor and opens its Integration, read once to find it', async () => {
      create();
      await TestBed.inject(Router).navigateByUrl('/flow/editor/8?mode=edit&editor=route&id=8');
      fixture.detectChanges();

      expect(flowFind).toHaveBeenCalledTimes(1);
      expect(flowFind.mock.calls[0][1].get(HANDLES_OWN_ERRORS)).toBe(true);
      expect(node('integration', 3).getAttribute('aria-expanded')).toBe('true');
      expect(current()).toEqual(['flow:8']);
      // The node of the address takes the tab stop.
      expect(node('flow', 8).getAttribute('tabindex')).toBe('0');
    });

    it('marks the Step the Flow editor writes into the address itself, and opens its Flow', async () => {
      create();
      toggle('integration', 3);
      await TestBed.inject(Router).navigateByUrl('/flow/editor/7?mode=edit&editor=flow&id=7');
      fixture.detectChanges();
      expect(current()).toEqual(['flow:7']);

      TestBed.inject(Location).go('/flow/editor/7?mode=edit&editor=flow&id=7&step=12');
      fixture.detectChanges();

      expect(node('flow', 7).getAttribute('aria-expanded')).toBe('true');
      expect(current()).toEqual(['step:12']);
      // The Flow's Integration was known from its Flows.
      expect(flowFind).not.toHaveBeenCalled();
    });

    it('opens nodes but never closes one the user opened', async () => {
      create();
      toggle('integration', 1);
      await TestBed.inject(Router).navigateByUrl('/flow/editor/7?mode=edit&editor=flow&id=7');
      fixture.detectChanges();

      expect([1, 3].map(id => node('integration', id).getAttribute('aria-expanded'))).toEqual(['true', 'true']);
    });
  });

  it('reads again when an Integration or a Flow changes, keeping open nodes open', () => {
    create();
    toggle('integration', 3);
    flowsOf.mockReturnValue(respond([orders, routes, { id: 9, name: 'Invoices', editorType: 'visual' }]));

    TestBed.inject(EventManager).broadcast(new EventWithContent('flowListModification', 'saved'));
    fixture.detectChanges();

    expect(integrationQuery).toHaveBeenCalledTimes(2);
    expect(flowsOf).toHaveBeenCalledTimes(2);
    expect(node('integration', 3).getAttribute('aria-expanded')).toBe('true');
    expect(node('flow', 9)).not.toBeNull();

    TestBed.inject(EventManager).broadcast(new EventWithContent('integrationListModification', 'saved'));
    fixture.nativeElement.querySelector('[data-cy="explorer-refresh"]').click();
    expect(integrationQuery).toHaveBeenCalledTimes(4);

    // The Flow editor stored a Flow: its Steps may be new, renamed or gone.
    TestBed.inject(EventManager).broadcast(new EventWithContent('flowSaved', 7));
    expect(integrationQuery).toHaveBeenCalledTimes(5);
  });

  it('shows a user without the Admin role the Integrations and the names of their Flows, without what they cannot open', () => {
    admin.set(false);
    create();
    toggle('integration', 3);

    const flow = node('flow', 7);
    expect(flow.textContent!.trim()).toBe('Orders');
    expect(flow.querySelector('a')).toBeNull();
    expect(flow.hasAttribute('aria-expanded')).toBe(false);
    expect(node('integration', 3).querySelector('a')!.getAttribute('href')).toBe('/integrations/3');
  });

  const press = (key: string, init: KeyboardEventInit = {}): void => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    );
    fixture.detectChanges();
  };
  const focused = (): string =>
    `${(document.activeElement as HTMLElement).dataset['kind']}:${(document.activeElement as HTMLElement).dataset['nodeId']}`;

  describe('the keyboard', () => {
    it('moves through the visible nodes, opens and closes them, and opens the page with Enter', async () => {
      create();
      document.body.appendChild(fixture.nativeElement);
      node('integration', 1).focus();

      press('ArrowDown');
      expect(focused()).toBe('integration:3');
      press('ArrowRight');
      expect(node('integration', 3).getAttribute('aria-expanded')).toBe('true');
      expect(focused()).toBe('integration:3');
      press('ArrowRight');
      expect(focused()).toBe('flow:7');
      press('ArrowRight');
      press('ArrowRight');
      expect(focused()).toBe('step:10');
      press('End');
      expect(focused()).toBe('flow:8');
      // A leaf neither opens nor moves on Right; Left goes to its parent.
      press('ArrowRight');
      expect(focused()).toBe('flow:8');
      press('ArrowUp');
      expect(focused()).toBe('step:13');
      press('ArrowLeft');
      expect(focused()).toBe('flow:7');
      press('ArrowLeft');
      expect(node('flow', 7).getAttribute('aria-expanded')).toBe('false');
      press('Home');
      expect(focused()).toBe('integration:1');
      expect(nodes().filter(item => item.getAttribute('tabindex') === '0')).toEqual([node('integration', 1)]);

      const opened = jest.fn();
      fixture.componentInstance.opened.subscribe(opened);
      press('ArrowDown');
      press('Enter');
      await fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/integrations/3');
      expect(opened).toHaveBeenCalledTimes(1);
      fixture.nativeElement.remove();
    });
  });

  describe('the menu of a node', () => {
    const menuButton = (kind: string, id: number): HTMLButtonElement | null =>
      node(kind, id).querySelector(':scope > .explorer__row [data-cy="explorer-node-menu"]');
    const menu = (): HTMLElement | null => document.querySelector('[data-cy="explorer-node-menu-items"].show');
    /** The items of the open menu as their label, and why they are blocked. */
    const items = (): string[][] =>
      Array.from<HTMLButtonElement>(menu()?.querySelectorAll('[data-cy="explorer-action"]') ?? []).map(item => [
        item.textContent!.trim(),
        item.disabled ? item.title : '',
      ]);
    const choose = (label: string): void => {
      Array.from<HTMLButtonElement>(menu()!.querySelectorAll('[data-cy="explorer-action"]'))
        .find(item => item.textContent!.trim() === label)!
        .click();
      fixture.detectChanges();
    };
    const rightClick = (target: Element): MouseEvent => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    const field = (): HTMLInputElement | null => fixture.nativeElement.querySelector('[data-cy="explorer-rename-input"]');
    const problem = (): string | undefined =>
      fixture.nativeElement.querySelector('[data-cy="explorer-rename-problem"]')?.textContent.trim();
    const type = (name: string): void => {
      field()!.value = name;
      field()!.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const flowItems = [
      ['Open', ''],
      ['Rename', ''],
      ['Move to Integration', ''],
      ['Export', ''],
      ['Delete', ''],
    ];

    beforeEach(() => {
      create();
      document.body.appendChild(fixture.nativeElement);
      toggle('integration', 3);
    });

    afterEach(() => {
      press('Escape');
      fixture.nativeElement.remove();
    });

    it('opens the same menu from the … button, a right-click and the keyboard, out of the tab order', () => {
      const button = menuButton('flow', 7)!;
      expect([button.getAttribute('tabindex'), button.getAttribute('aria-haspopup'), button.getAttribute('aria-label')]).toEqual([
        '-1',
        'menu',
        'Actions for Orders',
      ]);

      button.click();
      fixture.detectChanges();
      expect(items()).toEqual(flowItems);
      expect(menu()!.getAttribute('aria-label')).toBe('Actions for Orders');
      // The first item takes the focus, and Escape gives it back to the node.
      expect(document.activeElement!.textContent!.trim()).toBe('Open');
      press('Escape');
      expect(menu()).toBeNull();
      expect(focused()).toBe('flow:7');

      const event = rightClick(node('flow', 7).querySelector('.explorer__label')!);
      expect(event.defaultPrevented).toBe(true);
      expect(items()).toEqual(flowItems);
      press('Escape');
      expect(focused()).toBe('flow:7');

      press('F10', { shiftKey: true });
      expect(items()).toEqual(flowItems);
      press('Escape');
      press('ContextMenu');
      expect(items()).toEqual(flowItems);
      press('Escape');

      expect(nodes().filter(item => item.getAttribute('tabindex') === '0')).toEqual([node('flow', 7)]);
    });

    it("gives an Integration its own menu, keeping Delete from the Default Integration with its tile's reason", () => {
      menuButton('integration', 3)!.click();
      fixture.detectChanges();
      expect(items()).toEqual([
        ['Open', ''],
        ['Edit', ''],
        ['Export', ''],
        ['Delete', ''],
      ]);

      // A right-click on another node closes the first menu.
      rightClick(node('integration', 1).querySelector('.explorer__label')!);
      expect(document.querySelectorAll('[data-cy="explorer-node-menu-items"].show').length).toBe(1);
      expect(items()).toEqual([
        ['Open', ''],
        ['Edit', ''],
        ['Export', ''],
        ['Delete', "The Default Integration holds the Standalone Flows, so it can't be deleted."],
      ]);
    });

    describe('of a Step', () => {
      const stepItems = [
        ['Open', ''],
        ['Rename', ''],
        ['Delete', ''],
      ];
      /** Lets the dialog's answer, a promise, reach the edit. */
      const settle = async (): Promise<void> => {
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
      };
      const confirmWith = (choice: string): jest.SpyInstance =>
        jest
          .spyOn(TestBed.inject(NgbModal), 'open')
          .mockReturnValue({ componentInstance: {}, result: Promise.resolve(choice) } as unknown as NgbModalRef);

      beforeEach(() => toggle('flow', 7));

      it('opens Open, Rename and Delete from the … button, a right-click and the keyboard', () => {
        menuButton('step', 12)!.click();
        fixture.detectChanges();
        expect(items()).toEqual(stepItems);
        expect(menu()!.getAttribute('aria-label')).toBe('Actions for Check');
        press('Escape');
        expect(focused()).toBe('step:12');

        const event = rightClick(node('step', 12).querySelector('.explorer__label')!);
        expect(event.defaultPrevented).toBe(true);
        expect(items()).toEqual(stepItems);
        // The right-click on the Step reached its Flow's node too, which left it alone.
        expect(menuButton('flow', 7)!.getAttribute('aria-expanded')).toBe('false');
        press('Escape');

        press('F10', { shiftKey: true });
        expect(items()).toEqual(stepItems);
        press('Escape');
        press('ContextMenu');
        expect(items()).toEqual(stepItems);
        press('Escape');

        expect(nodes().filter(item => item.getAttribute('tabindex') === '0')).toEqual([node('step', 12)]);
      });

      it("keeps the Source from being deleted, in the Flow editor's words", () => {
        menuButton('step', 10)!.click();
        fixture.detectChanges();

        expect(items()).toEqual([
          ['Open', ''],
          ['Rename', ''],
          ['Delete', "The Source can't be deleted: every Flow starts with one."],
        ]);
      });

      it('protects the Steps of the Flow the Flow editor has open; Open still works', async () => {
        await TestBed.inject(Router).navigateByUrl('/flow/editor/7?mode=edit&editor=flow&id=7');
        fixture.detectChanges();
        const reason = 'This Flow is open in the Flow editor. Do this there, or close it first.';

        menuButton('step', 12)!.click();
        fixture.detectChanges();
        expect(items()).toEqual([
          ['Open', ''],
          ['Rename', reason],
          ['Delete', reason],
        ]);
        press('Escape');

        press('F2');
        expect(field()).toBeNull();
      });

      it('renames with F2: its own name in the field, what it shows without one as the placeholder, stored with Enter', () => {
        const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
        node('step', 10).focus();
        press('F2');
        const input = field()!;
        expect([input.value, input.placeholder, input.getAttribute('aria-label'), input.required]).toEqual([
          '',
          'File',
          'Step name',
          false,
        ]);
        press('Escape');
        expect(focused()).toBe('step:10');

        node('step', 12).focus();
        press('F2');
        expect([field()!.value, field()!.placeholder]).toEqual(['Check', 'Log Data']);
        type('Validate');
        press('Enter');

        expect(flowFind).toHaveBeenCalledWith(7, expect.anything());
        expect(stepsUpdate.mock.calls[0][0].map((sent: IStep) => [sent.id, sent.name])).toEqual([
          [13, undefined],
          [10, undefined],
          [12, 'Validate'],
        ]);
        expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
        expect(field()).toBeNull();
        expect(focused()).toBe('step:12');
      });

      it('asks before it deletes a Step, and stores nothing on Cancel', async () => {
        const open = confirmWith('cancel');
        menuButton('step', 12)!.click();
        fixture.detectChanges();

        choose('Delete');
        await settle();

        expect(open).toHaveBeenCalledWith(ConfirmDialogComponent, { backdrop: 'static' });
        expect(open.mock.results[0].value.componentInstance.message).toContain('Check is deleted from the Flow Orders.');
        expect(stepsUpdate).not.toHaveBeenCalled();
        expect(stepDelete).not.toHaveBeenCalled();
      });

      it('says at the node why a Step was not deleted, and reads the tree again', async () => {
        confirmWith('delete');
        stepDelete.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
        menuButton('step', 12)!.click();
        fixture.detectChanges();

        choose('Delete');
        await settle();

        expect(stepDelete).toHaveBeenCalledWith(12);
        expect(integrationQuery).toHaveBeenCalledTimes(2);
        const problem = node('step', 12).querySelector('[data-cy="explorer-node-problem"]')!;
        expect([problem.textContent!.trim(), problem.getAttribute('role')]).toEqual(['The Step could not be deleted.', 'alert']);
      });

      it("says at its Flow's node that a Step is gone once the tree no longer shows it", () => {
        const left: IFlow = { ...orders, steps: [step(10, 'SOURCE', [link('7-13', 'out')]), step(13, 'SINK', [link('7-13', 'in')])] };
        flowFind.mockReturnValue(respond(left));
        flowsOf.mockReturnValue(respond([left, routes]));
        menuButton('step', 12)!.click();
        fixture.detectChanges();

        choose('Delete');

        expect(node('step', 12)).toBeNull();
        expect(node('flow', 7).querySelector('[data-cy="explorer-node-problem"]')!.textContent!.trim()).toBe(
          'This Step is no longer in the Flow.',
        );
        expect(stepDelete).not.toHaveBeenCalled();
      });
    });

    it('protects the Flow the Flow editor has open', async () => {
      await TestBed.inject(Router).navigateByUrl('/flow/editor/7?mode=edit&editor=flow&id=7');
      fixture.detectChanges();
      const reason = 'This Flow is open in the Flow editor. Do this there, or close it first.';

      menuButton('flow', 7)!.click();
      fixture.detectChanges();
      expect(items()).toEqual([
        ['Open', ''],
        ['Rename', reason],
        ['Move to Integration', reason],
        ['Export', ''],
        ['Delete', reason],
      ]);
      press('Escape');

      press('F2');
      expect(field()).toBeNull();
    });

    it('renames a Flow in place: the name selected in a field, stored on the Flow read fresh with Enter, and announced', () => {
      const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
      menuButton('flow', 7)!.click();
      fixture.detectChanges();

      choose('Rename');
      const input = field()!;
      expect([input.value, document.activeElement === input, input.selectionStart, input.selectionEnd]).toEqual(['Orders', true, 0, 6]);
      // The tree's keys leave what is typed alone.
      press('ArrowDown');
      press('Home');
      expect(document.activeElement).toBe(input);

      type('  Invoices ');
      press('Enter');

      expect(flowFind).toHaveBeenCalledWith(7);
      expect(flowUpdate).toHaveBeenCalledWith({ ...orders, name: 'Invoices' });
      expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
      expect(field()).toBeNull();
      expect(focused()).toBe('flow:7');
    });

    it("refuses an empty name, a taken one and the Gateway's refusal in the canvas's words, and stores an unchanged name not at all", () => {
      node('flow', 7).focus();
      press('F2');

      type('   ');
      press('Enter');
      expect([problem(), field()!.classList.contains('is-invalid')]).toEqual(['Give the Flow a name.', true]);
      type('routes');
      press('Enter');
      expect(problem()).toBe('There is a Flow named routes already.');
      expect(flowFind).not.toHaveBeenCalled();

      flowUpdate.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The name is too long.' } })));
      type('Invoices');
      press('Enter');
      expect([problem(), field()!.value]).toEqual(['The name is too long.', 'Invoices']);

      type('Orders ');
      press('Enter');
      expect(flowUpdate).toHaveBeenCalledTimes(1);
      expect(field()).toBeNull();
      expect(focused()).toBe('flow:7');
    });

    it('cancels a rename with Escape, back on the node, still the one tab stop', () => {
      node('flow', 8).focus();
      press('F2');
      type('Something else');

      press('Escape');

      expect(field()).toBeNull();
      expect(flowFind).not.toHaveBeenCalled();
      expect(focused()).toBe('flow:8');
      expect(nodes().filter(item => item.getAttribute('tabindex') === '0')).toEqual([node('flow', 8)]);
    });

    it('offers a user without the Admin role Open and Export on an Integration, and Export only on a Flow', () => {
      admin.set(false);
      fixture.detectChanges();

      menuButton('integration', 3)!.click();
      fixture.detectChanges();
      expect(items()).toEqual([
        ['Open', ''],
        ['Export', ''],
      ]);
      press('Escape');

      menuButton('flow', 7)!.click();
      fixture.detectChanges();
      expect(items()).toEqual([['Export', '']]);
      press('Escape');

      node('flow', 7).focus();
      press('F2');
      expect(field()).toBeNull();
    });
  });
});
