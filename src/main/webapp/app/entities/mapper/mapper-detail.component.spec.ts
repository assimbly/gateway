import { Location } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ApiService } from 'app/entities/api/api.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';
import { MapperDetailComponent } from './mapper-detail.component';
import { IDataMapping } from './mapper.model';
import { MapperService } from './mapper.service';

const mapping = (id: number, name: string): IDataMapping => ({
  id,
  name,
  sourceMimeType: 'application/xml',
  targetMimeType: 'application/json',
  mode: 'visual',
  mappingIr: '',
});

describe('MapperDetailComponent', () => {
  let routeId: string;
  let mapperServiceMock: {
    query: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    preview: jest.Mock;
  };

  beforeEach(async () => {
    routeId = 'new';
    mapperServiceMock = {
      query: jest.fn().mockReturnValue(of([mapping(9, 'Split lines'), mapping(2, 'Order to JSON'), mapping(4, 'archive')])),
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
        { provide: ApiService, useValue: {} },
        {
          provide: FlowService,
          useValue: {
            find: (id: number) =>
              id === 7
                ? of(new HttpResponse({ body: { id: 7, name: 'Orders', integrationId: 3, editorType: 'mapper' } }))
                : throwError(() => new HttpErrorResponse({ status: 404 })),
            getFlowByIntegrationId: () => of(new HttpResponse({ body: [] })),
          },
        },
        {
          provide: IntegrationService,
          useValue: {
            find: () => of(new HttpResponse({ body: { id: 3, name: 'Order process' } })),
            query: () => of(new HttpResponse({ body: [] })),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            get paramMap() {
              return of(convertToParamMap({ id: routeId }));
            },
          },
        },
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
      routeId = url.split('?')[0].split('/')[2];
      const fixture = TestBed.createComponent(MapperDetailComponent);
      fixture.detectChanges();
      return fixture;
    }

    const path = (fixture: ComponentFixture<MapperDetailComponent>): string[][] =>
      Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[data-cy="editor-breadcrumb"] a')).map(link => [
        link.textContent!.trim(),
        link.getAttribute('href')!,
      ]);

    /** The name of each menu of the path, in order. */
    const menus = (fixture: ComponentFixture<MapperDetailComponent>): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="path-menu"]')).map(menu =>
        menu.getAttribute('aria-label')!,
      );
    /** Opens the menu with this name and gives its items as their text, where they lead and whether they are where the user is. */
    const openMenu = (fixture: ComponentFixture<MapperDetailComponent>, label: string): (string | null)[][] => {
      fixture.nativeElement.querySelector(`[data-cy="path-menu"][aria-label="${label}"]`).click();
      fixture.detectChanges();
      return Array.from<HTMLAnchorElement>(document.querySelectorAll(`[data-cy="path-menu-items"][aria-label="${label}"] a`)).map(item => [
        item.textContent!.trim(),
        item.getAttribute('href'),
        item.getAttribute('aria-current'),
      ]);
    };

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

    it('lists every Mapper from the Mappers, by name as their overview, this one marked', () => {
      mapperServiceMock.find.mockReturnValue(of(mapping(2, 'Order to JSON')));
      const fixture = editor('/mappers/2');

      expect(menus(fixture)).toEqual(['Mappers']);
      expect(openMenu(fixture, 'Mappers')).toEqual([
        ['archive', '/mappers/4', null],
        ['Order to JSON', '/mappers/2', 'page'],
        ['Split lines', '/mappers/9', null],
      ]);
      expect(mapperServiceMock.query.mock.calls[0][0].get(HANDLES_OWN_ERRORS)).toBe(true);
    });

    it('lists every Mapper from a new Mapper, none marked', () => {
      const fixture = editor('/mappers/new');

      expect(openMenu(fixture, 'Mappers').map(([, , current]) => current)).toEqual([null, null, null]);
    });

    it('lists the Integrations, the Flows of the Integration and the Steps of the Flow it was opened from', () => {
      const fixture = editor('/mappers/new?flow=7');
      const integrations = jest.spyOn(TestBed.inject(IntegrationService), 'query');
      const flows = jest.spyOn(TestBed.inject(FlowService), 'getFlowByIntegrationId');
      const flow = jest.spyOn(TestBed.inject(FlowService), 'find');

      expect(menus(fixture)).toEqual(['Integrations', 'Flows of Order process', 'Steps of Orders']);
      openMenu(fixture, 'Integrations');
      openMenu(fixture, 'Flows of Order process');
      openMenu(fixture, 'Steps of Orders');
      expect(integrations).toHaveBeenCalledTimes(1);
      expect(flows).toHaveBeenCalledWith(3, expect.anything(), expect.anything());
      expect(flow).toHaveBeenCalledWith(7, expect.anything());
      expect(mapperServiceMock.query).not.toHaveBeenCalled();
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
