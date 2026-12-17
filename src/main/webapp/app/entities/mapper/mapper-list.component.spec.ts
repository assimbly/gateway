import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { of } from 'rxjs';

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

  let mapperServiceMock: { query: jest.Mock; delete: jest.Mock; exportScript: jest.Mock };

  beforeEach(async () => {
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
        { provide: AccountService, useValue: { account: signal({ authorities: ['ROLE_USER'] }), hasAnyAuthority: () => false } },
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
  });

  it('shows Menu, Add and Refresh in the toolbar, with Import in the Menu opening the Flow import', () => {
    const fixture = TestBed.createComponent(MapperListComponent);
    fixture.detectChanges();
    const open = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => ({}) as never);
    const labels = (selector: string): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector)).map(action => action.textContent!.trim());

    expect(labels('.search-toolbar-actions .btn')).toEqual(['Menu', 'Add', 'Refresh']);
    expect(labels('jhi-overview-menu .btn-fx-dropdown-item')).toEqual(['Variables', 'Connections', 'Import']);

    fixture.nativeElement.querySelectorAll('jhi-overview-menu .btn-fx-dropdown-item')[2].click();
    expect(open).toHaveBeenCalledWith(ImportDialogComponent, expect.anything());
  });
});
