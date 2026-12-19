import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ImportDialogComponent } from 'app/entities/import/import-dialog.component';
import { MapperListComponent } from './mapper-list.component';
import { IDataMapping } from './mapper.model';
import { MapperService } from './mapper.service';

describe('MapperListComponent', () => {
  const sampleList: IDataMapping[] = [
    {
      id: 1,
      name: 'Order XML to JSON',
      sourceMimeType: 'application/xml',
      targetMimeType: 'application/json',
      mode: 'visual',
      mappingIr: '{}',
      mappingCount: 3,
    },
    {
      id: 2,
      name: 'Products CSV to YAML',
      sourceMimeType: 'application/csv',
      targetMimeType: 'application/x-yaml',
      mode: 'code',
      mappingIr: '{}',
      mappingCount: 0,
    },
  ];

  /** An Admin, unless a test signs in another user. */
  const account = signal({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
  let mapperServiceMock: { query: jest.Mock; delete: jest.Mock; exportScript: jest.Mock };

  /** The toolbar's buttons by their text, or by their name when they show only an icon. */
  const toolbar = (root: HTMLElement): (string | null)[] =>
    Array.from<HTMLElement>(root.querySelectorAll('.search-toolbar-actions .btn')).map(
      action => action.textContent!.trim() || action.getAttribute('aria-label'),
    );

  beforeEach(async () => {
    // The view and the filter text are kept in the browser; each test starts without them.
    localStorage.clear();
    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    mapperServiceMock = {
      query: jest.fn().mockReturnValue(of(sampleList)),
      delete: jest.fn().mockReturnValue(of(undefined)),
      exportScript: jest.fn().mockReturnValue(of({ text: '{}', fileName: 'test.ds' })),
    };

    await TestBed.configureTestingModule({
      imports: [MapperListComponent],
      providers: [
        provideRouter([]),
        { provide: MapperService, useValue: mapperServiceMock },
        { provide: AccountService, useValue: { account, hasAnyAuthority: (role: string) => account().authorities.includes(role) } },
      ],
    }).compileComponents();

    const library = TestBed.inject(FaIconLibrary);
    library.addIcons(...fontAwesomeIcons);
  });

  it('loads and renders saved mappings and filters by search text', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.mappings()).toHaveLength(2);
    expect(comp.showEmptyState).toBe(false);

    comp.searchText = 'xml';
    expect(comp.filteredMappings.map(m => m.name)).toEqual(['Order XML to JSON']);
  });

  it('shows empty state when no mappings exist', () => {
    mapperServiceMock.query.mockReturnValue(of([]));
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.showEmptyState).toBe(true);
    expect(fixture.nativeElement.querySelector('jhi-empty-state h2').textContent.trim()).toBe('Create your first data mapping');
    expect(fixture.nativeElement.querySelector('jhi-empty-state a').getAttribute('href')).toBe('/mappers/new');
  });

  it('shows Tiles | List, Menu, Add and Refresh in the toolbar, with Import in the Menu opening the Flow import', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();
    const open = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => ({}) as never);
    const labels = (selector: string): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(action => action.textContent!.trim());

    expect(toolbar(fixture.nativeElement)).toEqual(['Tiles', 'List', 'Menu', 'Add', 'Refresh']);
    expect(labels('jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections', 'Import', 'Send']);

    fixture.nativeElement.querySelectorAll('jhi-overview-menu .btn-fx-dropdown-item')[2].click();
    expect(open).toHaveBeenCalledWith(ImportDialogComponent, expect.anything());
  });

  describe('for a user without the Admin role', () => {
    const texts = (root: HTMLElement, selector: string): string[] =>
      Array.from<HTMLElement>(root.querySelectorAll(selector)).map(element => element.textContent!.trim());

    beforeEach(() => account.set({ authorities: ['ROLE_USER'] }));

    it('reads the list and exports a mapping, without Add, Import, a link to the editor, Edit, Test or Delete', () => {
      localStorage.setItem('mappersView', 'list');
      const fixture = TestBed.createComponent(MapperListComponent);
      fixture.detectChanges();
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const root: HTMLElement = fixture.nativeElement;

      expect(toolbar(root)).toEqual(['Tiles', 'List', 'Menu', 'Refresh']);
      expect(texts(root, 'jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections']);
      expect(texts(root, 'tbody tr:first-child .table-fx-identity')).toEqual(['Order XML to JSON']);
      expect(root.querySelectorAll('tbody a').length).toBe(0);
      expect(texts(root, 'tbody tr:first-child .btn-fx-dropdown-item')).toEqual(['Export DataSonnet (.ds)', 'Export Mapping IR (.json)']);

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));
      expect(navigate).not.toHaveBeenCalled();
    });

    it('reads that there are no data mappings yet, without Add', () => {
      mapperServiceMock.query.mockReturnValue(of([]));
      const fixture = TestBed.createComponent(MapperListComponent);
      fixture.detectChanges();

      expect(texts(fixture.nativeElement, 'jhi-empty-state h2')).toEqual(['No data mappings yet']);
      expect(fixture.nativeElement.querySelectorAll('jhi-empty-state a, jhi-empty-state button').length).toBe(0);
    });
  });

  describe('Tiles and List', () => {
    function render(view?: string): HTMLElement {
      if (view) {
        localStorage.setItem('mappersView', view);
      }
      const fixture = TestBed.createComponent(MapperListComponent);
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    const tiles = (root: HTMLElement): HTMLElement[] => Array.from(root.querySelectorAll('[data-cy="mapper-tile"]'));
    const rows = (root: HTMLElement): HTMLTableRowElement[] => Array.from(root.querySelectorAll('tbody tr'));
    const facts = (parent: Element): string[] => Array.from(parent.children, fact => fact.textContent!.trim());
    /** The name of a tile or a row, where it leads, and the actions of its menu. */
    const shown = (item: HTMLElement): (string | null | string[])[] => [
      item.querySelector('h2, .table-fx-identity')!.textContent!.trim(),
      item.querySelector('h2 a, .table-fx-identity a')?.getAttribute('href') ?? null,
      Array.from<HTMLElement>(item.querySelectorAll('.btn-fx-dropdown-item')).map(action => action.textContent!.trim()),
    ];

    it('opens as Tiles in the order of the list, each with the facts of its row', () => {
      mapperServiceMock.query.mockReturnValue(of([sampleList[1], { ...sampleList[0], mappingCount: 1 }]));
      const root = render();

      expect(rows(root)).toEqual([]);
      expect(root.querySelector('[data-cy="view-tiles"]')!.getAttribute('aria-pressed')).toBe('true');
      expect(tiles(root).map(tile => tile.getAttribute('data-mapper-name'))).toEqual(['Order XML to JSON', 'Products CSV to YAML']);
      const [first, second] = tiles(root);
      expect(facts(first.querySelector('.record-tile__detail')!)).toEqual(['XML', '→', 'to', 'JSON']);
      expect(facts(first.querySelector('.record-tile__footer')!)).toEqual(['Visual', '1 Field']);
      expect(facts(second.querySelector('.record-tile__footer')!)).toEqual(['Code', '0 Fields']);
    });

    it('opens as List when List was chosen before, with the rows as before', () => {
      const root = render('list');

      expect(tiles(root)).toEqual([]);
      expect(rows(root).map(row => Array.from(row.cells, cell => cell.textContent!.trim()).slice(0, 5))).toEqual([
        ['Order XML to JSON', 'XML', 'JSON', 'Visual', '3'],
        ['Products CSV to YAML', 'CSV', 'YAML', 'Code', '0'],
      ]);
    });

    it.each([
      ['an Admin', ['ROLE_USER', 'ROLE_ADMIN']],
      ['a user without the Admin role', ['ROLE_USER']],
    ])('shows %s a tile with the name, the link and the menu of its row', (_, authorities) => {
      account.set({ authorities });
      const tileShown = tiles(render()).map(shown);
      const rowShown = rows(render('list')).map(shown);

      expect(tileShown).toEqual(rowShown);
      expect(tileShown[0][1]).toBe(authorities.includes('ROLE_ADMIN') ? '/mappers/1' : null);
    });

    it('narrows the tiles with the filter, and says so when none match', () => {
      const fixture = TestBed.createComponent(MapperListComponent);
      fixture.detectChanges();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchMappersId');

      input.value = 'csv';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture.nativeElement).map(tile => tile.getAttribute('data-mapper-name'))).toEqual(['Products CSV to YAML']);

      input.value = 'nothing';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(tiles(fixture.nativeElement)).toEqual([]);
      expect(fixture.nativeElement.querySelector('p[role="status"]').textContent.trim()).toBe('No mappings match this filter.');
    });

    it('says in Tiles that the mappings could not be loaded', () => {
      mapperServiceMock.query.mockReturnValue(throwError(() => new Error('down')));
      const root = render();

      expect(root.querySelector('table')).toBeNull();
      expect(root.querySelector('p[role="status"]')!.textContent!.trim()).toBe(
        'The mappings could not be loaded. Click Refresh to try again.',
      );
    });
  });
});
