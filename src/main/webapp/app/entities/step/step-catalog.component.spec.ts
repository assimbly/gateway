import { signal } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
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
import { StepService } from './step.service';
import { IStepUse } from './step-uses';

/** Two File Steps in one Flow and a Log Step in another. */
const USES: IStepUse[] = [
  { id: 1, component: 'file', flowId: 10 },
  { id: 2, component: 'file', flowId: 10 },
  { id: 3, component: 'log', flowId: 11 },
];

describe('Steps → Catalog', () => {
  let harness: RouterTestingHarness;
  let catalog: StepCatalogComponent;
  let uses: jest.Mock<Observable<IStepUse[]>, []>;

  async function open(url = '/steps', stepUses: Observable<IStepUse[]> = of(USES)): Promise<void> {
    localStorage.clear();
    uses = jest.fn(() => stepUses);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'steps', component: StepCatalogComponent }], withComponentInputBinding()),
        { provide: AccountService, useValue: { account: signal(null), hasAnyAuthority: () => false } },
        { provide: DocsUrlService, useValue: { url: signal(''), load: jest.fn() } },
        { provide: StepService, useValue: { uses } },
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

  it('says how many Steps in how many Flows use a Component, as a link to its Used in tab', async () => {
    await open();
    search('file');

    expect(uses).toHaveBeenCalledWith();
    const line = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('[data-step-name=file] [data-cy=step-tile-uses]')!;
    expect(line.textContent!.trim()).toBe('Used by 2 Steps in 1 Flow');
    expect(line.getAttribute('href')).toBe('/steps/file?tab=used');

    search('log');
    expect(harness.routeNativeElement!.querySelector('[data-step-name=log] [data-cy=step-tile-uses]')!.textContent!.trim()).toBe(
      'Used by 1 Step in 1 Flow',
    );
    search('kafka');
    expect(harness.routeNativeElement!.querySelector('[data-step-name=kafka] [data-cy=step-tile-uses]')).toBeNull();
  });

  it('shows only the tiles in use with the In use chip, kept in the address and combined with the tab and the search', async () => {
    await open();
    const router = TestBed.inject(Router);

    click('.step-catalog__chip', 'In use');
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe('/steps?used=true');
    expect(shown().sort()).toEqual(['file', 'log']);

    search('log');
    expect(shown()).toEqual(['log']);
    search('');

    await harness.navigateByUrl('/steps?type=source&used=true');
    expect(shown()).toEqual(['file']);

    click('.step-catalog__chip', 'In use');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/steps?type=source');
  });

  it('turns the In use chip on from ?used=true', async () => {
    await open('/steps?used=true');

    expect(harness.routeNativeElement!.querySelector('[data-cy=step-catalog-in-use]')!.classList).toContain('active');
    expect(shown().sort()).toEqual(['file', 'log']);
  });

  it("keeps every tile and offers no In use chip when the uses can't be read, even with ?used=true", async () => {
    await open(
      '/steps?used=true',
      throwError(() => new Error('down')),
    );

    expect(shown()).toContain('kafka');
    expect(shown().length).toBe(catalogTiles(new Components().types).length);
    expect(harness.routeNativeElement!.querySelector('[data-cy=step-catalog-in-use]')).toBeNull();
    expect(harness.routeNativeElement!.querySelector('[data-cy=step-tile-uses]')).toBeNull();
  });

  it('offers no In use chip when no Step uses anything', async () => {
    await open('/steps', of([]));

    expect(harness.routeNativeElement!.querySelector('[data-cy=step-catalog-in-use]')).toBeNull();
  });

  it('asks for the uses again on Refresh', async () => {
    await open();
    expect(uses).toHaveBeenCalledTimes(1);

    uses.mockReturnValue(of([...USES, { id: 4, component: 'file', flowId: 12 }]));
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('[data-cy=step-catalog-refresh]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    search('file');

    expect(uses).toHaveBeenCalledTimes(2);
    expect(harness.routeNativeElement!.querySelector('[data-step-name=file] [data-cy=step-tile-uses]')!.textContent!.trim()).toBe(
      'Used by 3 Steps in 2 Flows',
    );
  });

  describe('Tiles and List', () => {
    /** The ids of the rows shown. */
    const rows = (): string[] =>
      [...harness.routeNativeElement!.querySelectorAll('[data-cy=step-row]')].map(row => row.getAttribute('data-step-name')!);

    it('opens as Tiles', async () => {
      await open();

      expect(shown().length).toBeGreaterThan(0);
      expect(rows()).toEqual([]);
      expect(harness.routeNativeElement!.querySelector('[data-cy=view-tiles]')!.getAttribute('aria-pressed')).toBe('true');
    });

    it('shows a row for each matching Component in the order of the tiles, with its Used by, and remembers List', async () => {
      await open();
      search('file');
      const tiles = shown();

      click('[data-cy=view-list]', '');
      expect(shown()).toEqual([]);
      expect(rows()).toEqual(tiles);
      expect(localStorage.getItem('stepCatalogView')).toBe('list');

      const row = harness.routeNativeElement!.querySelector('[data-cy=step-row][data-step-name=file]')!;
      const name = row.querySelector<HTMLAnchorElement>('[data-cy=step-tile-open]')!;
      expect([name.textContent!.trim(), name.getAttribute('href')]).toEqual(['File', '/steps/file']);
      expect([...row.querySelectorAll('[data-cy=step-tile-type]')].map(badge => badge.textContent!.trim())).toEqual([
        'Source',
        'Action',
        'Sink',
      ]);
      const used = row.querySelector<HTMLAnchorElement>('[data-cy=step-tile-uses]')!;
      expect([used.textContent!.trim(), used.getAttribute('href')]).toEqual(['Used by 2 Steps in 1 Flow', '/steps/file?tab=used']);
      search('kafka');
      expect(harness.routeNativeElement!.querySelector('[data-step-name=kafka] [data-cy=step-tile-uses]')).toBeNull();
    });

    it('narrows the rows with the tab and the search', async () => {
      await open('/steps?type=router');
      click('[data-cy=view-list]', '');

      expect([...rows()].sort()).toEqual([...ROUTER_KINDS].sort());
      search('kafka');
      expect(rows()).toEqual([]);
      expect(harness.routeNativeElement!.querySelector('jhi-empty-state')!.textContent).toContain('"kafka"');
    });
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
