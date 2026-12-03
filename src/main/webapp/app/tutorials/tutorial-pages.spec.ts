import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { TutorialPages, pageName } from './tutorial-pages';
import { splitShow } from './tutorial-parser';

describe('TutorialPages', () => {
  let pages: TutorialPages;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    pages = TestBed.inject(TutorialPages);
    router = TestBed.inject(Router);
  });

  it('names a page by its Flow or API, in Design and in Test', () => {
    expect(pageName('flow:TestFlow')).toBe('TestFlow');
    expect(pageName('flow:TestFlow:test')).toBe('TestFlow');
    expect(pageName('api:Greetings:test')).toBe('Greetings');
  });

  it('names a route as the user knows it', () => {
    expect(pageName('/')).toBe('Flows');
    expect(pageName('/queue')).toBe('Queues');
  });

  it('has no name for a page it does not know', () => {
    expect(pageName('/certificates')).toBeUndefined();
    expect(pageName('flow:')).toBeUndefined();
    expect(pageName('broker:main')).toBeUndefined();
  });

  it('names every page a Show me of a tutorial opens, so its button can say where it leads', () => {
    const folder = join(__dirname, '..', '..', 'content', 'tutorials');
    const named = readdirSync(folder, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .flatMap(entry => readFileSync(join(folder, entry.name, 'README.md'), 'utf8').match(/<!--\s*show:[\s\S]*?-->/g) ?? [])
      .map(show => splitShow(show.slice(show.indexOf(':') + 1, -'-->'.length).trim())[1])
      .filter((page): page is string => page !== undefined);

    expect(named.length).toBeGreaterThan(50);
    expect([...new Set(named.filter(page => !pageName(page)))]).toEqual([]);
  });

  it('takes the page the user is on from the address, which an editor changes itself after it saved a new Flow', () => {
    TestBed.inject(Location).replaceState('/flow/editor/7?mode=edit&id=7');

    expect(router.url).toBe('/');
    expect(pages.isCurrent(router.parseUrl('/flow/editor/7?view=test'))).toBe(true);
    expect(pages.isCurrent(router.parseUrl('/flow/editor/8'))).toBe(false);
  });
});
