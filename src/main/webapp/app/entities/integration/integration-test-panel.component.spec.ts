import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbTooltip } from '@ng-bootstrap/ng-bootstrap';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { loadFlowGraph } from 'app/entities/flow/designer/flow-graph';
import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { FlowTestPanelComponent } from 'app/entities/flow/test/flow-test-panel.component';
import { FlowTestRun } from 'app/entities/flow/test/flow-test-run';
import { IFlow } from 'app/shared/model/flow.model';
import { IStep } from 'app/shared/model/step.model';
import { FlowActionRequest, IntegrationLifecycle, IntegrationTestPanelComponent, TestedFlow } from './integration-test-panel.component';

const orders: IFlow = {
  id: 7,
  steps: [
    { id: 10, stepType: 'SOURCE', componentType: 'file', uri: 'in', links: [{ name: '7-11', bound: 'out' }] },
    { id: 11, stepType: 'SINK', componentType: 'file', uri: 'out', links: [{ name: '7-11', bound: 'in' }] },
  ] as IStep[],
};

const RUN: FlowTestRun = { runId: 'r1', status: 'completed', durationMillis: 5, response: null, error: null, steps: [] };

const stopped: IntegrationLifecycle = {
  status: { running: 0, paused: 0, total: 2, errors: 0, drafts: 0, label: 'Stopped', tone: 'default' },
  main: { action: 'start' },
  menu: [],
};

describe('Integrations → canvas → Tester', () => {
  let fixture: ComponentFixture<IntegrationTestPanelComponent>;
  let http: HttpTestingController;
  let actions: FlowActionRequest[];

  const visual: TestedFlow = {
    id: 7,
    name: 'Order intake',
    graph: loadFlowGraph(orders),
    draftReason: null,
    outdated: false,
    testQuery: { mode: 'edit', editor: 'flow', id: 7, view: 'test' },
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [IntegrationTestPanelComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(IntegrationTestPanelComponent);
    fixture.componentRef.setInput('lifecycle', stopped);
    fixture.componentRef.setInput('flows', [
      { id: 7, name: 'Order intake' },
      { id: 8, name: 'Order store' },
    ]);
    setStatuses({ 7: 'active', 8: 'inactive' });
    actions = [];
    fixture.componentInstance.flowAction.subscribe(request => actions.push(request));
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  function setStatuses(statuses: Record<number, RuntimeStatus>): void {
    fixture.componentRef.setInput('statuses', new Map(Object.entries(statuses).map(([id, status]) => [Number(id), status])));
  }

  function select(flow: TestedFlow | undefined): void {
    fixture.componentRef.setInput('selected', flow);
    fixture.detectChanges();
  }

  const find = (cy: string): HTMLElement | null => fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
  const all = (selector: string): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll(selector));
  const pressed = (): (string | null)[] => ['test-level-integration', 'test-level-flow'].map(cy => find(cy)!.getAttribute('aria-pressed'));
  /** The Integration's own buttons beside the heading, each with whether it is disabled. */
  const integrationButtons = (): [string, boolean][] =>
    all('[data-cy="integration-actions"] button[aria-label]:not([aria-label="More actions"])').map(button => [
      button.getAttribute('aria-label')!,
      (button as HTMLButtonElement).disabled,
    ]);
  const tester = (): FlowTestPanelComponent | undefined =>
    fixture.debugElement.query(By.directive(FlowTestPanelComponent))?.componentInstance;

  it("offers the Integration's own actions under the heading Test, and asks the canvas to run them", () => {
    const runs: string[] = [];
    fixture.componentInstance.runIntegration.subscribe(action => runs.push(action));

    expect(fixture.nativeElement.querySelector('h5')!.textContent!.trim()).toBe('Test');
    expect(integrationButtons()).toEqual([['Start', false]]);
    all('[data-cy="integration-actions"] button[aria-label="Start"]')[0].click();
    expect(runs).toEqual(['start']);

    fixture.componentRef.setInput('lifecycle', {
      ...stopped,
      status: { ...stopped.status, running: 2, label: 'Running', tone: 'started' },
      main: { action: 'stop' },
      menu: ['pause', 'restart'],
    });
    fixture.detectChanges();
    expect(integrationButtons()).toEqual([['Stop', false]]);
    expect(all('[data-cy="integration-actions"] [ngbDropdownItem]').map(item => item.getAttribute('data-cy'))).toEqual([
      'integration-pause',
      'integration-restart',
    ]);
    find('integration-pause')!.click();
    expect(runs).toEqual(['start', 'pause']);
  });

  it("says why the Integration can't run now, and shows the progress of a run", () => {
    fixture.componentRef.setInput('runBlocked', 'Save first');
    fixture.componentRef.setInput('runProgress', 'Starting… 1 of 2');
    fixture.detectChanges();
    const tooltip = fixture.debugElement.query(By.css('[data-cy="integration-actions"]')).injector.get(NgbTooltip);

    expect(integrationButtons()).toEqual([['Start', true]]);
    expect([tooltip.ngbTooltip, tooltip.disableTooltip]).toEqual(['Save first', false]);
    expect(find('tester-progress')!.textContent!.trim()).toBe('Starting… 1 of 2');
  });

  it('lists the Flows of the Integration with their status at first, and a click asks the canvas to select one', () => {
    const selected: number[] = [];
    fixture.componentInstance.selectFlow.subscribe(id => selected.push(id));

    expect(pressed()).toEqual(['true', 'false']);
    expect(
      all('[data-cy="tester-flow"]').map(row => [
        row.querySelector('[data-cy="tester-flow-name"]')!.textContent!.trim(),
        row.querySelector('[data-cy="tester-flow-status"]')!.textContent!.trim(),
      ]),
    ).toEqual([
      ['Order intake', 'Running'],
      ['Order store', 'Stopped'],
    ]);

    all('[data-cy="tester-flow"]')[1].click();
    expect(selected).toEqual([8]);
  });

  it('switches to Flow when a Flow is selected, and back to Integration when none is, or by its switch', () => {
    select(visual);
    // Only the Flow's own Test header, with its Start and Stop, so the Integration's don't stand above it.
    expect([pressed(), find('tester-flows'), find('integration-actions')]).toEqual([['false', 'true'], null, null]);

    find('test-level-integration')!.click();
    fixture.detectChanges();
    expect([pressed(), all('[data-cy="tester-flow"]').length, tester()]).toEqual([['true', 'false'], 2, undefined]);

    find('test-level-flow')!.click();
    fixture.detectChanges();
    expect(tester()).toBeDefined();

    select(undefined);
    expect(pressed()).toEqual(['true', 'false']);
    find('test-level-flow')!.click();
    fixture.detectChanges();
    expect(find('tester-no-flow')!.textContent!.trim()).toBe('Click a Flow on the canvas to test it.');
  });

  it("tests the selected Flow in the Flow editor's Tester, with its status, and asks the canvas for its actions", () => {
    select({ ...visual, draftReason: 'Choose a component for this Step.', outdated: true });
    const shown = tester()!;

    expect([shown.flowId(), shown.flowName(), shown.graph(), shown.status(), shown.busy(), shown.draftReason(), shown.outdated()]).toEqual([
      7,
      'Order intake',
      visual.graph,
      'active',
      false,
      'Choose a component for this Step.',
      true,
    ]);

    shown.pause.emit();
    shown.restart.emit();
    expect(actions).toEqual([
      { id: 7, action: 'pause' },
      { id: 7, action: 'restart' },
    ]);

    fixture.componentRef.setInput('acting', new Map([[7, 'pause']]));
    fixture.detectChanges();
    expect(shown.busy()).toBe(true);
  });

  it('shows why the last action on the selected Flow failed', () => {
    fixture.componentRef.setInput('failures', new Map([[7, { summary: 'The Flow could not be started.', steps: [] }]]));
    select(visual);

    expect(find('tester-failure')!.textContent!.trim()).toBe('The Flow could not be started.');
  });

  it('sends the message through a running Flow at once, and shows the run', () => {
    select(visual);

    find('test-run')!.click();
    http.expectOne('api/flows/7/test-runs').flush(RUN);
    fixture.detectChanges();

    expect(actions).toEqual([]);
    expect(tester()!.run()).toEqual(RUN);
  });

  it.each([
    ['starts a stopped Flow', 'inactive', false, 'start'],
    ['resumes a paused Flow', 'paused', false, 'resume'],
    ['restarts a Flow saved while it ran', 'active', true, 'restart'],
  ] as const)('%s before it sends the message, and only to that Flow', (_title, status, outdated, action) => {
    setStatuses({ 7: status, 8: 'inactive' });
    select({ ...visual, outdated });

    find('test-run')!.click();
    expect(actions.map(request => [request.id, request.action])).toEqual([[7, action]]);
    http.expectNone('api/flows/7/test-runs');

    actions[0].then!();
    http.expectOne('api/flows/7/test-runs').flush(RUN);

    find('test-run')!.click();
    select({ ...visual, id: 8, name: 'Order store' });
    actions[1].then!();
    http.expectNone('api/flows/7/test-runs');
    http.expectNone('api/flows/8/test-runs');
  });

  it('leaves a Camel route or Script Flow to the Test mode of its own editor', () => {
    select({ ...visual, graph: undefined });
    const link = find('tester-open-test')!;
    const url = TestBed.inject(Router).parseUrl(link.getAttribute('href')!);

    expect(find('tester-other-editor')!.textContent!.trim()).toBe('Order intake is tested in its own editor.');
    expect([url.root.children['primary'].segments.map(segment => segment.path), url.queryParams]).toEqual([
      ['flow', 'editor', '7'],
      { mode: 'edit', editor: 'flow', id: '7', view: 'test' },
    ]);
    expect(tester()).toBeUndefined();
  });
});
