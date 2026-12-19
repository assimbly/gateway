import { HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { Params } from '@angular/router';
import { Observable, catchError, map, of, switchMap } from 'rxjs';

import { IntegrationService } from 'app/entities/integration/integration.service';
import { EditorPathPart } from 'app/shared/editor';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';

import { editorParam } from './designer/flow-graph';
import { FlowService } from './flow.service';

/** The Flow an API or a Mapper was opened from: the `flow` query parameter, which a link from a Flow or the canvas adds. */
export function flowParam(params: Params): number | undefined {
  const id = Number(params['flow']);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

/** Integrations / <Integration>, its canvas opened in the view `queryParams` names. */
export function integrationPath(integration: IIntegration, queryParams?: Params): EditorPathPart[] {
  return [
    { label: 'Integrations', link: '/integrations' },
    { label: integration.name ?? '', link: ['/integrations', integration.id], queryParams },
  ];
}

/** Integrations / <Integration> / <Flow>, as far as it is known; a Flow shows only after its Integration. */
export function flowPath(integration?: IIntegration, flow?: IFlow): EditorPathPart[] {
  if (!integration?.name) {
    return [{ label: 'Integrations', link: '/integrations' }];
  }
  const path = integrationPath(integration);
  if (flow?.id) {
    path.push({ label: flow.name ?? '', link: ['/flow/editor', flow.id], queryParams: flowEditorQuery(flow) });
  }
  return path;
}

/** The query parameters of a link to `/flow/editor/<id>` that opens the Flow in its own editor. */
export function flowEditorQuery(flow: IFlow): Params {
  return { mode: 'edit', editor: editorParam(flow.editorType), id: flow.id };
}

/**
 * Reads what the path of an editor below a Flow names: the Flow `flowId` and its Integration, or else the Integration
 * `integrationId`. What can't be read, such as a deleted Flow, is left out: the path never keeps the editor from opening.
 * Call it where `inject` works.
 */
export function flowPathReader(): (flowId?: number, integrationId?: number) => Observable<{ integration?: IIntegration; flow?: IFlow }> {
  const flows = inject(FlowService);
  const integrations = inject(IntegrationService);
  const body = <T>(read: Observable<HttpResponse<T>>): Observable<T | undefined> =>
    read.pipe(
      map(response => response.body ?? undefined),
      catchError(() => of(undefined)),
    );
  return (flowId, integrationId) =>
    (flowId ? body(flows.find(flowId)) : of(undefined)).pipe(
      switchMap(flow => {
        const id = flow?.integrationId ?? integrationId;
        return (id ? body(integrations.find(id)) : of(undefined)).pipe(map(integration => ({ integration, flow })));
      }),
    );
}
