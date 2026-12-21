import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';

import { of } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AlertService } from 'app/core/util/alert.service';
import { FlowService } from 'app/entities/flow/flow.service';
import { SendTemplateService } from 'app/shared/send/send-template.service';

import { ApiSendComponent } from './api-send.component';
import { IApi, IApiOperation } from './api.model';
import { ApiService } from './api.service';
import { HandlerFlowsService } from './handler-flows.service';

describe('APIs → Send', () => {
  const operation = (id: number, method: string, fullPath: string): IApiOperation => ({
    id,
    method,
    path: '/',
    fullPath,
    handlerFlowId: id * 10,
    handlerFlowName: `${method} ${fullPath}`,
    parameters: [],
    declaredResponses: [],
  });
  const customers: IApi = {
    id: 5,
    name: 'Customers',
    basePath: '/customers',
    operations: [operation(8, 'GET', '/customers'), operation(9, 'POST', '/customers')],
  };
  const orders: IApi = { id: 6, name: 'Orders', basePath: '/orders', operations: [operation(11, 'GET', '/orders')] };

  let apiService: { query: jest.Mock; tryOperation: jest.Mock };

  function open(apis: IApi[], query: Record<string, string> = {}): ComponentFixture<ApiSendComponent> {
    apiService = {
      query: jest.fn(() => of(apis)),
      tryOperation: jest.fn(() => of({ status: 200, headers: {}, body: 'ok', durationMillis: 3, url: 'http://x' })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: ApiService, useValue: apiService },
        { provide: FlowService, useValue: {} },
        { provide: HandlerFlowsService, useValue: { state: () => of({ status: 'active', draft: false }) } },
        { provide: SendTemplateService, useValue: {} },
        { provide: AlertService, useValue: {} },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(ApiSendComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('starts on the API and the Operation it was opened for, and calls that Operation with Send', () => {
    const fixture = open([customers, orders], { apiId: '5', operationId: '9' });
    const component = fixture.componentInstance;

    expect(component.api()).toBe(customers);
    expect(component.operation()?.id).toBe(9);
    expect(component.openedFromApi()).toBe(true);
    expect(component.operationOptions().map(option => option.label)).toEqual(['GET /customers', 'POST /customers']);

    component.send();

    expect(apiService.tryOperation).toHaveBeenCalledWith(5, 9, expect.objectContaining({ headers: {} }));
  });

  it('lets the user choose when there are several APIs, and takes the first Operation of the chosen one', () => {
    const fixture = open([customers, orders]);
    const component = fixture.componentInstance;
    expect(component.api()).toBeUndefined();
    expect(fixture.nativeElement.querySelector('jhi-operation-try')).toBeNull();

    component.chooseApi(6);
    fixture.detectChanges();

    expect(component.operation()?.id).toBe(11);
    expect(fixture.nativeElement.querySelector('jhi-operation-try')).not.toBeNull();
    // Send is in the page's toolbar, as on the other Send pages.
    expect(fixture.nativeElement.querySelector('[data-cy="try-send"]')).toBeNull();
  });

  const pathOf = (fixture: ComponentFixture<ApiSendComponent>): string[][] =>
    Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[data-cy="editor-breadcrumb"] a')).map(link => [
      link.textContent!.trim(),
      link.getAttribute('href')!,
    ]);

  it('leads up to APIs, followed by the title Send', () => {
    const fixture = open([customers, orders]);

    expect(pathOf(fixture)).toEqual([['APIs', '/rest-apis']]);
    expect(fixture.nativeElement.querySelector('jhi-send-toolbar h1').textContent).toBe('Send');
  });

  it('leads up to the API it was opened from, also after the user chose another', () => {
    const fixture = open([customers, orders], { apiId: '5' });

    expect(pathOf(fixture)).toEqual([
      ['APIs', '/rest-apis'],
      ['Customers', '/rest-apis/5'],
    ]);

    fixture.componentInstance.chooseApi(6);
    fixture.detectChanges();

    expect(pathOf(fixture)).toEqual([
      ['APIs', '/rest-apis'],
      ['Customers', '/rest-apis/5'],
    ]);
  });

  it('chooses the only API there is, and says so when there is none', () => {
    expect(open([orders]).componentInstance.api()).toBe(orders);

    TestBed.resetTestingModule();
    const fixture = open([]);
    expect(fixture.nativeElement.querySelector('[data-cy="send-no-apis"]').textContent).toContain('There are no APIs to call yet.');
  });
});
