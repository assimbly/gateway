import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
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

  let mapperServiceMock: { query: jest.Mock; delete: jest.Mock; exportScript: jest.Mock };

  const account = signal({ authorities: ['ROLE_USER'] });

  beforeEach(async () => {
    account.set({ authorities: ['ROLE_USER'] });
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
    expect(fixture.nativeElement.textContent).toContain('No data mappings yet');
    expect(fixture.nativeElement.querySelector('a[href="/mappers/new"]')).toBeNull();
  });

  it('only exports a mapping for a user, and adds, changes and tests them for admins', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const texts = (selector: string): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(element => element.textContent!.trim());
    const menu = (): string[] => texts('tbody tr:first-child .btn-fx-dropdown-item');
    const pressN = (): boolean => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }));

    pressN();
    expect(navigate).not.toHaveBeenCalled();
    expect(texts('.search-toolbar-actions .btn')).toEqual(['Refresh']);
    expect(texts('.table-fx-identity a')).toEqual([]);
    expect(menu()).toEqual(['Export DataSonnet (.ds)', 'Export Mapping IR (.json)']);

    account.set({ authorities: ['ROLE_USER', 'ROLE_ADMIN'] });
    fixture.detectChanges();
    pressN();
    expect(navigate).toHaveBeenCalledWith(['/mappers/new']);
    expect(texts('.search-toolbar-actions .btn')).toEqual(['Add', 'Refresh']);
    expect(texts('.table-fx-identity a')).toHaveLength(2);
    expect(menu()).toEqual(['Edit', 'Test', 'Export DataSonnet (.ds)', 'Export Mapping IR (.json)', 'Delete']);
  });
});
