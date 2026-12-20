import { WritableSignal, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { VariableKeysService } from 'app/entities/environment-variables/variable-keys.service';

import { SETTLE_MS, WAIT_MS, highlight } from './tutorial-highlight';
import { TutorialPages } from './tutorial-pages';
import { TutorialPanelComponent } from './tutorial-panel.component';
import { TutorialPanelState } from './tutorial-panel.state';
import { TutorialService } from './tutorial.service';
import { Tutorial, TutorialSummary } from './tutorial.model';

// pointing finds the element when it's there; the wait for one that's still being rendered is the highlight's own
jest.mock('./tutorial-highlight', () => {
  const actual = jest.requireActual('./tutorial-highlight');
  return { ...actual, highlight: jest.fn((selector: string) => Promise.resolve(actual.isVisible(selector))) };
});

/** The introduction as the parser folds it. */
const INTRO = `<details class="tutorial-more tutorial-intro"><summary>What you'll learn</summary><p>Intro</p></details>`;

describe('Tutorial panel', () => {
  let fixture: ComponentFixture<TutorialPanelComponent>;
  const stepIndex = signal(1);
  let service: {
    previous: jest.Mock;
    next: jest.Mock;
    missingFlow: WritableSignal<string | undefined>;
    notDoneWarning: WritableSignal<boolean>;
    nextTutorial: WritableSignal<TutorialSummary | undefined>;
  };
  let panel: { close: jest.Mock; wholeMenu: WritableSignal<boolean> };
  let router: Router;
  const pages = { url: jest.fn(), isCurrent: jest.fn() };

  function open(
    stepHtml: string,
    variables: Record<string, string> | null = { messages: 'C:/Users/me/messages' },
    summary = false,
    check?: string,
  ): void {
    stepIndex.set(1);
    const tutorial: Tutorial = {
      id: 'tutorial2',
      title: 'Tutorial 2',
      minutes: 10,
      fixtures: {},
      steps: [
        { title: 'Tutorial 2', html: INTRO },
        { title: 'Read the reply', html: stepHtml, ...(summary ? { summary: true } : {}), ...(check ? { check } : {}) },
        { title: 'Clean up', html: '<p>Delete the Flow.</p>' },
      ],
    };
    const tutorials = {
      summaries: signal([]),
      tutorial: signal(tutorial),
      stepIndex,
      step: computed(() => tutorial.steps[stepIndex()]),
      stepDone: signal(false),
      checking: signal(false),
      missingFlow: signal<string | undefined>(undefined),
      notDoneWarning: signal(false),
      missingFixtures: signal([]),
      addingFixture: signal(undefined),
      error: signal(undefined),
      isLast: signal(true),
      numberedSteps: signal(1),
      firstStep: signal(1),
      nextTutorial: signal<TutorialSummary | undefined>(undefined),
      previous: jest.fn(() => stepIndex.update(index => index - 1)),
      next: jest.fn(() => stepIndex.update(index => index + 1)),
      load: jest.fn(),
      stopWatching: jest.fn(),
      isFinished: () => false,
      isStarted: () => false,
    };
    service = tutorials;
    TestBed.configureTestingModule({
      imports: [TutorialPanelComponent],
      providers: [
        { provide: TutorialService, useValue: tutorials },
        { provide: TutorialPanelState, useValue: (panel = { close: jest.fn(), wholeMenu: signal(false) }) },
        { provide: VariableKeysService, useValue: { values: () => of(variables) } },
        { provide: TutorialPages, useValue: pages },
        provideRouter([]),
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(TutorialPanelComponent);
    fixture.detectChanges();
  }

  /** Presses a key on the element, as a keyboard does: the event bubbles up to the panel. */
  function press(element: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  function element<T extends HTMLElement = HTMLElement>(selector: string): T {
    return fixture.nativeElement.querySelector(selector);
  }

  beforeEach(() => {
    // jsdom has no clipboard; copying the selection is what the panel tries first
    document.execCommand = jest.fn(() => true);
  });

  it('says where the messages folder is on a step about it', () => {
    open('<p>Open the newest file in <code>@{messages}/out</code>.</p>');

    const folder = element('.tutorial-panel__folder');
    expect(folder.textContent).toContain('C:/Users/me/messages');
    expect(folder.querySelector('button')?.textContent).toBe('C:/Users/me/messages');
  });

  it('copies the messages folder with its button', () => {
    open('<p>Open the newest file in <code>@{messages}/out</code>.</p>');

    element('.tutorial-panel__folder button').click();

    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(window.getSelection()?.toString()).toBe('C:/Users/me/messages');
    expect(element('.tutorial-panel__folder code.tutorial-copy').classList).toContain('is-copied');
  });

  it('leaves the messages folder out of a step that is not about it', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    expect(fixture.nativeElement.querySelector('.tutorial-panel__folder')).toBeNull();
  });

  it('leaves the messages folder out when the Gateway has no such Variable', () => {
    open('<p>Open the <code>out</code> folder of your messages folder.</p>', {});

    expect(fixture.nativeElement.querySelector('.tutorial-panel__folder')).toBeNull();
  });

  it('copies a code block without the line break it ends with', () => {
    open(
      '<div class="tutorial-code"><button type="button" class="tutorial-code__copy" data-tour-copy>Copy</button>' +
        '<pre><code class="language-xml">&lt;route&gt;\n    &lt;to uri="sjms:NamesOut"/&gt;\n&lt;/route&gt;\n</code></pre></div>',
    );

    element('.tutorial-code__copy').click();

    expect(window.getSelection()?.toString()).toBe('<route>\n    <to uri="sjms:NamesOut"/>\n</route>');
  });

  it('copies a value with Enter or Space, as with a click', () => {
    open('<p>Set it to <code class="tutorial-copy" data-tour-copy tabindex="0" role="button">www.dneonline.com</code>.</p>');
    const value = element('.tutorial-panel__body [data-tour-copy]');

    expect(press(value, 'Enter').defaultPrevented).toBe(true);
    expect(window.getSelection()?.toString()).toBe('www.dneonline.com');
    expect(value.classList).toContain('is-copied');

    window.getSelection()?.removeAllRanges();
    expect(press(value, ' ').defaultPrevented).toBe(true);
    expect(window.getSelection()?.toString()).toBe('www.dneonline.com');
    expect(press(value, 'a').defaultPrevented).toBe(false);
  });

  it('goes back and on with the arrow keys while focus is in the panel', () => {
    open('<p>Click <strong>Start</strong>.</p>');
    stepIndex.set(2);
    fixture.detectChanges();

    press(element('.tutorial-panel__body'), 'ArrowLeft');
    expect(service.previous).toHaveBeenCalledTimes(1);
    expect(stepIndex()).toBe(1);

    press(element('.tutorial-panel__body'), 'ArrowRight');
    expect(service.next).toHaveBeenCalledTimes(1);
    expect(stepIndex()).toBe(2);
  });

  it('has no step before the first one to go back to', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    press(element('.tutorial-panel__body'), 'ArrowLeft');

    expect(service.previous).not.toHaveBeenCalled();
    expect(element<HTMLButtonElement>('.tutorial-panel__nav button').disabled).toBe(true);
  });

  it('opens on the first step with the introduction folded above it, and no page of its own', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    const body = element('.tutorial-panel__body');
    expect(body.firstElementChild?.matches('details.tutorial-intro')).toBe(true);
    expect(body.firstElementChild?.hasAttribute('open')).toBe(false);
    expect(body.textContent).toContain('Click Start.');
    expect(element('.tutorial-panel__step-count').textContent).toBe('Step 1 of 1');
    expect(fixture.nativeElement.textContent).not.toContain('Overview');
    // the bar runs over the pages there are: this step and the one after it
    expect(element('.tutorial-panel__progress').getAttribute('aria-valuenow')).toBe('1');
    expect(element('.tutorial-panel__progress').getAttribute('aria-valuemax')).toBe('2');
  });

  it('leaves the introduction out of the steps after the first', () => {
    open('<p>Click <strong>Start</strong>.</p>');
    stepIndex.set(2);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.tutorial-panel__body .tutorial-intro')).toBeNull();
    expect(element('.tutorial-panel__body').textContent).toBe('Delete the Flow.');
  });

  it('gives focus to the step title when the focused element goes with the step', async () => {
    open('<p>Set it to <code data-tour-copy tabindex="0">www.dneonline.com</code>.</p>');
    element('.tutorial-panel__body [data-tour-copy]').focus();

    press(element('.tutorial-panel__body [data-tour-copy]'), 'ArrowRight');
    await fixture.whenStable();

    expect(document.activeElement).toBe(element('.tutorial-panel__step-title'));
  });

  it('leaves keys typed into a field or code editor to it', () => {
    open('<p><input type="text"></p><div class="cm-editor"><div class="cm-content" contenteditable="true">x</div></div>');

    expect(press(element('.tutorial-panel__body input'), 'ArrowRight').defaultPrevented).toBe(false);
    press(element('.tutorial-panel__body .cm-content'), 'ArrowLeft');
    press(element('.tutorial-panel__body input'), 'Escape');

    expect(service.next).not.toHaveBeenCalled();
    expect(service.previous).not.toHaveBeenCalled();
    expect(panel.close).not.toHaveBeenCalled();
  });

  it('leaves arrow keys with a modifier, such as Alt+Left for the browser, alone', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    element('.tutorial-panel__body').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));

    expect(service.previous).not.toHaveBeenCalled();
  });

  describe('Show me', () => {
    beforeEach(() => {
      pages.url.mockReset();
      pages.isCurrent.mockReset();
      document.body.querySelectorAll('.show-me-target').forEach(target => target.remove());
    });

    function url(path: string): UrlTree {
      return router.parseUrl(path);
    }

    /** jsdom lays nothing out, so an element counts as visible when it says so. */
    function addTarget(): void {
      const target = document.createElement('button');
      target.className = 'show-me-target';
      target.getClientRects = () => [{}] as unknown as DOMRectList;
      document.body.appendChild(target);
    }

    async function showMissing(page: string): Promise<void> {
      await fixture.componentInstance.show('.show-me-target', page, 'Click it.');
      fixture.detectChanges();
    }

    it('opens the page of the step first when the element is on another page', async () => {
      open('<p>Click <strong>Add</strong>.</p>');
      const queues = url('/queue');
      pages.url.mockReturnValue(of(queues));
      pages.isCurrent.mockReturnValue(false);
      const navigate = jest.spyOn(router, 'navigateByUrl').mockImplementation(() => {
        addTarget();
        return Promise.resolve(true);
      });

      await fixture.componentInstance.show('.show-me-target', '/queue', 'Click Add.');
      fixture.detectChanges();

      expect(pages.url).toHaveBeenCalledWith('/queue');
      expect(navigate).toHaveBeenCalledWith(queues);
      // the page it opened is still being rendered, so the element gets time to show
      expect(highlight).toHaveBeenLastCalledWith('.show-me-target', 'Click Add.', WAIT_MS);
      expect(fixture.nativeElement.querySelector('.tutorial-panel__hint')).toBeNull();
    });

    it('stays on this page when the element is on the page of the step', async () => {
      open('<p>Click <strong>Add</strong>.</p>');
      addTarget();
      pages.url.mockReturnValue(of(url('/queue')));
      pages.isCurrent.mockReturnValue(true);
      const navigate = jest.spyOn(router, 'navigateByUrl');

      await fixture.componentInstance.show('.show-me-target', '/queue', 'Click Add.');

      expect(navigate).not.toHaveBeenCalled();
      expect(highlight).toHaveBeenLastCalledWith('.show-me-target', 'Click Add.', SETTLE_MS);
    });

    it('opens the route of the step when a look-alike element is on another page', async () => {
      open('<p>Click <strong>Stop</strong>.</p>');
      addTarget();
      const broker = url('/broker');
      pages.url.mockReturnValue(of(broker));
      pages.isCurrent.mockReturnValue(false);
      const navigate = jest.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      await fixture.componentInstance.show('.show-me-target', '/broker', 'Click Stop.');

      expect(navigate).toHaveBeenCalledWith(broker);
    });

    it('stays on this page for a Flow page when the element is already on it', async () => {
      open('<p>Click <strong>Save</strong>.</p>');
      addTarget();
      const navigate = jest.spyOn(router, 'navigateByUrl');

      await fixture.componentInstance.show('.show-me-target', 'flow:TestFlow', 'Click Save.');

      expect(pages.url).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('asks to switch to Test when the element is in the Test view of this editor', async () => {
      open('<p>Click the <strong>Log</strong> tab.</p>');
      pages.url.mockReturnValue(of(url('/flow/editor/1?view=test')));
      pages.isCurrent.mockReturnValue(true);
      const navigate = jest.spyOn(router, 'navigateByUrl');

      await showMissing('flow:ExampleFlow:test');

      expect(navigate).not.toHaveBeenCalled();
      expect(element('.tutorial-panel__hint').textContent).toContain('This is in Test');
    });

    it('says which Flow is not there yet, and to follow the steps', async () => {
      open('<p>Click the <strong>Sink</strong>.</p>');
      pages.url.mockReturnValue(of(undefined));

      await showMissing('flow:DebugFlow');

      expect(element('.tutorial-panel__hint').textContent).toContain(
        'DebugFlow is not there yet. Do the instructions before this one first.',
      );
    });

    it('answers at once when the step names no page and the element is not on the screen', async () => {
      open('<p>In <strong>Flow name</strong>, type TestFlow.</p>');

      await fixture.componentInstance.show('.show-me-target', undefined, 'In Flow name, type TestFlow.');
      fixture.detectChanges();

      expect(pages.url).not.toHaveBeenCalled();
      expect(highlight).toHaveBeenLastCalledWith('.show-me-target', 'In Flow name, type TestFlow.', SETTLE_MS);
      expect(element('.tutorial-panel__hint').textContent).toContain('This is not on the screen yet');
    });

    describe('label', () => {
      /** A step as the parser makes it: the instruction with its Show me, here on the given page. */
      function stepOn(page: string): string {
        return `<p>Click <strong>Add</strong>. <button type="button" class="tutorial-show" data-tour-show=".show-me-target" data-tour-page="${page}">Show me</button></p>`;
      }

      /** Opens the step and waits for the panel to have looked where its Show me leads. */
      async function openOn(page: string): Promise<void> {
        open(stepOn(page));
        await fixture.componentInstance.labelShows();
      }

      function label(): string | null {
        return element('.tutorial-show').textContent;
      }

      it('says where a click leads when the step is on another page', async () => {
        pages.url.mockReturnValue(of(url('/queue')));
        pages.isCurrent.mockReturnValue(false);

        await openOn('/queue');

        expect(label()).toBe('Go to Queues');
      });

      it('says Show me on the page of the step', async () => {
        pages.url.mockReturnValue(of(url('/queue')));
        pages.isCurrent.mockReturnValue(true);

        await openOn('/queue');

        expect(label()).toBe('Show me');
      });

      it('says Show me again once the user is on that page', async () => {
        pages.url.mockReturnValue(of(url('/queue')));
        pages.isCurrent.mockReturnValue(false);
        await openOn('/queue');

        pages.isCurrent.mockReturnValue(true);
        await router.navigateByUrl('/');
        await new Promise(resolve => setTimeout(resolve));

        expect(label()).toBe('Show me');
      });

      it('looks again when the pointer comes back to the step, as an editor changes its address without a navigation', async () => {
        pages.url.mockReturnValue(of(url('/flow/editor/1?view=test')));
        pages.isCurrent.mockReturnValue(false);
        await openOn('flow:TestFlow:test');
        expect(label()).toBe('Go to TestFlow');

        pages.isCurrent.mockReturnValue(true);
        element('.tutorial-panel__body').dispatchEvent(new Event('pointerenter'));
        await new Promise(resolve => setTimeout(resolve));

        expect(label()).toBe('Show me');
      });

      it('says Show me for a Flow that is not there yet: a click says so', async () => {
        pages.url.mockReturnValue(of(undefined));

        await openOn('flow:DebugFlow');

        expect(label()).toBe('Show me');
      });

      it('does not ask for the page of a Flow whose element is on the screen', async () => {
        addTarget();
        pages.url.mockReturnValue(of(url('/flow/editor/1')));
        pages.isCurrent.mockReturnValue(false);

        await openOn('flow:TestFlow');

        expect(pages.url).not.toHaveBeenCalled();
        expect(label()).toBe('Show me');
      });

      it('asks once for a page that several Show mes of the step are on', async () => {
        pages.url.mockReturnValue(of(url('/flow/editor/1?view=test')));
        pages.isCurrent.mockReturnValue(false);
        open(stepOn('flow:TestFlow:test') + stepOn('flow:TestFlow:test'));
        pages.url.mockClear();

        await fixture.componentInstance.labelShows();

        expect(pages.url).toHaveBeenCalledTimes(1);
      });
    });

    it('drops the hint once the user moves to another step', async () => {
      open('<p>Click the <strong>Sink</strong>.</p>');
      pages.url.mockReturnValue(of(undefined));
      await showMissing('flow:DebugFlow');

      stepIndex.set(0);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.tutorial-panel__hint')).toBeNull();
    });
  });

  it('counts the step among the numbered steps', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    expect(element('.tutorial-panel__step-count').textContent).toBe('Step 1 of 1');
    expect(fixture.nativeElement.querySelector('.tutorial-panel__completed')).toBeNull();
  });

  it('says to move on when the Gateway cannot check the step', () => {
    open('<p>Click the <strong>Sink</strong>.</p>');

    // the word of the button it names: this step is the last one here
    expect(element('.tutorial-panel__status').textContent?.trim()).toBe('Click Finish when you are done');
  });

  it('leaves that out on a step with a check, which says Done by itself', () => {
    open('<p>Click <strong>Start</strong>.</p>', undefined, false, 'flowStatus:TestFlow:started');

    expect(element('.tutorial-panel__status').textContent?.trim()).toBe('');
  });

  describe('step that is not done', () => {
    beforeEach(() => open('<p>Click <strong>Start</strong>.</p>', undefined, false, 'flowStep:MapInvoice:queue'));

    it('says when the Gateway has no Flow with the name the check uses', () => {
      service.missingFlow.set('MapInvoice');
      fixture.detectChanges();

      expect(element('.tutorial-panel__content .tutorial-panel__missing-flow').textContent?.replace(/\s+/g, ' ').trim()).toBe(
        'The Gateway has no Flow named MapInvoice yet. If you gave it another name, rename it to MapInvoice. Otherwise do the steps before this one first.',
      );
      expect(element('.tutorial-panel__status').textContent?.trim()).toBe('');
    });

    it('warns after one click on Next, with the name of the missing Flow above it', () => {
      service.missingFlow.set('MapInvoice');
      service.notDoneWarning.set(true);
      fixture.detectChanges();

      const status = element('.tutorial-panel__status');
      expect(status.querySelector('.tutorial-panel__missing-flow')?.textContent).toContain('no Flow named MapInvoice yet');
      expect(status.querySelector('.tutorial-panel__not-done')?.textContent?.trim()).toBe(
        "This step isn't done yet. Click Finish again to go on anyway.",
      );
      // said once, in the footer
      expect(fixture.nativeElement.querySelector('.tutorial-panel__content .tutorial-panel__missing-flow')).toBeNull();
    });

    it('warns without a Flow name when the Flow is there', () => {
      service.notDoneWarning.set(true);
      fixture.detectChanges();

      expect(element('.tutorial-panel__status').textContent?.trim()).toBe("This step isn't done yet. Click Finish again to go on anyway.");
    });
  });

  it('says the tutorial is completed on its Summary', () => {
    open('<p><strong>Done!</strong> You read the reply.</p>', undefined, true);

    expect(element('.tutorial-panel__step-count').textContent?.trim()).toBe('Completed');
    expect(element('.tutorial-panel__status').textContent?.trim()).toBe('Tutorial completed');
    expect(element('.tutorial-panel__nav .btn-fx-primary').textContent?.trim()).toBe('Finish');
  });

  it('leads on from the Summary to the next tutorial of the track', () => {
    open('<p><strong>Done!</strong> You read the reply.</p>', undefined, true);
    service.nextTutorial.set({ id: 'tutorial3', title: 'Tutorial 3', minutes: 10, fixtures: {} });
    fixture.detectChanges();

    const onward = element('.tutorial-panel__nav .btn-fx-primary');
    expect(onward.textContent?.trim()).toBe('Next tutorial');
    onward.click();
    expect(service.next).toHaveBeenCalled();
  });

  it('enlarges a screenshot that is clicked, until a click closes it', () => {
    open('<p><img src="content/tutorials/tutorial2/01-clone-flow.png" alt="Clone the TestFlow" tabindex="0"></p>');
    const dialog = element<HTMLDialogElement>('dialog.tutorial-lightbox');
    dialog.showModal = jest.fn();
    dialog.close = jest.fn(() => dialog.dispatchEvent(new Event('close')));

    element('.tutorial-panel__body img').click();
    fixture.detectChanges();

    expect(dialog.showModal).toHaveBeenCalled();
    expect(element<HTMLImageElement>('.tutorial-lightbox__image').src).toContain('01-clone-flow.png');
    expect(element('.tutorial-lightbox__caption').textContent).toBe('Clone the TestFlow');

    dialog.click();
    fixture.detectChanges();

    expect(dialog.close).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.tutorial-lightbox__image')).toBeNull();
  });

  it('enlarges a screenshot with Enter', () => {
    open('<p><img src="content/tutorials/tutorial2/01-clone-flow.png" alt="Clone the TestFlow" tabindex="0"></p>');
    const dialog = element<HTMLDialogElement>('dialog.tutorial-lightbox');
    dialog.showModal = jest.fn();

    expect(press(element('.tutorial-panel__body img'), 'Enter').defaultPrevented).toBe(true);
    expect(dialog.showModal).toHaveBeenCalled();
  });

  it('closes with Escape', () => {
    open('<p>Click <strong>Start</strong>.</p>');

    press(element('.tutorial-panel__nav button'), 'Escape');

    expect(panel.close).toHaveBeenCalled();
  });

  describe('list of tutorials', () => {
    const openTutorial = signal<Tutorial | undefined>(undefined);
    const wholeMenu = signal(false);

    /** Opens the panel on its list of tutorials. */
    function list(): void {
      openTutorial.set(undefined);
      const summary = (id: string, track: string): TutorialSummary => ({ id, title: id, minutes: 10, track, fixtures: {} });
      TestBed.configureTestingModule({
        imports: [TutorialPanelComponent],
        providers: [
          {
            provide: TutorialService,
            useValue: {
              summaries: signal([summary('tutorial1', 'Get started'), summary('advanced1', 'Advanced')]),
              tutorial: openTutorial,
              stepIndex: signal(0),
              step: signal(undefined),
              error: signal(undefined),
              load: jest.fn(),
              stopWatching: jest.fn(),
              isFinished: () => false,
              isStarted: () => false,
            },
          },
          { provide: TutorialPanelState, useValue: { close: jest.fn(), wholeMenu } },
          { provide: VariableKeysService, useValue: { values: () => of({}) } },
          { provide: TutorialPages, useValue: pages },
          provideRouter([]),
        ],
      });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
      fixture = TestBed.createComponent(TutorialPanelComponent);
      fixture.detectChanges();
    }

    function listed(): string[] {
      return [...fixture.nativeElement.querySelectorAll('.tutorial-panel__choice-title')].map((title: Element) => title.textContent);
    }

    it('lists the Advanced tutorials only once the user opens their section', () => {
      list();
      const toggle = element('.tutorial-panel__track-toggle');

      expect(listed()).toEqual(['tutorial1']);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');

      toggle.click();
      fixture.detectChanges();

      expect(listed()).toEqual(['tutorial1', 'advanced1']);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
    });

    it('keeps the Advanced tutorials listed after the user leaves one of them', () => {
      list();
      openTutorial.set({ id: 'advanced1', title: 'advanced1', minutes: 10, fixtures: {}, steps: [] });
      fixture.detectChanges();

      openTutorial.set(undefined);
      fixture.detectChanges();

      expect(listed()).toEqual(['tutorial1', 'advanced1']);
    });

    it('asks for the whole Menu only while a tutorial beyond the first track is open', () => {
      list();
      expect(wholeMenu()).toBe(false);

      openTutorial.set({ id: 'tutorial1', title: 'tutorial1', minutes: 10, fixtures: {}, steps: [] });
      fixture.detectChanges();
      expect(wholeMenu()).toBe(false);

      openTutorial.set({ id: 'advanced1', title: 'advanced1', minutes: 10, fixtures: {}, steps: [] });
      fixture.detectChanges();
      expect(wholeMenu()).toBe(true);

      openTutorial.set(undefined);
      fixture.detectChanges();
      expect(wholeMenu()).toBe(false);
    });
  });
});
