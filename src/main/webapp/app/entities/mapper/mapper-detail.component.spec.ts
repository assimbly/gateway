import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { MapperDetailComponent } from './mapper-detail.component';
import { MapperService } from './mapper.service';

describe('MapperDetailComponent', () => {
  let mapperServiceMock: {
    find: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    preview: jest.Mock;
  };

  beforeEach(async () => {
    mapperServiceMock = {
      find: jest.fn(),
      create: jest.fn().mockImplementation(dto => of({ ...dto, id: 42 })),
      update: jest.fn().mockImplementation((_id, dto) => of(dto)),
      delete: jest.fn().mockReturnValue(of(undefined)),
      preview: jest.fn().mockReturnValue(of({ output: '{"orderId":"123"}', executionTimeMs: 5, error: null })),
    };

    await TestBed.configureTestingModule({
      imports: [MapperDetailComponent],
      providers: [
        provideRouter([]),
        { provide: MapperService, useValue: mapperServiceMock },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'new' })) } },
      ],
    }).compileComponents();

    const library = TestBed.inject(FaIconLibrary);
    library.addIcons(...fontAwesomeIcons);
  });

  it('initializes a starter mapping in Design mode and switches to Test mode', () => {
    const fixture = TestBed.createComponent(MapperDetailComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.isNew).toBe(true);
    expect(comp.mode()).toBe('design');
    expect(comp.compiledScript()).toContain('output application/json');

    comp.setMode('test');
    expect(comp.mode()).toBe('test');

    comp.runTest();
    expect(mapperServiceMock.preview).toHaveBeenCalledTimes(1);
    expect(comp.testResult().output).toBe('{"orderId":"123"}');
  });

  it('saves a new mapping with compiled DataSonnet script', () => {
    const fixture = TestBed.createComponent(MapperDetailComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    comp.form.controls.name.setValue('My Order Mapper');
    comp.save();

    expect(mapperServiceMock.create).toHaveBeenCalledTimes(1);
    const createdPayload = mapperServiceMock.create.mock.calls[0][0];
    expect(createdPayload.name).toBe('My Order Mapper');
    expect(createdPayload.compiledScript).toContain('payload.Order["@id"]');
  });
});
