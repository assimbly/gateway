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

  it('shows Import, Add and Refresh in the toolbar, with Import opening the Flow import', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();
    const open = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => ({}) as never);

    expect(toolbar(fixture.nativeElement)).toEqual(['Import', 'Add', 'Refresh']);

    fixture.nativeElement.querySelector('[data-cy="import"]').click();
    expect(open).toHaveBeenCalledWith(ImportDialogComponent, expect.anything());
  });

  describe('for a user without the Admin role', () => {
    const texts = (root: HTMLElement, selector: string): string[] =>
      Array.from<HTMLElement>(root.querySelectorAll(selector)).map(element => element.textContent!.trim());

    beforeEach(() => account.set({ authorities: ['ROLE_USER'] }));

    it('reads the list and exports a mapping, without Add, Import, a link to the editor, Edit, Test or Delete', () => {
      const fixture = TestBed.createComponent(MapperListComponent);
      fixture.detectChanges();
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const root: HTMLElement = fixture.nativeElement;

      expect(toolbar(root)).toEqual(['Refresh']);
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

  it('renders mappings as table rows and narrows them with the filter', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();
    const rows = (): HTMLTableRowElement[] => Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));

    expect(rows().map(row => Array.from(row.cells, cell => cell.textContent!.trim()).slice(0, 5))).toEqual([
      ['Order XML to JSON', 'XML', 'JSON', 'Visual', '3'],
      ['Products CSV to YAML', 'CSV', 'YAML', 'Code', '0'],
    ]);

    const input: HTMLInputElement = fixture.nativeElement.querySelector('#searchMappersId');
    input.value = 'csv';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(rows().map(row => row.cells[0].textContent!.trim())).toEqual(['Products CSV to YAML']);

    input.value = 'nothing';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No mappings match this filter.');
  });

  it('says when mappings could not be loaded', () => {
    mapperServiceMock.query.mockReturnValue(throwError(() => new Error('down')));
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('The mappings could not be loaded. Click Refresh to try again.');
  });
});
