import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';

import { Subscription, filter, forkJoin, map, of, switchMap, take, timer } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { AlertService } from 'app/core/util/alert.service';
import { EventManager, EventWithContent } from 'app/core/util/event-manager.service';
import { ImportService } from 'app/entities/import/import.service';

import { TutorialChecks } from './tutorial-checks';
import { TUTORIALS_URL, parseTutorial } from './tutorial-parser';
import { Tutorial, TutorialStep, TutorialSummary } from './tutorial.model';
import { OTHER_TRACK } from './tutorial-tracks';

/** The panel says itself when a tutorial can't be loaded. */
const QUIET = new HttpContext().set(HANDLES_OWN_ERRORS, true);

/** How often the check of the open step asks the Gateway, in milliseconds. */
export const CHECK_INTERVAL = 3000;

/** A page of the Gateway wiki, where the written tutorials are published. */
const WIKI_PAGE = /^https:\/\/github\.com\/assimbly\/gateway\/wiki\/([^/?#]+)/;

interface Progress {
  step: number;
  done: number[];
  finished?: boolean;
}

interface StoredProgress {
  active?: string;
  tutorials: Record<string, Progress>;
}

/** The tutorial the user follows in the panel, the step they're on, and which steps they've done. */
@Service()
export class TutorialService {
  static readonly STORAGE_KEY = 'jhi-tutorial-progress';

  private readonly http = inject(HttpClient);
  private readonly checks = inject(TutorialChecks);
  private readonly importService = inject(ImportService);
  private readonly eventManager = inject(EventManager);
  private readonly alertService = inject(AlertService);

  readonly summaries = signal<TutorialSummary[]>([]);
  readonly tutorial = signal<Tutorial | undefined>(undefined);
  readonly stepIndex = signal(0);
  readonly done = signal<ReadonlySet<number>>(new Set());
  /** Whether the check of the open step is waiting for the user. */
  readonly checking = signal(false);
  /** The Flow the check of the open step is about while the Gateway has no Flow with that name, such as one named otherwise. */
  readonly missingFlow = signal<string | undefined>(undefined);
  /** Whether Next was clicked once on a step that isn't done: a second click moves on anyway. */
  readonly notDoneWarning = signal(false);
  /** The Flows the tutorial starts from that this Gateway doesn't have. */
  readonly missingFixtures = signal<string[]>([]);
  readonly addingFixture = signal<string | undefined>(undefined);
  readonly error = signal<string | undefined>(undefined);

  readonly step = computed<TutorialStep | undefined>(() => this.tutorial()?.steps[this.stepIndex()]);
  readonly stepDone = computed(() => this.done().has(this.stepIndex()));
  readonly isLast = computed(() => this.stepIndex() === (this.tutorial()?.steps.length ?? 0) - 1);
  /** How many steps the panel numbers: all but the introduction and the Summary. */
  readonly numberedSteps = computed(() => (this.tutorial()?.steps.filter(step => !step.summary).length ?? 1) - 1);
  /** The first page of the open tutorial: its first numbered step, which shows the introduction above it. */
  readonly firstStep = computed(() => ((this.tutorial()?.steps.length ?? 0) > 1 ? 1 : 0));
  /** The tutorial after the open one in its track, which Next on the last step opens. */
  readonly nextTutorial = computed<TutorialSummary | undefined>(() => {
    const summaries = this.summaries();
    const index = summaries.findIndex(summary => summary.id === this.tutorial()?.id);
    if (index < 0) {
      return undefined;
    }
    const track = trackOf(summaries[index]);
    return summaries.slice(index + 1).find(summary => trackOf(summary) === track);
  });

  private progress: StoredProgress = this.readProgress();
  private watching?: Subscription;

  /**
   * Loads the list of tutorials and reopens the one the user was following. A browser that never opened a tutorial
   * starts with the first one, so a first-time user has one way in; once they opened any, they get the list.
   */
  load(): void {
    this.error.set(undefined);
    this.http.get<TutorialSummary[]>(`${TUTORIALS_URL}index.json`, { context: QUIET }).subscribe({
      next: summaries => {
        this.summaries.set(summaries);
        const active = this.progress.active;
        if (active && summaries.some(summary => summary.id === active)) {
          this.start(active);
        } else if (Object.keys(this.progress.tutorials).length === 0 && summaries.length > 0) {
          this.start(summaries[0].id);
        }
      },
      error: () => this.error.set("The tutorials couldn't be loaded."),
    });
  }

  start(id: string): void {
    this.error.set(undefined);
    this.http.get(`${TUTORIALS_URL}${id}/README.md`, { responseType: 'text', context: QUIET }).subscribe({
      next: markdown => {
        const tutorial = parseTutorial(markdown);
        const progress = this.progress.tutorials[id];
        this.tutorial.set(tutorial);
        // a tutorial left with Finish starts over; one that is still open on its Summary reopens there
        this.done.set(new Set(progress?.done ?? []));
        // the introduction isn't a page of its own, also not for progress stored when it was
        const first = this.firstStep();
        this.stepIndex.set(Math.min(Math.max(progress?.step ?? first, first), tutorial.steps.length - 1));
        this.notDoneWarning.set(false);
        this.progress.active = id;
        this.save();
        this.findMissingFixtures(tutorial);
        this.watchStep();
      },
      error: () => this.error.set(`The tutorial ${id} couldn't be loaded.`),
    });
  }

  /** Back to the list of tutorials; the progress of this one is kept. */
  leave(): void {
    const id = this.tutorial()?.id;
    if (id && this.step()?.summary) {
      // completed: it starts over the next time it's opened
      this.progress.tutorials[id] = { step: 0, done: [], finished: true };
    }
    this.stopWatching();
    this.tutorial.set(undefined);
    this.missingFixtures.set([]);
    this.progress.active = undefined;
    this.save();
  }

  go(index: number): void {
    const tutorial = this.tutorial();
    if (!tutorial || index < this.firstStep() || index >= tutorial.steps.length) {
      return;
    }
    this.stepIndex.set(index);
    this.notDoneWarning.set(false);
    this.save();
    this.watchStep();
  }

  /**
   * The next step; a step without a check counts as done once the user moves on from it. On a step whose check hasn't
   * passed the first click only warns: moving on from a step that wasn't done, such as a Flow named otherwise, leaves
   * the steps after it waiting on a check that can't pass.
   */
  next(): void {
    if (this.step()?.check && !this.stepDone() && !this.notDoneWarning()) {
      this.notDoneWarning.set(true);
      return;
    }
    // the last step leads on to the next tutorial of the track, if there is one
    const onward = this.isLast() ? this.nextTutorial() : undefined;
    this.moveOn();
    if (onward) {
      this.start(onward.id);
    }
  }

  private moveOn(): void {
    if (!this.step()?.check) {
      this.markDone(this.stepIndex());
    }
    if (this.isLast()) {
      this.finish();
    } else {
      this.go(this.stepIndex() + 1);
    }
  }

  previous(): void {
    this.go(this.stepIndex() - 1);
  }

  restart(): void {
    this.done.set(new Set());
    this.go(this.firstStep());
  }

  /**
   * The written tutorials link to each other's wiki pages. A link to a tutorial the panel has opens it here instead,
   * after finishing this one when the link is on its last step, such as "Next, build your own Flow in Tutorial 1".
   * Returns whether the link was a tutorial's.
   */
  follow(href: string): boolean {
    const page = WIKI_PAGE.exec(href)?.[1];
    const linked = page ? this.summaries().find(summary => summary.wiki === page) : undefined;
    if (!linked) {
      return false;
    }
    if (this.tutorial() && this.isLast()) {
      // the link itself is the way on
      this.moveOn();
    }
    this.start(linked.id);
    return true;
  }

  /** Imports a Flow the tutorial starts from, from the DIL file next to it. */
  addFixture(name: string): void {
    const tutorial = this.tutorial();
    const file = tutorial?.fixtures[name];
    if (!tutorial || !file) {
      return;
    }
    this.addingFixture.set(name);
    this.http
      .get(`${TUTORIALS_URL}${tutorial.id}/${file}`, { responseType: 'text', context: QUIET })
      .pipe(switchMap(dil => this.importService.importFlow(dil, 'replace')))
      .subscribe({
        next: result => {
          this.addingFixture.set(undefined);
          this.missingFixtures.update(names => names.filter(missing => missing !== name));
          this.alertService.addAlert({ type: 'success', message: `Added the Flow ${result.name}` });
          this.eventManager.broadcast(new EventWithContent('flowListModification', 'imported'));
          this.watchStep();
        },
        error: () => {
          this.addingFixture.set(undefined);
          this.error.set(`${name} couldn't be added. Import ${file} on the Flows page instead.`);
        },
      });
  }

  isFinished(id: string): boolean {
    return this.progress.tutorials[id]?.finished === true;
  }

  isStarted(id: string): boolean {
    const progress = this.progress.tutorials[id];
    // opening a tutorial puts it on its first step, which isn't progress yet
    return !!progress && !progress.finished && (progress.step > 1 || progress.done.length > 0);
  }

  /** Stops asking the Gateway, for when the panel closes. */
  stopWatching(): void {
    this.watching?.unsubscribe();
    this.watching = undefined;
    this.checking.set(false);
    this.missingFlow.set(undefined);
  }

  private finish(): void {
    const id = this.tutorial()?.id;
    if (id) {
      this.progress.tutorials[id] = { step: 0, done: [], finished: true };
    }
    this.leave();
  }

  /** Asks the Gateway every few seconds whether the user did what the open step asks, until they did. */
  private watchStep(): void {
    this.stopWatching();
    const index = this.stepIndex();
    const check = this.step()?.check;
    if (!check || this.done().has(index)) {
      return;
    }
    this.checking.set(true);
    const watching = new Subscription();
    this.watching = watching;
    this.watchFlowOf(check, watching);
    watching.add(
      this.checks
        .baseline(check)
        .pipe(
          switchMap(baseline =>
            timer(0, CHECK_INTERVAL).pipe(
              switchMap(() => this.checks.passes(check, baseline)),
              filter(Boolean),
              take(1),
            ),
          ),
        )
        .subscribe(() => {
          this.stopWatching();
          this.notDoneWarning.set(false);
          this.markDone(index);
        }),
    );
  }

  /**
   * Asks along with the check whether the Flow it is about is there, so the panel can say when it isn't. Not on a step
   * that has the user type the name, in code such as `MapInvoice`, as when they make the Flow: it isn't there yet, and
   * that's expected.
   */
  private watchFlowOf(check: string, watching: Subscription): void {
    const name = TutorialChecks.flowNamed(check);
    // the parser gives inline code attributes, so this looks for the end of its opening tag
    if (!name || this.step()?.html.includes(`>${name}</code>`)) {
      return;
    }
    watching.add(
      timer(0, CHECK_INTERVAL)
        .pipe(switchMap(() => this.checks.passes(`flowExists:${name}`)))
        .subscribe(exists => this.missingFlow.set(exists ? undefined : name)),
    );
  }

  private markDone(index: number): void {
    this.done.update(done => new Set(done).add(index));
    this.save();
  }

  private findMissingFixtures(tutorial: Tutorial): void {
    const names = Object.keys(tutorial.fixtures);
    const present = names.length ? forkJoin(names.map(name => this.checks.passes(`flowExists:${name}`))) : of([]);
    present.pipe(map(found => names.filter((_, i) => !found[i]))).subscribe(missing => this.missingFixtures.set(missing));
  }

  private save(): void {
    const id = this.tutorial()?.id;
    if (id) {
      // reaching the Summary completes the tutorial, and it stays completed when the user goes back or follows it again
      const finished = this.step()?.summary || this.progress.tutorials[id]?.finished;
      this.progress.tutorials[id] = { step: this.stepIndex(), done: [...this.done()], ...(finished ? { finished: true } : {}) };
    }
    try {
      localStorage.setItem(TutorialService.STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // storage can be blocked; progress then lasts until the page reloads
    }
  }

  private readProgress(): StoredProgress {
    try {
      const stored = JSON.parse(localStorage.getItem(TutorialService.STORAGE_KEY) ?? 'null') as StoredProgress | null;
      return stored?.tutorials ? stored : { tutorials: {} };
    } catch {
      return { tutorials: {} };
    }
  }
}

/** The track a tutorial is listed under, as the list groups them. */
function trackOf(summary: TutorialSummary): string {
  return summary.track?.trim() || OTHER_TRACK;
}
