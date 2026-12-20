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
import { FlowTestPanelComponent, MAX_STORED_BODY, readMessage, writeMessage } from 'app/entities/flow/test/flow-test-panel.component';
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
  const shownText = (element: HTMLElement, cy: string): string | undefined =>
    element.querySelector(`[data-cy="${cy}"]`)?.textContent!.replace(/\s+/g, ' ').trim();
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

  describe('a message into the Integration', () => {
    const store: TestedFlow = { ...visual, id: 8, name: 'Order store' };
    const run = (): void => {
      find('tester-run')!.click();
      fixture.detectChanges();
    };
    const runDisabled = (): boolean => (find('tester-run') as HTMLButtonElement).disabled;
    let tested: number;

    beforeEach(() => {
      tested = 0;
      fixture.componentInstance.tested.subscribe(() => tested++);
    });

    function setSources(sources: TestedFlow[]): void {
      fixture.componentRef.setInput('sources', sources);
      fixture.detectChanges();
    }

    it('says when the Integration has no Source Flow', () => {
      expect(find('tester-no-source')!.textContent!.trim()).toBe('This Integration has no Source Flow to send a message into.');
      expect(find('tester-run')).toBeNull();
    });

    it('names the only Source Flow, and lets one be chosen among several, the first at first', () => {
      setSources([visual]);
      expect([find('tester-source-name')!.textContent!.trim(), find('tester-source')]).toEqual(['Into Order intake', null]);

      setSources([visual, store]);
      const choice = find('tester-source') as HTMLSelectElement;
      expect([Array.from(choice.options).map(option => option.textContent!.trim()), fixture.componentInstance.source()!.id]).toEqual([
        ['Order intake', 'Order store'],
        7,
      ]);

      choice.value = '8';
      choice.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(fixture.componentInstance.source()!.id).toBe(8);
    });

    it('leaves a Camel route or Script Source Flow to the Test mode of its own editor', () => {
      setSources([{ ...visual, graph: undefined }]);

      expect(find('tester-source-other-editor')!.textContent!.trim()).toBe('Order intake is tested in its own editor.');
      expect([find('tester-source-open-test'), find('tester-run')]).toEqual([expect.any(HTMLElement), null]);
    });

    it('starts the whole Integration on Run while a Flow of it is stopped, then sends the message into the Step after its Source', () => {
      const starts: (() => void)[] = [];
      fixture.componentInstance.runAll.subscribe(then => starts.push(then));
      setStatuses({ 7: 'inactive', 8: 'inactive' });
      setSources([visual]);
      fixture.componentInstance.body.set('<order/>');

      run();
      expect([starts.length, actions]).toEqual([1, []]);
      http.expectNone('api/flows/7/test-runs');

      // Every Flow runs now, though its status is read again only after: the Source doesn't start a second time.
      starts[0]();
      expect(actions).toEqual([]);
      const request = http.expectOne('api/flows/7/test-runs');
      expect(request.request.body).toEqual({ entryStepId: '11', body: '<order/>', headers: {} });
      request.flush({ ...RUN, status: 'failed', durationMillis: 1400, error: 'No route to host' });
      fixture.detectChanges();

      expect([find('tester-summary')!.textContent!.replace(/\s+/g, ' ').trim(), tested]).toEqual(['Failed 1.4 s in Order intake', 1]);
      expect(find('tester-error')!.textContent).toContain('No route to host');
    });

    it('starts the whole Integration while another Flow is paused, restarts a Source saved while it ran, and sends only into the one still chosen', () => {
      const starts: (() => void)[] = [];
      fixture.componentInstance.runAll.subscribe(then => starts.push(then));
      setStatuses({ 7: 'active', 8: 'paused' });
      setSources([{ ...visual, outdated: true }, store]);

      run();
      starts[0]();
      expect(actions.map(request => [request.id, request.action])).toEqual([[7, 'restart']]);
      http.expectNone('api/flows/7/test-runs');
      actions[0].then!();
      http.expectOne('api/flows/7/test-runs').flush(RUN);

      run();
      fixture.componentInstance.chooseSource('8');
      starts[1]();
      http.expectNone('api/flows/7/test-runs');
      http.expectNone('api/flows/8/test-runs');
    });

    it('sends into the Source Flow at once while every Flow runs, and says why the message could not go', () => {
      const starts: (() => void)[] = [];
      fixture.componentInstance.runAll.subscribe(then => starts.push(then));
      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual, store]);

      run();
      expect([starts, actions]).toEqual([[], []]);
      http.expectOne('api/flows/7/test-runs').flush('The runtime is not reachable.', { status: 502, statusText: 'Bad Gateway' });
      fixture.detectChanges();
      expect([find('tester-send-failure')!.textContent!.trim(), tested]).toEqual(['The runtime is not reachable.', 0]);
    });

    it('restarts a Source that runs an older version than the saved one, once, and sends the message again', () => {
      const olderRuns = { message: "That step isn't part of this Flow." };
      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual, store]);

      run();
      http.expectOne('api/flows/7/test-runs').flush(olderRuns, { status: 409, statusText: 'Conflict' });
      fixture.detectChanges();
      expect([actions.map(request => [request.id, request.action]), find('tester-send-failure')]).toEqual([[[7, 'restart']], null]);

      actions[0].then!();
      http.expectOne('api/flows/7/test-runs').flush(olderRuns, { status: 409, statusText: 'Conflict' });
      fixture.detectChanges();
      expect([actions.length, find('tester-send-failure')!.textContent!.trim()]).toEqual([1, "That step isn't part of this Flow."]);
    });

    it("can't start the Integration with a Draft, unsaved or while an action runs, but runs as before once every Flow runs", () => {
      const starts: (() => void)[] = [];
      fixture.componentInstance.runAll.subscribe(then => starts.push(then));
      fixture.componentRef.setInput('lifecycle', {
        ...stopped,
        status: { ...stopped.status, drafts: 1 },
        main: { action: 'start', blocked: 'Finish the Draft Order store first.' },
      });
      setSources([visual]);
      expect([find('tester-start-blocked')!.textContent!.trim(), runDisabled()]).toEqual([
        "Run starts the Flows of this Integration that aren't running. Finish the Draft Order store first.",
        true,
      ]);
      fixture.componentInstance.runSource();
      expect(starts).toEqual([]);

      fixture.componentRef.setInput('lifecycle', stopped);
      fixture.componentRef.setInput('runBlocked', 'Save first');
      fixture.detectChanges();
      expect([find('tester-start-blocked')!.textContent!.trim(), runDisabled()]).toEqual([
        "Run starts the Flows of this Integration that aren't running. Save first.",
        true,
      ]);

      fixture.componentRef.setInput('runBlocked', undefined);
      fixture.componentRef.setInput('runBusy', true);
      fixture.detectChanges();
      expect([find('tester-start-blocked'), runDisabled()]).toEqual([null, true]);

      fixture.componentRef.setInput('runBusy', false);
      fixture.componentRef.setInput('runBlocked', 'Save first');
      setStatuses({ 7: 'active', 8: 'active' });
      fixture.detectChanges();
      expect([find('tester-start-blocked'), runDisabled()]).toEqual([null, false]);
      run();
      http.expectOne('api/flows/7/test-runs').flush(RUN);
      expect(starts).toEqual([]);
    });

    it("tells that Run starts the Flows that aren't running and leaves them running, unless something blocks it", () => {
      setSources([visual]);
      expect([find('tester-starts')!.textContent!.trim(), find('tester-start-blocked')]).toEqual([
        "Run starts the Flows of this Integration that aren't running, and leaves them running.",
        null,
      ]);

      fixture.componentRef.setInput('runBlocked', 'Save first');
      fixture.detectChanges();
      expect([find('tester-starts'), find('tester-start-blocked')]).toEqual([null, expect.any(HTMLElement)]);

      fixture.componentRef.setInput('runBlocked', undefined);
      setSources([{ ...visual, draftReason: 'Choose a component for this Step.' }]);
      expect([find('tester-starts'), find('tester-source-blocked')]).toEqual([null, expect.any(HTMLElement)]);

      // A Source saved while it ran restarts: that is what the Tester says then.
      setSources([{ ...visual, outdated: true }]);
      expect(find('tester-starts')).toBeNull();

      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual]);
      expect(find('tester-starts')).toBeNull();
    });

    it('shows in Out what came back from the Source Flow, and a placeholder before the first run', () => {
      const out = (): HTMLElement => find('tester-out')!;
      const message = (): unknown =>
        fixture.debugElement.query(By.css('[data-cy="tester-out"] jhi-test-message')).componentInstance.message();
      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual]);

      expect([out().querySelector('h6')!.textContent!.trim(), shownText(out(), 'test-placeholder'), message()]).toEqual([
        'Out of Order intake',
        'Run the test to see what comes back from Order intake.',
        undefined,
      ]);

      run();
      http.expectOne('api/flows/7/test-runs').flush(RUN);
      fixture.detectChanges();
      expect(shownText(out(), 'test-placeholder')).toBe('Nothing came back.');
      expect(shownText(out(), 'tester-out-info')).toContain('The counts below show how far the message got through the other Flows.');

      const response = { body: '<accepted/>', headers: { status: '200' }, truncated: false };
      run();
      http.expectOne('api/flows/7/test-runs').flush({ ...RUN, response });
      fixture.detectChanges();
      expect([message(), out().querySelector('[data-cy="test-placeholder"]')]).toEqual([response, null]);
    });

    it("can't run a Draft, nor while the Flow status is unknown or an action runs", () => {
      setSources([{ ...visual, draftReason: 'Choose a component for this Step.' }]);
      expect([find('tester-source-blocked')!.textContent!.trim(), runDisabled()]).toEqual([
        'This Flow is a Draft: Choose a component for this Step.',
        true,
      ]);

      setSources([visual]);
      expect(runDisabled()).toBe(false);
      fixture.componentRef.setInput('acting', new Map([[7, 'start']]));
      fixture.detectChanges();
      expect(runDisabled()).toBe(true);

      fixture.componentRef.setInput('acting', new Map());
      fixture.componentRef.setInput('runProgress', 'Starting… 1 of 2');
      fixture.detectChanges();
      expect(runDisabled()).toBe(true);

      fixture.componentRef.setInput('runProgress', undefined);
      setStatuses({ 8: 'inactive' });
      fixture.detectChanges();
      expect(runDisabled()).toBe(true);
    });

    it('keeps the message sent into a Source Flow, for the next visit and for the Tester of that Flow', () => {
      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual]);
      fixture.componentInstance.body.set('<order/>');
      fixture.componentInstance.bodyMode.set('xml');
      fixture.componentInstance.headers.set([
        { key: 'Id', value: '7' },
        { key: '', value: '' },
      ]);

      run();
      http.expectOne('api/flows/7/test-runs').flush(RUN);

      const reopened = TestBed.createComponent(IntegrationTestPanelComponent);
      reopened.componentRef.setInput('sources', [visual]);
      reopened.detectChanges();
      const shown = reopened.componentInstance;
      expect([shown.body(), shown.bodyMode(), shown.headers()]).toEqual(['<order/>', 'xml', [{ key: 'Id', value: '7' }]]);

      select(visual);
      expect([tester()!.body(), tester()!.bodyMode()]).toEqual(['<order/>', 'xml']);
    });

    it('shows the message last sent into another Source Flow once it is chosen, unless a message is being typed', () => {
      writeMessage(8, { body: '<stock/>', headers: [], bodyMode: 'xml' });
      setSources([visual, store]);
      expect(fixture.componentInstance.body()).toBe('');

      fixture.componentInstance.chooseSource('8');
      fixture.detectChanges();
      expect([fixture.componentInstance.body(), fixture.componentInstance.bodyMode()]).toEqual(['<stock/>', 'xml']);

      writeMessage(7, { body: '<order/>', headers: [], bodyMode: 'xml' });
      fixture.componentInstance.body.set('<typed/>');
      fixture.componentInstance.chooseSource('7');
      fixture.detectChanges();
      expect(fixture.componentInstance.body()).toBe('<typed/>');
    });

    it("doesn't keep a message too long for browser storage", () => {
      writeMessage(7, { body: '<order/>', headers: [], bodyMode: 'xml' });
      setStatuses({ 7: 'active', 8: 'active' });
      setSources([visual]);
      fixture.componentInstance.body.set('x'.repeat(MAX_STORED_BODY + 1));

      run();
      http.expectOne('api/flows/7/test-runs').flush(RUN);

      expect(readMessage(7)).toBeUndefined();
    });

    it('shows the counts of each running Flow next to its status', () => {
      fixture.componentRef.setInput('counts', new Map([[7, { completed: '3', failed: '1', pending: '0' }]]));
      fixture.detectChanges();

      expect(all('[data-cy="tester-flow"]').map(row => row.querySelector('[data-cy="tester-flow-counts"]')?.textContent!.trim())).toEqual([
        'Completed 3 · Failed 1 · Pending 0',
        undefined,
      ]);
    });
  });

  describe('for a user without the Admin role, who may operate an Integration but not send a message into it', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('sources', [visual]);
      fixture.componentRef.setInput('operateOnly', true);
      fixture.detectChanges();
    });

    it("keeps the Integration's own actions and its Flows, under the heading Flows", () => {
      const runs: string[] = [];
      fixture.componentInstance.runIntegration.subscribe(action => runs.push(action));

      expect(fixture.nativeElement.querySelector('h5')!.textContent!.trim()).toBe('Flows');
      expect(integrationButtons()).toEqual([['Start', false]]);
      all('[data-cy="integration-actions"] button[aria-label="Start"]')[0].click();
      expect(runs).toEqual(['start']);
      expect(all('[data-cy="tester-flow-name"]').map(name => name.textContent!.trim())).toEqual(['Order intake', 'Order store']);
      expect(all('[data-cy="tester-flow"]').map(row => row.getAttribute('title'))).toEqual(['Show Order intake', 'Show Order store']);
    });

    it('has no message to send, no Run and no Tester of a Flow, also with a Flow selected on the canvas', () => {
      expect([find('tester-message'), find('tester-run'), find('test-level-integration'), find('test-level-flow')]).toEqual([
        null,
        null,
        null,
        null,
      ]);

      select(visual);

      expect(tester()).toBeUndefined();
      expect(fixture.nativeElement.querySelector('h5')!.textContent!.trim()).toBe('Flows');
      expect(find('tester-open-test')).toBeNull();
    });
  });
});
