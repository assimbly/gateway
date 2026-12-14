import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbActiveModal, NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { IConnection } from 'app/shared/model/connection.model';

import { AddFlowDialogComponent, AddFlowSetup, addAFlow } from './add-flow-dialog.component';

const brokers: IConnection[] = [
  { id: 4, name: 'Gateway broker', type: 'activemq' },
  { id: 5, name: 'Remote broker', type: 'artemis' },
];

describe('Add a Flow dialog', () => {
  let activeModal: { close: jest.Mock; dismiss: jest.Mock };

  beforeEach(() => {
    activeModal = { close: jest.fn(), dismiss: jest.fn() };
    // Any path, so following an editor link goes somewhere.
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', children: [] }]), { provide: NgbActiveModal, useValue: activeModal }],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
  });

  function open(setup: Partial<AddFlowSetup> = {}): ComponentFixture<AddFlowDialogComponent> {
    const fixture = TestBed.createComponent(AddFlowDialogComponent);
    Object.assign(fixture.componentInstance, { roles: ['source', 'action', 'sink'], takenNames: [], brokers: [], topics: [], ...setup });
    fixture.detectChanges();
    return fixture;
  }

  const el = <T extends HTMLElement = HTMLElement>(fixture: ComponentFixture<AddFlowDialogComponent>, cy: string): T =>
    fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
  const pick = (fixture: ComponentFixture<AddFlowDialogComponent>, cy: string): void => {
    el(fixture, cy).click();
    fixture.detectChanges();
  };
  const type = (fixture: ComponentFixture<AddFlowDialogComponent>, cy: string, value: string): void => {
    const field = el<HTMLInputElement>(fixture, cy);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const name = (fixture: ComponentFixture<AddFlowDialogComponent>): string => el<HTMLInputElement>(fixture, 'add-flow-name').value;
  const submit = (fixture: ComponentFixture<AddFlowDialogComponent>): HTMLButtonElement => el(fixture, 'add-flow-submit');
  /** Each role card as its title and what it says, `Title: description`. */
  const roleCards = (fixture: ComponentFixture<AddFlowDialogComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy^="add-flow-role-"]')).map(radio => {
      const card = radio.closest('label')!;
      const part = (selector: string): string => card.querySelector(selector)!.textContent!.trim();
      return `${part('.add-flow-card-title')}: ${part('.add-flow-card-description')}`;
    });
  const href = (fixture: ComponentFixture<AddFlowDialogComponent>, cy: string): URLSearchParams & { path: string } => {
    const url = new URL(el(fixture, cy).getAttribute('href')!, 'http://localhost');
    return Object.assign(url.searchParams, { path: url.pathname });
  };

  it('offers every role with what it does, the first preselected, and a name for it', () => {
    const fixture = open();

    expect(fixture.nativeElement.querySelector('#add-flow-title').textContent.trim()).toBe('Add a Flow');
    expect(roleCards(fixture)).toEqual([
      'Source: Takes messages in from outside Assimbly, a schedule or an API, never from another Flow.',
      'Action: Receives from and sends to other Flows and stays inside Assimbly; it may enrich the message from a System.',
      'Sink: Receives from another Flow and delivers the message to its final destination.',
    ]);
    expect(el<HTMLInputElement>(fixture, 'add-flow-role-source').checked).toBe(true);
    expect(name(fixture)).toBe('New Source Flow');
    expect(el(fixture, 'add-flow-name').hasAttribute('ngbAutofocus')).toBe(true);
    expect(fixture.nativeElement.querySelector('label[for="add-flow-name"]').textContent.trim()).toBe('Name');
    expect(el(fixture, 'add-flow-kind-sync')).toBeNull();
  });

  it('offers only the roles given', () => {
    const fixture = open({ roles: ['action', 'sink'] });

    expect(roleCards(fixture).map(card => card.split(':')[0])).toEqual(['Action', 'Sink']);
    expect(el<HTMLInputElement>(fixture, 'add-flow-role-action').checked).toBe(true);
    expect(name(fixture)).toBe('New Action Flow');
  });

  it('proposes a free name for the role chosen until the user types one', () => {
    const fixture = open({ takenNames: ['new sink flow', 'Order intake'] });

    pick(fixture, 'add-flow-role-sink');
    expect(name(fixture)).toBe('New Sink Flow 2');

    type(fixture, 'add-flow-name', 'Order store');
    pick(fixture, 'add-flow-role-action');
    expect(name(fixture)).toBe('Order store');
  });

  it('refuses a name that is empty or taken, in any case', () => {
    const fixture = open({ takenNames: ['Order intake'] });

    type(fixture, 'add-flow-name', ' order INTAKE ');
    expect(el(fixture, 'add-flow-name-problem').textContent!.trim()).toBe('There is a Flow named order INTAKE already.');
    expect(el(fixture, 'add-flow-name').getAttribute('aria-describedby')).toBe('add-flow-name-problem');
    expect(submit(fixture).disabled).toBe(true);

    type(fixture, 'add-flow-name', '  ');
    expect(el(fixture, 'add-flow-name-problem').textContent!.trim()).toBe('Give the Flow a name.');
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    expect(activeModal.close).not.toHaveBeenCalled();
  });

  it('closes with the role, the name and Visual, or Mapper when chosen, and without a Channel kind when none is asked', () => {
    const fixture = open();
    type(fixture, 'add-flow-name', ' Order intake ');

    submit(fixture).click();
    pick(fixture, 'add-flow-type-mapper');
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

    expect(activeModal.close.mock.calls).toEqual([
      [{ role: 'source', name: 'Order intake', editorType: 'visual' }],
      [{ role: 'source', name: 'Order intake', editorType: 'mapper' }],
    ]);
  });

  it('closes without a choice on Cancel and on the ×', () => {
    const fixture = open();

    pick(fixture, 'add-flow-cancel');
    fixture.nativeElement.querySelector('.btn-close').click();

    expect(activeModal.dismiss).toHaveBeenCalledTimes(2);
    expect(activeModal.close).not.toHaveBeenCalled();
  });

  it('links Script and Camel route to their editor with the name, role, Integration and way back, and API to the API designer', () => {
    const fixture = open({ integrationId: 3, returnTo: '/integrations/3' });
    pick(fixture, 'add-flow-role-sink');

    const script = href(fixture, 'add-flow-editor-script');
    expect([script.path, ...script.entries()]).toEqual([
      '/flow/editor',
      ['mode', 'edit'],
      ['editor', 'script'],
      ['name', 'New Sink Flow'],
      ['integration', '3'],
      ['role', 'sink'],
      ['returnTo', '/integrations/3'],
    ]);
    expect(href(fixture, 'add-flow-editor-route').get('editor')).toBe('route');
    const api = href(fixture, 'add-flow-editor-api');
    expect([api.path, ...api.entries()]).toEqual(['/rest-apis/new', ['name', 'New Sink Flow']]);

    pick(fixture, 'add-flow-editor-route');
    expect(activeModal.dismiss).toHaveBeenCalled();
  });

  describe('the Channel kind', () => {
    it('is Sync unless chosen, and closes with the kind chosen', () => {
      const fixture = open({ roles: ['action', 'sink'], askKind: true });
      expect(el<HTMLInputElement>(fixture, 'add-flow-kind-sync').checked).toBe(true);

      submit(fixture).click();
      pick(fixture, 'add-flow-kind-async');
      submit(fixture).click();

      expect(activeModal.close.mock.calls.map(([choice]) => choice.channel)).toEqual([{ kind: 'Sync' }, { kind: 'Async' }]);
    });

    it('offers Queue and Topic disabled with the reason while there is no Connection to a Broker', () => {
      const fixture = open({ askKind: true });

      for (const kind of ['queue', 'topic']) {
        const radio = el<HTMLInputElement>(fixture, `add-flow-kind-${kind}`);
        expect([radio.disabled, radio.getAttribute('aria-describedby'), radio.closest('label')!.title]).toEqual([
          true,
          'add-flow-broker-reason',
          'Queue and Topic need a Connection to a Broker. Add one under Connections.',
        ]);
      }
      expect(el(fixture, 'add-flow-broker-reason').textContent!.trim()).toBe(
        'Queue and Topic need a Connection to a Broker. Add one under Connections.',
      );
    });

    it('asks for the Connection to a Broker of a Queue, preselected when there is only one', () => {
      const fixture = open({ askKind: true, brokers });
      pick(fixture, 'add-flow-kind-queue');
      expect(submit(fixture).disabled).toBe(true);

      const select = el<HTMLSelectElement>(fixture, 'add-flow-broker');
      select.value = '5';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      submit(fixture).click();
      expect(activeModal.close).toHaveBeenLastCalledWith(expect.objectContaining({ channel: { kind: 'Queue', connectionId: 5 } }));

      const single = open({ askKind: true, brokers: [brokers[1]] });
      pick(single, 'add-flow-kind-queue');
      expect(el<HTMLSelectElement>(single, 'add-flow-broker').value).toBe('5');
      expect(submit(single).disabled).toBe(false);
    });

    it('asks for a valid Topic name, suggesting the Topics in use', () => {
      const fixture = open({ askKind: true, brokers: [brokers[0]], topics: ['invoices', 'orders'] });
      pick(fixture, 'add-flow-kind-topic');
      expect(submit(fixture).disabled).toBe(true);
      expect(Array.from<HTMLOptionElement>(fixture.nativeElement.querySelectorAll('datalist option')).map(o => o.value)).toEqual([
        'invoices',
        'orders',
      ]);

      type(fixture, 'add-flow-topic', 'new orders');
      expect(el(fixture, 'add-flow-topic-problem').textContent!.trim()).toBe(
        'A Topic name has letters, digits, dots, dashes and underscores only.',
      );
      expect(submit(fixture).disabled).toBe(true);

      type(fixture, 'add-flow-topic', ' orders.eu ');
      submit(fixture).click();
      expect(activeModal.close).toHaveBeenCalledWith(
        expect.objectContaining({ channel: { kind: 'Topic', connectionId: 4, topic: 'orders.eu' } }),
      );
    });

    it('starts on the kind, Broker and Topic given', () => {
      const fixture = open({ askKind: true, brokers, kind: 'Topic', connectionId: 5, topic: 'orders' });

      expect(el<HTMLInputElement>(fixture, 'add-flow-kind-topic').checked).toBe(true);
      expect([el<HTMLSelectElement>(fixture, 'add-flow-broker').value, el<HTMLInputElement>(fixture, 'add-flow-topic').value]).toEqual([
        '5',
        'orders',
      ]);
      // Without a Broker a Queue or Topic can't be, so it starts on Sync.
      expect(el<HTMLInputElement>(open({ askKind: true, kind: 'Queue' }), 'add-flow-kind-sync').checked).toBe(true);
    });

    it('shows a fixed kind read-only with why, and closes without a kind', () => {
      const reason = 'Every Channel into Order store is Queue: the receiving Flow sets the kind.';
      const fixture = open({ roles: ['source', 'action'], askKind: true, fixedKind: { kind: 'Queue', reason } });

      expect(el(fixture, 'add-flow-kind-sync')).toBeNull();
      expect([
        el(fixture, 'add-flow-kind-fixed-kind').textContent!.trim(),
        el(fixture, 'add-flow-kind-fixed-reason').textContent!.trim(),
      ]).toEqual(['Queue', reason]);
      submit(fixture).click();
      expect(activeModal.close).toHaveBeenCalledWith({ role: 'source', name: 'New Source Flow', editorType: 'visual' });
    });
  });

  it('opens with the setup given and resolves with the choice, or undefined when closed without one', async () => {
    const modal = TestBed.inject(NgbModal);
    const instance = {};
    const setup: AddFlowSetup = { roles: ['sink'], takenNames: [], brokers: [], topics: [] };
    const choice = { role: 'sink', name: 'New Sink Flow', editorType: 'visual' };
    const open = jest
      .spyOn(modal, 'open')
      .mockReturnValueOnce({ componentInstance: instance, result: Promise.resolve(choice) } as NgbModalRef)
      .mockReturnValueOnce({ componentInstance: {}, result: Promise.reject(new Error('closed')) } as NgbModalRef);

    expect(await addAFlow(modal, setup)).toEqual(choice);
    expect(await addAFlow(modal, setup)).toBeUndefined();
    expect(open).toHaveBeenCalledWith(AddFlowDialogComponent, { size: 'lg', backdrop: 'static', ariaLabelledBy: 'add-flow-title' });
    expect(instance).toEqual(setup);
  });
});
