import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ROUTER_KINDS } from 'app/entities/flow/designer/flow-graph';
import { PickedKind, StepPickerComponent } from 'app/entities/flow/designer/step-picker.component';
import { Components } from 'app/shared/camel/component-type';
import { DocsUrlService } from 'app/shared/empty-state';

import { StepCatalogComponent } from './step-catalog.component';
import { CatalogStepType, catalogTiles } from './step-catalog';

describe('Steps → Catalog', () => {
  let harness: RouterTestingHarness;
  let catalog: StepCatalogComponent;

  async function open(url = '/steps'): Promise<void> {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'steps', component: StepCatalogComponent }], withComponentInputBinding()),
        { provide: AccountService, useValue: { account: signal(null), hasAnyAuthority: () => false } },
        { provide: DocsUrlService, useValue: { url: signal(''), load: jest.fn() } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    harness = await RouterTestingHarness.create();
    catalog = await harness.navigateByUrl(url, StepCatalogComponent);
  }

  /** The ids of the tiles shown. */
  const shown = (): string[] =>
    [...harness.routeNativeElement!.querySelectorAll('[data-cy=step-tile]')].map(tile => tile.getAttribute('data-step-name')!);

  function search(query: string): void {
    catalog.query.set(query);
    harness.detectChanges();
  }

  function click(selector: string, text: string): void {
    const button = [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>(selector)].find(element =>
      element.textContent!.trim().startsWith(text),
    );
    button!.click();
    harness.detectChanges();
  }

  it('finds File by its title, by its id and by a word of its description, best match first', async () => {
    await open();

    search('File');
    expect(shown()[0]).toBe('file');

    search('file');
    expect(shown()[0]).toBe('file');

    search('write files');
    expect(shown()).toContain('file');
  });

  it('shows the title, the id, the Step types, the support level, the description and the labels of a tile', async () => {
    await open();
    search('file');

    const tile = harness.routeNativeElement!.querySelector('[data-step-name=file]')!;
    expect(tile.querySelector('h2')!.textContent!.trim()).toBe('File');
    expect(tile.querySelector('.step-tile__id')!.textContent!.trim()).toBe('file');
    expect([...tile.querySelectorAll('[data-cy=step-tile-type]')].map(badge => badge.textContent!.trim())).toEqual([
      'Source',
      'Action',
      'Sink',
    ]);
    expect(tile.querySelector('.step-tile__support')!.textContent!.trim()).toBe('Stable');
    expect(tile.querySelector('.step-tile__description')!.textContent!.trim()).toBe('Read and write files.');
    expect([...tile.querySelectorAll('.step-tile__label')].map(label => label.textContent!.trim())).toEqual(['File', 'Built-in']);
  });

  it("links a tile's title to the Component's page", async () => {
    await open();
    search('file');

    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('[data-step-name=file] h2 a')!;
    expect(link.getAttribute('href')).toBe('/steps/file');
  });

  it('leaves a Component that can only send out of the Source tab, and one that can only receive out of the Sink tab', async () => {
    await open('/steps?type=source');
    expect(shown()).toContain('atom');
    expect(shown()).not.toContain('arangodb');

    await harness.navigateByUrl('/steps?type=sink');
    expect(shown()).toContain('arangodb');
    expect(shown()).not.toContain('atom');
  });

  it('shows the Router kinds on the Router tab and no Component', async () => {
    await open('/steps?type=router');

    expect([...shown()].sort()).toEqual([...ROUTER_KINDS].sort());
  });

  it('selects the tab from the type query parameter, and keeps the chosen tab in the address', async () => {
    await open('/steps?type=router');
    const router = TestBed.inject(Router);
    const active = (): string => harness.routeNativeElement!.querySelector('[role=tab].active')!.textContent!.trim();
    expect(catalog.tab()).toBe('router');
    expect(active()).toBe('Router');

    click('[role=tab]', 'Sink');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/steps?type=sink');
    expect(active()).toBe('Sink');

    click('[role=tab]', 'All');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/steps');
    expect(active()).toBe('All');
  });

  it('narrows the tiles to a category chip behind More, together with the search, and a second click clears it', async () => {
    await open();
    const all = shown().length;
    expect(harness.routeNativeElement!.querySelector('.step-catalog__chips')!.textContent).not.toContain('File');

    click('.step-catalog__chip', 'More');
    click('.step-catalog__chip', 'File');
    expect(shown().length).toBeLessThan(all);
    expect(shown()).toContain('sftp');
    expect(shown()).not.toContain('kafka');

    search('ftp');
    expect(shown()).toContain('sftp');
    expect(shown()).not.toContain('file');

    click('.step-catalog__chip', 'File');
    expect(shown()).toContain('ftp');
    expect(shown()).not.toContain('file');
    expect(shown()).not.toContain('kafka');
  });

  it('names the search when nothing matches, and clears the search, the chip and the tab', async () => {
    await open('/steps?type=router');
    search('kafka');

    const empty = harness.routeNativeElement!.querySelector('jhi-empty-state')!;
    expect(empty.textContent).toContain('"kafka"');

    click('jhi-empty-state button', 'Clear the filters');
    await harness.fixture.whenStable();
    expect(catalog.query()).toBe('');
    expect(TestBed.inject(Router).url).toBe('/steps');
    expect(shown()).toContain('kafka');
  });
});

describe('Steps → Catalog and the step picker', () => {
  const types = new Components().types;
  const tiles = catalogTiles(types);
  const tilesOf = (stepType: CatalogStepType): string[] =>
    tiles
      .filter(tile => tile.stepTypes.includes(stepType))
      .map(tile => tile.name)
      .sort();

  // The lists the Flow editor hands the step picker and its Source field, built as its setComponents does.
  const sources = types.filter(type => type.producerOnly === false).map(type => type.name);
  const sinks = types.filter(type => type.consumerOnly === false).map(type => type.name);
  const actions = [...types.filter(type => type.kind === 'action').map(type => type.name), ...sinks];

  function offered(kind: PickedKind): string[] {
    const fixture = TestBed.createComponent(StepPickerComponent);
    fixture.componentRef.setInput('kinds', ['ACTION', 'SINK']);
    fixture.componentRef.setInput('components', { actions, sinks });
    return fixture.componentInstance
      .matches(kind)
      .map(item => item.name)
      .sort();
  }

  it('has a tile for every Action, Router and Sink the step picker offers, and for nothing else', () => {
    expect(tilesOf('action')).toEqual(offered('ACTION'));
    expect(tilesOf('router')).toEqual(offered('ROUTER'));
    expect(tilesOf('sink')).toEqual(offered('SINK'));
    expect(tilesOf('source')).toEqual(sources.filter(name => !ROUTER_KINDS.includes(name)).sort());

    const everyOffered = new Set([...offered('ACTION'), ...offered('ROUTER'), ...offered('SINK'), ...sources]);
    expect(tiles.map(tile => tile.name).sort()).toEqual([...everyOffered].sort());
  });
});
