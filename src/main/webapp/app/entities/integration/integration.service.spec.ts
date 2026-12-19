import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';

import { StepType } from 'app/shared/model/step.model';

import { roleFlow } from 'app/entities/flow/templates/role-flow';

import { IntegrationService } from './integration.service';
import { ChangedFlow } from './integration-save';

describe('Integration service', () => {
  let service: IntegrationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(IntegrationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('puts where the Flows stand on the canvas and the changed Flows in one request, and says itself why that failed', () => {
    let saved = false;
    const changed: ChangedFlow = {
      id: 14,
      draft: false,
      steps: [{ key: 'sink', step: { stepType: StepType.SINK, componentType: 'flowlink' } }],
      deletedStepIds: [],
      links: [],
    };
    service.saveCanvas(3, [{ id: 12, x: 400, y: 160 }], [changed]).subscribe(() => (saved = true));

    const request = http.expectOne('api/integrations/3/canvas');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toStrictEqual({ flows: [{ id: 12, x: 400, y: 160 }], changedFlows: [changed] });
    expect(request.request.context.get(HANDLES_OWN_ERRORS)).toBe(true);
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(saved).toBe(true);
  });

  it('puts the Systems with the canvas when given, as the complete wanted state', () => {
    const systems = [{ id: 5, systemId: 2, x: 1200, y: 0, lines: [{ flowId: 12, direction: 'TO_FLOW' as const }] }];
    service.saveCanvas(3, [], [], systems).subscribe();

    const request = http.expectOne('api/integrations/3/canvas');
    expect(request.request.body).toStrictEqual({ flows: [], changedFlows: [], systems });
    request.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('puts the roles with the canvas when there are any', () => {
    service.saveCanvas(3, [], [], undefined, [{ id: 12, type: 'sink' }]).subscribe();

    const request = http.expectOne('api/integrations/3/canvas');
    expect(request.request.body).toStrictEqual({ flows: [], changedFlows: [], roles: [{ id: 12, type: 'sink' }] });
    request.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('puts the deleted Flows with the canvas when there are any', () => {
    service.saveCanvas(3, [], [], undefined, [], [12, 13]).subscribe();

    const request = http.expectOne('api/integrations/3/canvas');
    expect(request.request.body).toStrictEqual({ flows: [], changedFlows: [], deletedFlows: [12, 13] });
    request.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('posts a new Flow to its Integration, returns it as created, and says itself why that failed', () => {
    const newFlow = roleFlow({ name: 'Deliver orders', role: 'sink', position: { x: 400, y: 160 } });
    let created: unknown;
    service.createFlow(3, newFlow).subscribe(flow => (created = flow));

    const request = http.expectOne('api/integrations/3/flows');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBe(newFlow);
    expect(request.request.context.get(HANDLES_OWN_ERRORS)).toBe(true);
    request.flush({ id: 21, name: 'Deliver orders', type: 'sink' }, { status: 201, statusText: 'Created' });
    expect(created).toEqual({ id: 21, name: 'Deliver orders', type: 'sink' });
  });

  it('creates an API on a canvas, returns its Handler Flow and says itself why that failed', () => {
    const newApi = { name: 'Order intake', basePath: '/order-intake', x: 400, y: 160 };
    let created: unknown;
    service.createApi(3, newApi).subscribe(flow => (created = flow));

    const request = http.expectOne('api/integrations/3/apis');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBe(newApi);
    expect(request.request.context.get(HANDLES_OWN_ERRORS)).toBe(true);
    request.flush({ id: 22, name: 'post-order-intake', type: 'source' }, { status: 201, statusText: 'Created' });
    expect(created).toEqual({ id: 22, name: 'post-order-intake', type: 'source' });
  });

  it('deletes an Integration, with its Flows only when asked', () => {
    service.delete(3).subscribe();
    service.delete(4, true).subscribe();

    const requests = http.match(() => true);
    expect(requests.map(({ request }) => [request.method, request.urlWithParams])).toEqual([
      ['DELETE', 'api/integrations/3'],
      ['DELETE', 'api/integrations/4?withFlows=true'],
    ]);
    requests.forEach(request => request.flush(null));
  });

  it('lists, creates, updates and deletes Systems, and says itself why that failed', () => {
    service.querySystems().subscribe();
    service.createSystem({ name: 'SAP' }).subscribe();
    service.updateSystem({ id: 2, name: 'SAP S/4' }).subscribe();
    service.deleteSystem(2).subscribe();

    const requests = http.match(() => true);
    expect(requests.map(({ request }) => [request.method, request.url, request.body])).toEqual([
      ['GET', 'api/systems', null],
      ['POST', 'api/systems', { name: 'SAP' }],
      ['PUT', 'api/systems/2', { id: 2, name: 'SAP S/4' }],
      ['DELETE', 'api/systems/2', null],
    ]);
    expect(requests.every(({ request }) => request.context.get(HANDLES_OWN_ERRORS))).toBe(true);
    requests.forEach(request => request.flush(null));
  });

  it("reads the Systems on an Integration's canvas", () => {
    const placement = {
      id: 5,
      systemId: 2,
      name: 'SAP',
      description: null,
      x: null,
      y: null,
      lines: [{ id: 9, flowId: 12, direction: 'TO_FLOW' }],
    };
    let read: unknown;
    service.findSystems(3).subscribe(placements => (read = placements));

    const request = http.expectOne('api/integrations/3/systems');
    expect(request.request.method).toBe('GET');
    request.flush([placement]);
    expect(read).toEqual([placement]);
  });
});
