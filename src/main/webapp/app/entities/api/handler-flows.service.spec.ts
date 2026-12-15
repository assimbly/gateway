import { HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom, of } from 'rxjs';

import { FlowService } from 'app/entities/flow/flow.service';
import { IFlow } from 'app/shared/model/flow.model';
import { IApi, IApiOperation } from './api.model';
import { HandlerFlowsService } from './handler-flows.service';

describe('Handler Flows of an API', () => {
  it.each([
    ['', true],
    ['out', false],
  ])('marks a Handler Flow with an empty required path as a Draft: "%s"', async (uri, draft) => {
    const steps = [
      { id: 1, stepType: 'SOURCE', componentType: 'rest' },
      { id: 2, stepType: 'ACTION', componentType: 'file', uri },
      { id: 3, stepType: 'SINK', componentType: 'setmessage', options: 'status=200' },
    ];
    const directoryName = { kind: 'path', displayName: 'Directory Name', required: true };
    const schema = { component: { syntax: 'file:directoryName' }, properties: { directoryName } };
    TestBed.configureTestingModule({
      providers: [
        {
          provide: FlowService,
          useValue: {
            getFlowStatus: () => of(new HttpResponse({ body: 'stopped' })),
            find: (id: number) => of(new HttpResponse({ body: { id, editorType: 'visual', steps } as IFlow })),
            getComponentOptions: (component: string) => of(new HttpResponse({ body: component === 'file' ? schema : {} })),
          },
        },
      ],
    });
    const operation = { method: 'POST', path: '/orders', handlerFlowId: 7, declaredResponses: [] } as unknown as IApiOperation;

    const state = await lastValueFrom(TestBed.inject(HandlerFlowsService).state({} as IApi, operation));

    expect(state).toEqual({ status: 'inactive', draft });
  });
});
