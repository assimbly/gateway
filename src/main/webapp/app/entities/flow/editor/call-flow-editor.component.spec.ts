import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { faArrowUpRightFromSquare } from '@fortawesome/free-solid-svg-icons';

import { Flow } from 'app/shared/model/flow.model';
import { Step, StepType } from 'app/shared/model/step.model';

import { CallFlowEditorComponent, CallFlowStep, callFlowKind, callableFlows, transportOption } from './call-flow-editor.component';

const flow = (id: number, name: string, sourceComponent: string, sourceOptions?: string): Flow =>
  Object.assign(new Flow(id, name), {
    steps: [Object.assign(new Step(id * 10, StepType.SOURCE), { componentType: sourceComponent, options: sourceOptions })],
  });

const intake = flow(1, 'Order intake', 'timer');
const store = flow(2, 'Order store', 'flowlink', 'transport=sync');
const queued = flow(3, 'Order queue', 'queue');
const audit = flow(4, 'Order audit', 'flowlink-async', 'transport=async');

describe('Call Flow Components', () => {
  it('lists the Flows with a Call Flow Source of either Channel kind, but not the Flow itself', () => {
    const plain = flow(5, 'Order mail', 'flowlink-async');

    expect(callableFlows([intake, store, queued, audit, plain]).map(callable => callable.id)).toEqual([2, 4, 5]);
    expect(callableFlows([intake, store, audit], 4).map(callable => callable.id)).toEqual([2]);
  });

  it('reads the Channel kind of a Call Flow Component', () => {
    expect(callFlowKind('flowlink')).toBe('Sync');
    expect(callFlowKind('flowlink-async')).toBe('Async');
    expect(callFlowKind('file')).toBeUndefined();
    expect(callFlowKind(null)).toBeUndefined();
  });

  it('gives each Channel kind the transport the runtime takes', () => {
    expect(transportOption('Sync')).toBe('transport=sync');
    expect(transportOption('Async')).toBe('transport=async');
  });
});

describe('CallFlowEditorComponent', () => {
  let fixture: ComponentFixture<CallFlowEditorComponent>;
  let component: CallFlowEditorComponent;
  let stored: CallFlowStep[];

  /** The panel of a Call Flow Step as it is stored. */
  function open(kind: 'ACTION' | 'SINK', componentType: string, options = ''): void {
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('componentType', componentType);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('flows', callableFlows([intake, store, queued, audit]));
    fixture.detectChanges();
  }

  /** Chooses a Flow in the list; without an id, no Flow anymore. */
  function choose(flowId?: number): void {
    component.targetFlowId = flowId ? String(flowId) : '';
    component.emit();
  }

  const text = (selector: string): string | undefined =>
    fixture.nativeElement.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [CallFlowEditorComponent], providers: [provideRouter([])] }).compileComponents();
    TestBed.inject(FaIconLibrary).addIcons(faArrowUpRightFromSquare);

    fixture = TestBed.createComponent(CallFlowEditorComponent);
    component = fixture.componentInstance;
    stored = [];
    component.stepChange.subscribe(change => stored.push(change));
  });

  it('stores a Sink that calls a Flow with a Sync Source as a flowlink with transport=sync', () => {
    open('SINK', 'flowlink');

    choose(2);

    expect(stored).toEqual([{ componentType: 'flowlink', options: 'transport=sync&targetFlowId=2&exchangePattern=InOnly' }]);
  });

  it('stores a Sink that calls a Flow with an Async Source as a flowlink-async with transport=async', () => {
    open('SINK', 'flowlink');

    choose(4);

    expect(stored).toEqual([{ componentType: 'flowlink-async', options: 'transport=async&targetFlowId=4&exchangePattern=InOnly' }]);
  });

  it('stores an Action the same way, waiting for the answer', () => {
    open('ACTION', 'flowlink');

    choose(4);
    choose(2);

    expect(stored).toEqual([
      { componentType: 'flowlink-async', options: 'transport=async&targetFlowId=4&exchangePattern=InOut' },
      { componentType: 'flowlink', options: 'transport=sync&targetFlowId=2&exchangePattern=InOut' },
    ]);
  });

  it('goes back to a flowlink when the Step calls a Flow with a Sync Source instead', () => {
    open('SINK', 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOnly');

    choose(2);

    expect(stored).toEqual([{ componentType: 'flowlink', options: 'transport=sync&targetFlowId=2&exchangePattern=InOnly' }]);
  });

  it('keeps the other options of the Step, except the one only an Async Call Flow knows', () => {
    open('ACTION', 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOut&requestTimeout=3000&routeConfigurationId=7');

    choose(4);
    choose(2);

    expect(stored.map(change => change.options)).toEqual([
      'transport=async&targetFlowId=4&exchangePattern=InOut&requestTimeout=3000&routeConfigurationId=7',
      'transport=sync&targetFlowId=2&exchangePattern=InOut&routeConfigurationId=7',
    ]);
  });

  it('stores the Flow chosen in the list', async () => {
    open('SINK', 'flowlink');
    await fixture.whenStable();
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#call-flow-target');

    expect(Array.from(select.options).map(option => option.text)).toEqual(['Choose a Flow…', 'Order store', 'Order audit']);
    select.value = '4';
    select.dispatchEvent(new Event('change'));

    expect(stored).toEqual([{ componentType: 'flowlink-async', options: 'transport=async&targetFlowId=4&exchangePattern=InOnly' }]);
  });

  it('shows the Channel kind, and that the Source of the called Flow sets it', () => {
    open('SINK', 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOnly');

    expect(component.targetFlowId).toBe('4');
    expect(text('[data-cy="call-flow-kind"]')).toBe('Async: through an in-memory queue. The Source of Order audit sets it.');
    expect(text('[data-cy="call-flow-stored-otherwise"]')).toBeUndefined();
  });

  it('links to the Flow it calls, opened in its own editor', () => {
    open('SINK', 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOnly');

    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-cy="open-called-flow"]');
    expect(link.getAttribute('href')).toBe('/flow/editor/4?mode=edit&editor=flow&id=4');
  });

  it('offers no link until a Flow is chosen', () => {
    open('SINK', 'flowlink');

    expect(fixture.nativeElement.querySelector('[data-cy="open-called-flow"]')).toBeNull();
  });

  it('shows the Channel kind of the Component until a Flow is chosen', () => {
    open('SINK', 'flowlink-async');

    expect(text('[data-cy="call-flow-kind"]')).toBe('Async: through an in-memory queue.');
    expect(text('[data-cy="call-flow-stored-otherwise"]')).toBeUndefined();
  });

  it('keeps the Channel kind of a Step that calls no Flow anymore', () => {
    open('SINK', 'flowlink-async', 'transport=async&targetFlowId=4&exchangePattern=InOnly');

    choose();

    expect(stored).toEqual([{ componentType: 'flowlink-async', options: 'transport=async&exchangePattern=InOnly' }]);
  });

  it('offers to store a Step again that the runtime would not deliver', () => {
    // What the panel stored before for "async: through a queue".
    open('SINK', 'flowlink', 'transport=async&targetFlowId=4&exchangePattern=InOnly');

    expect(text('[data-cy="call-flow-stored-otherwise"]')).toContain(
      'This Step is not stored as Async, so Order audit would not get its messages.',
    );
    fixture.nativeElement.querySelector('[data-cy="call-flow-stored-otherwise"] button').click();

    expect(stored).toEqual([{ componentType: 'flowlink-async', options: 'transport=async&targetFlowId=4&exchangePattern=InOnly' }]);
  });

  it('offers the same for a Step of another Channel kind than the Flow it calls receives with', () => {
    open('ACTION', 'flowlink-async', 'transport=async&targetFlowId=2&exchangePattern=InOut');

    expect(text('[data-cy="call-flow-kind"]')).toBe('Sync: in the same thread. The Source of Order store sets it.');
    expect(text('[data-cy="call-flow-stored-otherwise"]')).toContain('Order store would not get its messages');
  });
});
