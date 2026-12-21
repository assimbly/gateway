import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom, of, throwError } from 'rxjs';

import { ApiService } from 'app/entities/api/api.service';
import { MapperService } from 'app/entities/mapper/mapper.service';
import { ScriptService } from 'app/entities/script/script.service';

import { ConnectionService } from '../../connection/connection.service';
import { IntegrationService } from '../../integration/integration.service';
import { MessageService } from '../../message/message.service';
import { RouteService } from '../../route/route.service';
import { StepService } from '../../step/step.service';
import { FlowService } from '../flow.service';

import { FlowEditorDataService } from './flow-editor-data.service';

describe('FlowEditorDataService', () => {
  const body = <T>(value: T) => of({ body: value });
  const flowService = {
    getWikiDocUrl: jest.fn(() => body('https://wiki')),
    getCamelDocUrl: jest.fn(() => body('https://camel')),
    getIntegrationName: jest.fn(() => body('default')),
    find: jest.fn((id: number) => body({ id, name: 'Orders' })),
    query: jest.fn(() => body([{ id: 7 }, { id: 8 }])),
  };
  const apiService = { handlerOf: jest.fn(() => of({ apiId: 1 })) };
  const scriptQuery = jest.fn<Observable<unknown[]>, []>();
  let service: FlowEditorDataService;

  beforeEach(() => {
    jest.clearAllMocks();
    scriptQuery.mockImplementation(() => of([{ id: 5, name: 'Shout', language: 'groovy' }]));
    TestBed.configureTestingModule({
      providers: [
        { provide: FlowService, useValue: flowService },
        { provide: ApiService, useValue: apiService },
        { provide: MessageService, useValue: { getAllMessages: () => body([{ id: 1 }]) } },
        { provide: RouteService, useValue: { getAllRoutes: () => body([]) } },
        { provide: ConnectionService, useValue: { getAllConnections: () => body([{ id: 2 }]) } },
        { provide: IntegrationService, useValue: { query: () => body([{ id: 3, name: 'default' }]) } },
        { provide: StepService, useValue: { query: () => body([{ id: 4 }]) } },
        { provide: MapperService, useValue: { query: () => of([{ id: 9, name: 'Order XML to JSON' }]) } },
        { provide: ScriptService, useValue: { query: scriptQuery } },
      ],
    });
    service = TestBed.inject(FlowEditorDataService);
  });

  it('loads the reference data and every Flow for a new Flow, which can call them too', async () => {
    const data = await firstValueFrom(service.load());

    expect(data.reference).toEqual({
      wikiDocUrl: 'https://wiki',
      camelDocUrl: 'https://camel',
      messages: [{ id: 1 }],
      routes: [],
      connections: [{ id: 2 }],
      integrations: [{ id: 3, name: 'default' }],
      allsteps: [{ id: 4 }],
      integrationName: 'default',
      mappers: [{ id: 9, name: 'Order XML to JSON' }],
      scripts: [{ id: 5, name: 'Shout', language: 'groovy' }],
    });
    expect(data.opened).toBeUndefined();
    expect(data.flows).toEqual([{ id: 7 }, { id: 8 }]);
    expect(flowService.find).not.toHaveBeenCalled();
    expect(apiService.handlerOf).not.toHaveBeenCalled();
  });

  it('loads a saved Flow with the Operation it handles and the Flows it can call', async () => {
    const data = await firstValueFrom(service.load(7));

    expect(flowService.find).toHaveBeenCalledWith(7);
    expect(apiService.handlerOf).toHaveBeenCalledWith(7);
    expect(data.reference.integrationName).toBe('default');
    expect(data.opened).toEqual({ flow: { id: 7, name: 'Orders' }, handler: { apiId: 1 } });
    expect(data.flows).toEqual([{ id: 7 }, { id: 8 }]);
  });

  it('opens the Flow with its Scripts unknown when they cannot be loaded', async () => {
    scriptQuery.mockImplementation(() => throwError(() => new Error('403')));

    const data = await firstValueFrom(service.load());

    expect(data.reference.scripts).toBeUndefined();
    expect(data.reference.mappers).toEqual([{ id: 9, name: 'Order XML to JSON' }]);
  });
});
