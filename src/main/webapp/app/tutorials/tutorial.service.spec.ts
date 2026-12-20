import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Observable, of } from 'rxjs';

import { AlertService } from 'app/core/util/alert.service';
import { EventManager } from 'app/core/util/event-manager.service';

import { TutorialChecks } from './tutorial-checks';
import { CHECK_INTERVAL, TutorialService } from './tutorial.service';

const MARKDOWN = `# Quick start

<!-- tutorial: {"id":"quick-start","title":"Quick start","minutes":10,"fixtures":{"ExampleFlow":"ExampleFlow.xml"}} -->

Welcome.

## Open it

Click it.

## Start it

<!-- step: {"check":"flowStatus:ExampleFlow:started"} -->

Click Start.
`;

describe('TutorialService', () => {
  let service: TutorialService;
  let http: HttpTestingController;
  let started: boolean;
  let exists: boolean;
  let checks: { baseline: jest.Mock; passes: jest.Mock };

  beforeEach(() => {
    localStorage.clear();
    jest.useFakeTimers();
    started = false;
    exists = true;
    checks = {
      baseline: jest.fn(() => of(0)),
      passes: jest.fn((check: string): Observable<boolean> => of(check.startsWith('flowExists') ? exists : started)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TutorialChecks, useValue: checks },
        { provide: AlertService, useValue: { addAlert: jest.fn() } },
      ],
    });
    service = TestBed.inject(TutorialService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    service.stopWatching();
    http.verify();
    jest.useRealTimers();
  });

  function start(): void {
    service.start('quick-start');
    http.expectOne('content/tutorials/quick-start/README.md').flush(MARKDOWN);
  }

  function stored(): any {
    return JSON.parse(localStorage.getItem(TutorialService.STORAGE_KEY)!);
  }

  it('lists the tutorials and reopens the one the user was following', () => {
    localStorage.setItem(
      TutorialService.STORAGE_KEY,
      JSON.stringify({ active: 'quick-start', tutorials: { 'quick-start': { step: 1, done: [0] } } }),
    );
    service = TestBed.runInInjectionContext(() => new TutorialService());

    service.load();
    http.expectOne('content/tutorials/index.json').flush([{ id: 'quick-start', title: 'Quick start', minutes: 10, fixtures: {} }]);
    http.expectOne('content/tutorials/quick-start/README.md').flush(MARKDOWN);

    expect(service.summaries().map(summary => summary.id)).toEqual(['quick-start']);
    expect(service.step()?.title).toBe('Open it');
    expect(service.done().has(0)).toBe(true);
  });

  it('starts the first tutorial in a browser that never opened one', () => {
    service.load();
    http.expectOne('content/tutorials/index.json').flush([
      { id: 'quick-start', title: 'Quick start', minutes: 10, fixtures: {} },
      { id: 'tutorial1', title: 'Tutorial 1', minutes: 20, fixtures: {} },
    ]);
    http.expectOne('content/tutorials/quick-start/README.md').flush(MARKDOWN);

    expect(service.tutorial()?.id).toBe('quick-start');
    expect(service.step()?.title).toBe('Open it');
  });

  it('shows the list once the user opened any tutorial, also after they left it and the page reloaded', () => {
    start();
    service.leave();
    service = TestBed.runInInjectionContext(() => new TutorialService());

    service.load();
    http.expectOne('content/tutorials/index.json').flush([{ id: 'quick-start', title: 'Quick start', minutes: 10, fixtures: {} }]);

    http.expectNone('content/tutorials/quick-start/README.md');
    expect(service.tutorial()).toBeUndefined();
  });

  describe('introduction', () => {
    it('opens a tutorial on its first step, not on the introduction', () => {
      start();
      expect(service.stepIndex()).toBe(1);
      // just opening it isn't progress
      expect(service.isStarted('quick-start')).toBe(false);
    });

    it('opens on the first step when the stored progress is on the introduction', () => {
      localStorage.setItem(TutorialService.STORAGE_KEY, JSON.stringify({ tutorials: { 'quick-start': { step: 0, done: [] } } }));
      service = TestBed.runInInjectionContext(() => new TutorialService());
      start();
      expect(service.stepIndex()).toBe(1);
    });

    it('never goes back to the introduction', () => {
      start();
      service.previous();
      expect(service.stepIndex()).toBe(1);
      service.go(0);
      expect(service.stepIndex()).toBe(1);

      service.go(2);
      service.restart();
      expect(service.stepIndex()).toBe(1);
    });
  });

  it('says when the tutorials cannot be loaded', () => {
    service.load();
    http.expectOne('content/tutorials/index.json').flush('', { status: 404, statusText: 'Not Found' });
    expect(service.error()).toBeTruthy();
  });

  it('counts a step without a check as done once the user moves on, and remembers where they are', () => {
    start();
    service.next();

    expect(service.step()?.title).toBe('Start it');
    expect([...service.done()]).toEqual([1]);
    expect(stored()).toEqual({ active: 'quick-start', tutorials: { 'quick-start': { step: 2, done: [1] } } });
  });

  it('ticks a step off once its check passes, and then stops asking', () => {
    start();
    service.go(2);
    expect(service.checking()).toBe(true);

    jest.advanceTimersByTime(CHECK_INTERVAL * 2);
    expect(service.stepDone()).toBe(false);

    started = true;
    jest.advanceTimersByTime(CHECK_INTERVAL);
    expect(service.stepDone()).toBe(true);
    expect(service.checking()).toBe(false);

    const calls = checks.passes.mock.calls.length;
    jest.advanceTimersByTime(CHECK_INTERVAL * 3);
    expect(checks.passes.mock.calls.length).toBe(calls);
  });

  it('marks the tutorial finished after its last step', () => {
    start();
    started = true;
    service.go(2);
    jest.advanceTimersByTime(0);
    service.next();

    expect(service.tutorial()).toBeUndefined();
    expect(service.isFinished('quick-start')).toBe(true);
  });

  describe('Next on a step that is not done', () => {
    it('warns on the first click and moves on with the second', () => {
      start();
      service.go(2);

      service.next();
      expect(service.notDoneWarning()).toBe(true);
      expect(service.stepIndex()).toBe(2);
      expect(service.tutorial()).toBeDefined();

      service.next();
      expect(service.isFinished('quick-start')).toBe(true);
    });

    it('moves on at once from a step without a check, or one that is done', () => {
      start();
      service.go(1);
      service.next();
      expect(service.stepIndex()).toBe(2);
      expect(service.notDoneWarning()).toBe(false);

      started = true;
      jest.advanceTimersByTime(CHECK_INTERVAL);
      service.next();
      expect(service.isFinished('quick-start')).toBe(true);
    });

    it('drops the warning once the user goes to another step, or the step gets done', () => {
      start();
      service.go(2);
      service.next();
      service.previous();
      expect(service.notDoneWarning()).toBe(false);

      service.go(2);
      service.next();
      expect(service.stepIndex()).toBe(2);
      expect(service.notDoneWarning()).toBe(true);

      started = true;
      jest.advanceTimersByTime(CHECK_INTERVAL);
      expect(service.notDoneWarning()).toBe(false);
    });
  });

  describe('missing Flow', () => {
    it('names the Flow the check is about while the Gateway has no Flow with that name', () => {
      exists = false;
      start();
      expect(service.missingFlow()).toBeUndefined();

      service.go(2);
      jest.advanceTimersByTime(0);
      expect(service.missingFlow()).toBe('ExampleFlow');

      // renamed to the name the tutorial uses
      exists = true;
      jest.advanceTimersByTime(CHECK_INTERVAL);
      expect(service.missingFlow()).toBeUndefined();

      exists = false;
      jest.advanceTimersByTime(CHECK_INTERVAL);
      expect(service.missingFlow()).toBe('ExampleFlow');

      service.previous();
      expect(service.missingFlow()).toBeUndefined();
    });

    it('stops asking for the Flow once the check passes', () => {
      exists = false;
      start();
      service.go(2);

      started = true;
      jest.advanceTimersByTime(CHECK_INTERVAL);
      expect(service.missingFlow()).toBeUndefined();

      const calls = checks.passes.mock.calls.length;
      jest.advanceTimersByTime(CHECK_INTERVAL * 3);
      expect(checks.passes.mock.calls.length).toBe(calls);
      expect(service.missingFlow()).toBeUndefined();
    });

    it('does not name it on a step that has the user type the name, such as when they make the Flow', () => {
      exists = false;
      service.start('quick-start');
      http.expectOne('content/tutorials/quick-start/README.md').flush(MARKDOWN.replace('Click Start.', 'Start `ExampleFlow`.'));
      service.go(2);
      jest.advanceTimersByTime(CHECK_INTERVAL);

      expect(service.step()?.html).toContain('>ExampleFlow</code>');
      expect(service.checking()).toBe(true);
      expect(service.missingFlow()).toBeUndefined();
    });
  });

  describe('with a Summary', () => {
    function startWithSummary(): void {
      service.start('quick-start');
      http.expectOne('content/tutorials/quick-start/README.md').flush(`${MARKDOWN}\n## Summary\n\n**Done!** You started a Flow.\n`);
    }

    it('numbers the steps without the overview and the Summary', () => {
      startWithSummary();
      expect(service.numberedSteps()).toBe(2);
    });

    it('completes the tutorial when its Summary opens, and reopens it there', () => {
      startWithSummary();
      service.go(3);

      expect(service.isFinished('quick-start')).toBe(true);
      expect(service.tutorial()).toBeDefined();

      service.previous();
      expect(service.isFinished('quick-start')).toBe(true);

      service.go(3);
      service = TestBed.runInInjectionContext(() => new TutorialService());
      startWithSummary();
      expect(service.step()?.summary).toBe(true);
    });

    it('starts a completed tutorial over once the user has left its Summary', () => {
      startWithSummary();
      service.go(3);
      service.leave();

      expect(stored().tutorials['quick-start']).toEqual({ step: 0, done: [], finished: true });
      startWithSummary();
      expect(service.stepIndex()).toBe(1);
      expect(service.isFinished('quick-start')).toBe(true);
    });
  });

  it('opens a tutorial its wiki page is linked to, after finishing the one with the link on its last step', () => {
    service.load();
    http.expectOne('content/tutorials/index.json').flush([
      { id: 'quick-start', wiki: 'quick-start', title: 'Quick start', minutes: 10, fixtures: {} },
      { id: 'tutorial1', wiki: 'tutorial6-debugging-a-flow', title: 'Tutorial 1', minutes: 20, fixtures: {} },
    ]);
    // the first tutorial, as this browser never opened one
    http.expectOne('content/tutorials/quick-start/README.md').flush(MARKDOWN);
    service.go(2);

    expect(service.follow('https://github.com/assimbly/gateway/wiki/tutorial6-simple-route')).toBe(false);
    expect(service.follow('https://github.com/assimbly/gateway/wiki/tutorial6-debugging-a-flow')).toBe(true);
    http.expectOne('content/tutorials/tutorial1/README.md').flush(MARKDOWN.replace('"quick-start"', '"tutorial1"'));

    expect(service.isFinished('quick-start')).toBe(true);
    expect(service.tutorial()?.id).toBe('tutorial1');
    expect(stored().active).toBe('tutorial1');
  });

  describe('Next on the last step', () => {
    const SUMMARY = `${MARKDOWN}\n## Summary\n\n**Done!** You started a Flow.\n`;

    function load(summaries: { id: string; track?: string }[]): void {
      service.load();
      http
        .expectOne('content/tutorials/index.json')
        .flush(summaries.map(summary => ({ ...summary, title: summary.id, minutes: 10, fixtures: {} })));
      http.expectOne('content/tutorials/quick-start/README.md').flush(SUMMARY);
    }

    it('finishes the tutorial and opens the next one of its track', () => {
      load([
        { id: 'quick-start', track: 'Get started' },
        { id: 'broker', track: 'Messaging' },
        { id: 'tutorial1', track: 'Get started' },
      ]);
      expect(service.nextTutorial()?.id).toBe('tutorial1');

      service.go(3);
      service.next();
      http.expectOne('content/tutorials/tutorial1/README.md').flush(MARKDOWN.replace('"quick-start"', '"tutorial1"'));

      expect(service.isFinished('quick-start')).toBe(true);
      expect(stored().tutorials['quick-start']).toEqual({ step: 0, done: [], finished: true });
      expect(service.tutorial()?.id).toBe('tutorial1');
      expect(service.stepIndex()).toBe(1);
    });

    it('finishes back to the list when the track has no next tutorial', () => {
      load([
        { id: 'quick-start', track: 'Get started' },
        { id: 'broker', track: 'Messaging' },
      ]);
      expect(service.nextTutorial()).toBeUndefined();

      service.go(3);
      service.next();

      expect(service.isFinished('quick-start')).toBe(true);
      expect(service.tutorial()).toBeUndefined();
    });
  });

  it('offers to add a Flow the tutorial starts from when the Gateway does not have it', () => {
    exists = false;
    const broadcast = jest.spyOn(TestBed.inject(EventManager), 'broadcast');
    start();
    expect(service.missingFixtures()).toEqual(['ExampleFlow']);

    service.addFixture('ExampleFlow');
    http.expectOne('content/tutorials/quick-start/ExampleFlow.xml').flush('<dil></dil>');
    const imported = http.expectOne(req => req.url.endsWith('api/import/flow'));
    expect(imported.request.body).toBe('<dil></dil>');
    expect(imported.request.params.get('onConflict')).toBe('replace');
    imported.flush({ flowId: 7, name: 'ExampleFlow', editorType: 'visual', replaced: false, warnings: [] });

    expect(service.missingFixtures()).toEqual([]);
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowListModification' }));
  });
});
