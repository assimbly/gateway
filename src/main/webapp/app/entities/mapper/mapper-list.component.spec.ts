import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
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
      providers: [provideRouter([]), { provide: MapperService, useValue: mapperServiceMock }],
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
});
