import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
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
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: NgbActiveModal, useValue: activeModal }],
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
  /** Opens the role and the Channel kind, unless they are open already. */
  const showAdvanced = (fixture: ComponentFixture<AddFlowDialogComponent>): ComponentFixture<AddFlowDialogComponent> => {
    if (el(fixture, 'add-flow-advanced').getAttribute('aria-expanded') !== 'true') {
      pick(fixture, 'add-flow-advanced');
    }
    return fixture;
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
  /** Each Channel kind card as its title and what it says, `Title: description`. */
  const kindCards = (fixture: ComponentFixture<AddFlowDialogComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('input[name="kind"]')).map(radio => {
      const card = radio.closest('label')!;
      const part = (selector: string): string => card.querySelector(selector)!.textContent!.trim();
      return `${part('.add-flow-card-title')}: ${part('.add-flow-card-description')}`;
    });
  /** The title of each Flow type card. */
  const typeCards = (fixture: ComponentFixture<AddFlowDialogComponent>): string[] =>
    Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy^="add-flow-type-"]')).map(radio =>
      radio.closest('label')!.querySelector('.add-flow-card-title')!.textContent!.trim(),
    );

  it('offers every role with what it does, the first preselected, and a name for it', () => {
    const fixture = showAdvanced(open());

    expect(fixture.nativeElement.querySelector('#add-flow-title').textContent.trim()).toBe('Add a Flow');
    expect(roleCards(fixture)).toEqual([
      'Source: Takes messages in from outside Assimbly, a schedule or an API, never from another Flow.',
      'Action: Receives from and sends to other Flows and stays inside Assimbly; it may enrich the message from a System.',
      'Sink: Receives from another Flow and delivers the message to its final destination.',
    ]);
    expect(el<HTMLInputElement>(fixture, 'add-flow-role-source').checked).toBe(true);
    expect(name(fixture)).toBe('Source 1');
    expect(el(fixture, 'add-flow-name').hasAttribute('ngbAutofocus')).toBe(true);
    expect(fixture.nativeElement.querySelector('label[for="add-flow-name"]').textContent.trim()).toBe('Name');
    expect(el(fixture, 'add-flow-kind-sync')).toBeNull();
  });

  describe('the advanced options', () => {
    const toggle = (fixture: ComponentFixture<AddFlowDialogComponent>): [string | null, string] => [
      el(fixture, 'add-flow-advanced').getAttribute('aria-expanded'),
      el(fixture, 'add-flow-advanced').textContent!.trim(),
    ];
    const follows = (first: HTMLElement, second: HTMLElement): boolean =>
      !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

    it('are closed at first: only the name and the Flow type are asked', () => {
      const fixture = open({ askKind: true, brokers });

      expect(toggle(fixture)).toEqual(['false', 'Show advanced options']);
      expect([name(fixture), typeCards(fixture)]).toEqual(['Source 1', ['Visual Flow', 'API']]);
      expect([el(fixture, 'add-flow-role-source'), el(fixture, 'add-flow-kind-sync')]).toEqual([null, null]);
      expect(fixture.nativeElement.querySelector('.modal-body input')).toBe(el(fixture, 'add-flow-name'));
      expect(follows(el(fixture, 'add-flow-type-visual'), el(fixture, 'add-flow-advanced'))).toBe(true);
    });

    it('open and close with the toggle after the Flow type, the role and then the Channel kind below it', () => {
      const fixture = open({ askKind: true });

      pick(fixture, 'add-flow-advanced');
      expect(toggle(fixture)).toEqual(['true', 'Hide advanced options']);
      expect(follows(el(fixture, 'add-flow-advanced'), el(fixture, 'add-flow-role-source'))).toBe(true);
      expect(follows(el(fixture, 'add-flow-role-source'), el(fixture, 'add-flow-kind-sync'))).toBe(true);

      pick(fixture, 'add-flow-advanced');
      expect(toggle(fixture)).toEqual(['false', 'Show advanced options']);
      expect([el(fixture, 'add-flow-role-source'), el(fixture, 'add-flow-kind-sync')]).toEqual([null, null]);
    });

    it('need no visit: with only a name typed, Add closes with the first role, Visual and Sync where a Channel kind is asked', () => {
      const added = (setup: Partial<AddFlowSetup>): unknown => {
        const fixture = open(setup);
        type(fixture, 'add-flow-name', 'Order mail');
        submit(fixture).click();
        return activeModal.close.mock.lastCall![0];
      };

      // From the Add button, after a card's + and before a card's +.
      expect(added({})).toEqual({ role: 'source', name: 'Order mail', editorType: 'visual' });
      expect(added({ roles: ['action', 'sink'], askKind: true, brokers })).toEqual({
        role: 'action',
        name: 'Order mail',
        editorType: 'visual',
        channel: { kind: 'Sync' },
      });
      expect(added({ roles: ['source', 'action'], askKind: true, kind: 'Queue', connectionId: 5, brokers })).toEqual({
        role: 'source',
        name: 'Order mail',
        editorType: 'visual',
        channel: { kind: 'Queue', connectionId: 5 },
      });
    });

    it('start open when a Queue or Topic given still needs a Connection or a Topic name, which Add waits for', () => {
      const queue = open({ askKind: true, kind: 'Queue', brokers });
      expect([toggle(queue)[0], submit(queue).disabled, el(queue, 'add-flow-broker') !== null]).toEqual(['true', true, true]);

      const topic = open({ askKind: true, kind: 'Topic', connectionId: 4, brokers });
      expect([toggle(topic)[0], submit(topic).disabled, el(topic, 'add-flow-topic') !== null]).toEqual(['true', true, true]);

      // A missing name is shown above, so they stay closed for it.
      const unnamed = open({ askKind: true, kind: 'Queue', connectionId: 4, brokers });
      type(unnamed, 'add-flow-name', ' ');
      expect([toggle(unnamed)[0], submit(unnamed).disabled]).toEqual(['false', true]);
    });
  });

  it('offers Visual Flow or API for a Source, and Visual Flow or Mapper for an Action or Sink', () => {
    const fixture = showAdvanced(open());
    expect(typeCards(fixture)).toEqual(['Visual Flow', 'API']);
    expect(el<HTMLInputElement>(fixture, 'add-flow-type-visual').checked).toBe(true);

    pick(fixture, 'add-flow-role-action');
    expect(typeCards(fixture)).toEqual(['Visual Flow', 'Mapper']);

    pick(fixture, 'add-flow-role-sink');
    expect(typeCards(fixture)).toEqual(['Visual Flow', 'Mapper']);
  });

  it('falls back to Visual Flow when the role chosen does not offer the type chosen', () => {
    const fixture = showAdvanced(open({ roles: ['action', 'source'] }));
    pick(fixture, 'add-flow-type-mapper');

    pick(fixture, 'add-flow-role-source');
    expect(el<HTMLInputElement>(fixture, 'add-flow-type-visual').checked).toBe(true);
    submit(fixture).click();

    expect(activeModal.close).toHaveBeenCalledWith({ role: 'source', name: 'Source 1', editorType: 'visual' });
  });

  describe('an API', () => {
    const note = (fixture: ComponentFixture<AddFlowDialogComponent>): string =>
      el(fixture, 'add-flow-api-note').textContent!.replace(/\s+/g, ' ').trim();

    it('closes with the choice like a Visual Flow, without a Channel kind and without leaving the canvas', () => {
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
      const fixture = open({ integrationId: 3 });
      expect(el(fixture, 'add-flow-api-note')).toBeNull();

      type(fixture, 'add-flow-name', ' Order API ');
      pick(fixture, 'add-flow-type-api');

      expect(submit(fixture).textContent!.trim()).toBe('Add');
      expect(submit(fixture).querySelector('svg')!.getAttribute('data-icon')).toBe('plus');
      expect(note(fixture)).toBe(
        'Creates an API with a POST / Operation in this Integration; its Handler Flow is the node. Open the API Designer from it.',
      );

      submit(fixture).click();
      expect(activeModal.close).toHaveBeenCalledWith({ role: 'source', name: 'Order API', editorType: 'api' });
      expect(activeModal.dismiss).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('is not joined from a +, so it asks no Channel kind and says so', () => {
      const fixture = showAdvanced(open({ roles: ['source', 'action'], askKind: true }));
      pick(fixture, 'add-flow-type-api');

      expect(el(fixture, 'add-flow-kind-sync')).toBeNull();
      expect(note(fixture)).toContain('It is not joined to the Flow: a Handler Flow answers each request with its Response.');

      submit(fixture).click();
      expect(activeModal.close).toHaveBeenCalledWith({ role: 'source', name: 'Source 1', editorType: 'api' });
    });

    it('hides a fixed Channel kind too, and keeps the name rules', () => {
      const fixture = showAdvanced(open({ askKind: true, takenNames: ['Order API'], fixedKind: { kind: 'Queue', reason: 'Fixed.' } }));
      pick(fixture, 'add-flow-type-api');

      expect(el(fixture, 'add-flow-kind-fixed')).toBeNull();
      type(fixture, 'add-flow-name', 'order api');
      expect(submit(fixture).disabled).toBe(true);
      fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

      expect(activeModal.close).not.toHaveBeenCalled();
    });
  });

  it('offers only the roles given', () => {
    const fixture = showAdvanced(open({ roles: ['action', 'sink'] }));

    expect(roleCards(fixture).map(card => card.split(':')[0])).toEqual(['Action', 'Sink']);
    expect(el<HTMLInputElement>(fixture, 'add-flow-role-action').checked).toBe(true);
    expect(name(fixture)).toBe('Action 1');
  });

  it('proposes a free name after the Integration and the role chosen until the user types one', () => {
    const fixture = showAdvanced(
      open({ integrationName: 'Order', takenNames: ['order source 1', 'ORDER SINK 1', 'Order Sink 2 ', 'Order intake'] }),
    );
    expect(name(fixture)).toBe('Order Source 2');

    pick(fixture, 'add-flow-role-sink');
    expect(name(fixture)).toBe('Order Sink 3');

    type(fixture, 'add-flow-name', 'Order store');
    pick(fixture, 'add-flow-role-action');
    expect(name(fixture)).toBe('Order store');
  });

  describe('the suggested name', () => {
    const selection = (field: HTMLInputElement): [number | null, number | null] => [field.selectionStart, field.selectionEnd];

    it('is selected once ngbAutofocus focuses the field as the modal opens, so typing replaces it', async () => {
      const chosen = addAFlow(TestBed.inject(NgbModal), {
        roles: ['source'],
        takenNames: [],
        brokers: [],
        topics: [],
        integrationName: 'Order',
      });
      TestBed.tick();
      await new Promise(resolve => setTimeout(resolve));
      const field = document.querySelector<HTMLInputElement>('[data-cy="add-flow-name"]')!;

      expect([document.activeElement === field, field.value, ...selection(field)]).toEqual([true, 'Order Source 1', 0, 14]);

      // What a keystroke does to a selection.
      field.setRangeText('W', field.selectionStart!, field.selectionEnd!, 'end');
      field.dispatchEvent(new Event('input'));
      document.querySelector<HTMLButtonElement>('[data-cy="add-flow-submit"]')!.click();
      expect(await chosen).toEqual({ role: 'source', name: 'W', editorType: 'visual' });
    });

    it('is selected whole when the field gets focus, until the user types', () => {
      const fixture = open({ integrationName: 'Order' });
      const field = el<HTMLInputElement>(fixture, 'add-flow-name');

      field.focus();
      expect(selection(field)).toEqual([0, 'Order Source 1'.length]);

      type(fixture, 'add-flow-name', 'Order intake');
      field.blur();
      field.setSelectionRange(5, 5);
      field.focus();
      expect(selection(field)).toEqual([5, 5]);
    });

    it('is selected again after a role change only while the field has focus', () => {
      const fixture = showAdvanced(open({ integrationName: 'Order' }));
      const field = el<HTMLInputElement>(fixture, 'add-flow-name');
      field.focus();

      pick(fixture, 'add-flow-role-action');
      expect([field.value, ...selection(field)]).toEqual(['Order Action 1', 0, 'Order Action 1'.length]);

      el<HTMLInputElement>(fixture, 'add-flow-role-sink').focus();
      pick(fixture, 'add-flow-role-sink');
      expect([field.value, ...selection(field)]).toEqual(['Order Sink 1', 'Order Sink 1'.length, 'Order Sink 1'.length]);
    });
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
    const fixture = showAdvanced(open());
    pick(fixture, 'add-flow-role-action');
    type(fixture, 'add-flow-name', ' Order intake ');

    submit(fixture).click();
    pick(fixture, 'add-flow-type-mapper');
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

    expect(activeModal.close.mock.calls).toEqual([
      [{ role: 'action', name: 'Order intake', editorType: 'visual' }],
      [{ role: 'action', name: 'Order intake', editorType: 'mapper' }],
    ]);
  });

  it('closes without a choice on Cancel and on the ×', () => {
    const fixture = open();

    pick(fixture, 'add-flow-cancel');
    fixture.nativeElement.querySelector('.btn-close').click();

    expect(activeModal.dismiss).toHaveBeenCalledTimes(2);
    expect(activeModal.close).not.toHaveBeenCalled();
  });

  describe('the Channel kind', () => {
    it('is Sync unless chosen, and closes with the kind chosen', () => {
      const fixture = showAdvanced(open({ roles: ['action', 'sink'], askKind: true }));
      expect(el<HTMLInputElement>(fixture, 'add-flow-kind-sync').checked).toBe(true);

      submit(fixture).click();
      pick(fixture, 'add-flow-kind-async');
      submit(fixture).click();

      expect(activeModal.close.mock.calls.map(([choice]) => choice.channel)).toEqual([{ kind: 'Sync' }, { kind: 'Async' }]);
    });

    it('offers each kind as a card that says what it means, the chosen one marked', () => {
      const fixture = showAdvanced(open({ askKind: true, brokers }));

      expect(kindCards(fixture)).toEqual([
        'Sync: The sending Flow waits until the receiving Flow has handled the message.',
        "Async: The message waits in the Gateway's memory until the receiving Flow takes it, so the sending Flow can go on at once.",
        'Queue: The message waits in a queue on the Broker until the receiving Flow takes it.',
        'Topic: The message is published on a Topic on the Broker; every running Flow that listens to it gets a copy.',
      ]);
      const chosen = (): string[] =>
        Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.add-flow-card-chosen input[name="kind"]')).map(radio =>
          radio.getAttribute('data-cy')!,
        );
      expect(chosen()).toEqual(['add-flow-kind-sync']);

      pick(fixture, 'add-flow-kind-topic');
      expect(chosen()).toEqual(['add-flow-kind-topic']);
    });

    it('offers only the kinds given, with why, starting on the first when the kind given is not one of them', () => {
      const fixture = showAdvanced(
        open({
          askKind: true,
          kind: 'Queue',
          kinds: ['Sync', 'Async'],
          kindsReason: 'Order API waits for the answer.',
          brokers: [{ id: 1, name: 'Gateway broker', type: 'activemq' }],
        }),
      );
      const offered = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('input[name="kind"]'));

      expect(offered.map(radio => [radio.value, radio.checked])).toEqual([
        ['Sync', true],
        ['Async', false],
      ]);
      expect(el(fixture, 'add-flow-kinds-reason').textContent!.trim()).toBe('Order API waits for the answer.');

      const withoutBroker = showAdvanced(open({ askKind: true, kinds: ['Sync', 'Async'] }));
      expect(el(withoutBroker, 'add-flow-broker-reason')).toBeNull();
    });

    it('offers Queue and Topic disabled with the reason while there is no Connection to a Broker', () => {
      const fixture = showAdvanced(open({ askKind: true }));

      for (const kind of ['queue', 'topic']) {
        const radio = el<HTMLInputElement>(fixture, `add-flow-kind-${kind}`);
        const card = radio.closest('label')!;
        expect([
          radio.disabled,
          radio.getAttribute('aria-describedby'),
          card.title,
          card.classList.contains('add-flow-card-disabled'),
        ]).toEqual([true, 'add-flow-broker-reason', 'Queue and Topic need a Connection to a Broker. Add one under Connections.', true]);
      }
      // They still say what they mean; Sync and Async are offered as usual.
      expect(kindCards(fixture).slice(2)).toEqual([
        'Queue: The message waits in a queue on the Broker until the receiving Flow takes it.',
        'Topic: The message is published on a Topic on the Broker; every running Flow that listens to it gets a copy.',
      ]);
      expect(el(fixture, 'add-flow-kind-sync').closest('label')!.classList.contains('add-flow-card-disabled')).toBe(false);
      expect(el(fixture, 'add-flow-broker-reason').textContent!.trim()).toBe(
        'Queue and Topic need a Connection to a Broker. Add one under Connections.',
      );
    });

    it('asks for the Connection to a Broker of a Queue, preselected when there is only one', () => {
      const fixture = showAdvanced(open({ askKind: true, brokers }));
      pick(fixture, 'add-flow-kind-queue');
      expect(submit(fixture).disabled).toBe(true);

      const select = el<HTMLSelectElement>(fixture, 'add-flow-broker');
      select.value = '5';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      submit(fixture).click();
      expect(activeModal.close).toHaveBeenLastCalledWith(expect.objectContaining({ channel: { kind: 'Queue', connectionId: 5 } }));

      const single = showAdvanced(open({ askKind: true, brokers: [brokers[1]] }));
      pick(single, 'add-flow-kind-queue');
      expect(el<HTMLSelectElement>(single, 'add-flow-broker').value).toBe('5');
      expect(submit(single).disabled).toBe(false);
    });

    it('asks for a valid Topic name, suggesting the Topics in use', () => {
      const fixture = showAdvanced(open({ askKind: true, brokers: [brokers[0]], topics: ['invoices', 'orders'] }));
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
      const fixture = showAdvanced(open({ askKind: true, brokers, kind: 'Topic', connectionId: 5, topic: 'orders' }));

      expect(el<HTMLInputElement>(fixture, 'add-flow-kind-topic').checked).toBe(true);
      expect([el<HTMLSelectElement>(fixture, 'add-flow-broker').value, el<HTMLInputElement>(fixture, 'add-flow-topic').value]).toEqual([
        '5',
        'orders',
      ]);
      // Without a Broker a Queue or Topic can't be, so it starts on Sync.
      expect(el<HTMLInputElement>(showAdvanced(open({ askKind: true, kind: 'Queue' })), 'add-flow-kind-sync').checked).toBe(true);
    });

    it('shows a fixed kind read-only with why, and closes without a kind', () => {
      const reason = 'Every Channel into Order store is Queue: the receiving Flow sets the kind.';
      const fixture = showAdvanced(open({ roles: ['source', 'action'], askKind: true, fixedKind: { kind: 'Queue', reason } }));

      expect(el(fixture, 'add-flow-kind-sync')).toBeNull();
      expect([
        el(fixture, 'add-flow-kind-fixed-kind').textContent!.trim(),
        el(fixture, 'add-flow-kind-fixed-hint').textContent!.trim(),
        el(fixture, 'add-flow-kind-fixed-reason').textContent!.trim(),
      ]).toEqual(['Queue', 'The message waits in a queue on the Broker until the receiving Flow takes it.', reason]);
      submit(fixture).click();
      expect(activeModal.close).toHaveBeenCalledWith({ role: 'source', name: 'Source 1', editorType: 'visual' });
    });
  });

  it('opens with the setup given and resolves with the choice, or undefined when closed without one', async () => {
    const modal = TestBed.inject(NgbModal);
    const instance = {};
    const setup: AddFlowSetup = { roles: ['sink'], takenNames: [], brokers: [], topics: [], integrationName: 'Order' };
    const choice = { role: 'sink', name: 'Order Sink 1', editorType: 'visual' };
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
