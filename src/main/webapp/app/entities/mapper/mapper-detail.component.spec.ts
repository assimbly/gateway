import { Location } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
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
        {
          provide: FlowService,
          useValue: {
            find: (id: number) =>
              id === 7
                ? of(new HttpResponse({ body: { id: 7, name: 'Orders', integrationId: 3, editorType: 'mapper' } }))
                : throwError(() => new HttpErrorResponse({ status: 404 })),
          },
        },
        { provide: IntegrationService, useValue: { find: () => of(new HttpResponse({ body: { id: 3, name: 'Order process' } })) } },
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

  describe('the path before its name', () => {
    function editor(url: string): ComponentFixture<MapperDetailComponent> {
      TestBed.inject(Location).replaceState(url);
      const fixture = TestBed.createComponent(MapperDetailComponent);
      fixture.detectChanges();
      return fixture;
    }

    const path = (fixture: ComponentFixture<MapperDetailComponent>): string[][] =>
      Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[data-cy="editor-breadcrumb"] a')).map(link => [
        link.textContent!.trim(),
        link.getAttribute('href')!,
      ]);

    afterEach(() => TestBed.inject(Location).replaceState('/'));

    it('leads to the Mappers when opened from them, as a Mapper belongs to no single Flow', () => {
      expect(path(editor('/mappers/new'))).toEqual([['Mappers', '/mappers']]);
    });

    it('leads back to the Flow it was opened from, in its Integration', () => {
      expect(path(editor('/mappers/new?flow=7'))).toEqual([
        ['Integrations', '/integrations'],
        ['Order process', '/integrations/3'],
        ['Orders', '/flow/editor/7?mode=edit&editor=flow&id=7'],
      ]);
    });

    it("leads to the Mappers when the Flow it was opened from can't be read", () => {
      expect(path(editor('/mappers/new?flow=8'))).toEqual([['Mappers', '/mappers']]);
    });

    it('keeps the Flow in the URL once a new Mapper is saved and when the mode switches', () => {
      const fixture = editor('/mappers/new?flow=7');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const comp = fixture.componentInstance;

      comp.form.controls.name.setValue('Order mapping');
      comp.save();
      comp.setMode('test');

      expect(navigate).toHaveBeenCalledWith(['/mappers', 42], { replaceUrl: true, queryParams: { flow: 7 } });
      expect(TestBed.inject(Location).path()).toBe('/mappers/42?view=test&flow=7');
    });
  });
});
