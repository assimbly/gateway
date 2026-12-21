import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext, HttpResponse, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';

import { serverApiUrl } from 'app/config';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';

import { NewFlow } from 'app/entities/flow/templates/role-flow';
import { createRequestOption } from 'app/shared/util/request-util';
import { EditorType, IFlow } from 'app/shared/model/flow.model';
import { IGatewaySettings, IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import type { IntegrationAction } from './integration-actions';
import { ChangedFlow, PlacementToSave } from './integration-save';

export interface IntegrationFlowRuntime {
  flow: IFlow;
  status: string;
  alerts: number;
}

export interface IntegrationRuntime {
  integrationId: number;
  flows: IntegrationFlowRuntime[];
}

export interface IntegrationActionFlowOutcome {
  id: number;
  name?: string;
  editorType?: EditorType;
}

export interface IntegrationActionFailedFlow extends IntegrationActionFlowOutcome {
  reason: string;
}

export interface IntegrationActionResult {
  done: IntegrationActionFlowOutcome[];
  failed: IntegrationActionFailedFlow[];
  skipped: IntegrationActionFlowOutcome[];
}

type EntityResponseType = HttpResponse<IIntegration>;
type EntityArrayResponseType = HttpResponse<IIntegration[]>;

/** The Gateway settings page, the Integration canvas and the System dialogs say themselves why loading or saving failed. */
const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

@Injectable({ providedIn: 'root' })
export class IntegrationService {
  protected http = inject(HttpClient);

  public resourceUrl = `${serverApiUrl}api/integrations`;
  public environmentUrl = `${serverApiUrl}api/environment`;
  public integrationUrl = `${serverApiUrl}api/integration`;
  public gatewaySettingsUrl = `${serverApiUrl}api/gateway-settings`;
  public systemsUrl = `${serverApiUrl}api/systems`;

  getGatewaySettings(): Observable<IGatewaySettings> {
    return this.http.get<IGatewaySettings>(this.gatewaySettingsUrl, { context: OWN_ERRORS });
  }

  /** Writes the settings to every Integration of the Gateway. */
  saveGatewaySettings(settings: IGatewaySettings): Observable<IGatewaySettings> {
    return this.http.put<IGatewaySettings>(this.gatewaySettingsUrl, settings, { context: OWN_ERRORS });
  }

  create(integration: IIntegration): Observable<EntityResponseType> {
    return this.http.post<IIntegration>(this.resourceUrl, integration, { observe: 'response' });
  }

  update(integration: IIntegration): Observable<EntityResponseType> {
    return this.http.put<IIntegration>(this.resourceUrl, integration, { observe: 'response' });
  }

  find(id: number): Observable<EntityResponseType> {
    return this.http.get<IIntegration>(`${this.resourceUrl}/${id}`, { observe: 'response' });
  }

  query(req?: any, context?: HttpContext): Observable<EntityArrayResponseType> {
    const options = createRequestOption(req);
    return this.http.get<IIntegration[]>(this.resourceUrl, { params: options, observe: 'response', context });
  }

  /** Live runtime summary (Flow statuses and alert counts) for every Integration in one request. */
  getAllRuntimes(): Observable<IntegrationRuntime[]> {
    return this.http.get<IntegrationRuntime[]>(`${this.resourceUrl}/runtime`, { context: OWN_ERRORS });
  }

  /** Live runtime summary (Flow statuses and alert counts) for one Integration in one request. */
  getRuntime(id: number): Observable<IntegrationRuntime> {
    return this.http.get<IntegrationRuntime>(`${this.resourceUrl}/${id}/runtime`, { context: OWN_ERRORS });
  }

  /** Executes start, stop, pause, resume or restart across an Integration's Flows in channel dependency order. */
  runAction(id: number, action: IntegrationAction, draftFlowIds: number[] = []): Observable<IntegrationActionResult> {
    return this.http.post<IntegrationActionResult>(`${this.resourceUrl}/${id}/${action}`, { draftFlowIds }, { context: OWN_ERRORS });
  }

  /**
   * Stores where the Flows of an Integration stand on its canvas and the Flows the canvas changed, which may belong to
   * other Integrations: all of it, or nothing when one part can't be stored. Without `systems` the Systems on the
   * canvas stay as they are; with it they become exactly those. The Flows of this Integration in `deletedFlows` are
   * deleted, after the changed Flows are stored.
   */
  saveCanvas(
    id: number,
    flows: { id: number; x: number; y: number }[],
    changedFlows: ChangedFlow[],
    systems?: PlacementToSave[],
    deletedFlows: number[] = [],
  ): Observable<void> {
    const body = {
      flows,
      changedFlows,
      ...(systems ? { systems } : {}),
      ...(deletedFlows.length ? { deletedFlows } : {}),
    };
    return this.http.put<void>(`${this.resourceUrl}/${id}/canvas`, body, { context: OWN_ERRORS });
  }

  /**
   * Creates a Flow on an Integration's canvas at once, with the Steps it starts with (role-flow.ts), and returns it with
   * its id and Steps. Refused, creating nothing, when the name is taken or a Step or Link breaks a rule.
   */
  createFlow(integrationId: number, newFlow: NewFlow): Observable<IFlow> {
    return this.http.post<IFlow>(`${this.resourceUrl}/${integrationId}/flows`, newFlow, { context: OWN_ERRORS });
  }

  /**
   * Creates an API in an Integration with one Operation, POST /, and returns that Operation's Handler Flow, which stands
   * for the API on the canvas. Refused, creating nothing, when the name or base path is taken or breaks a rule.
   */
  createApi(integrationId: number, newApi: { name: string; basePath: string; x?: number; y?: number }): Observable<IFlow> {
    return this.http.post<IFlow>(`${this.resourceUrl}/${integrationId}/apis`, newApi, { context: OWN_ERRORS });
  }

  /** The Systems on an Integration's canvas, each with where it stands and its lines to Flows. */
  findSystems(id: number): Observable<ISystemPlacement[]> {
    return this.http.get<ISystemPlacement[]>(`${this.resourceUrl}/${id}/systems`);
  }

  /** Every System of the Gateway by name, each with the Integrations it is placed on. */
  querySystems(): Observable<ISystem[]> {
    return this.http.get<ISystem[]>(this.systemsUrl, { context: OWN_ERRORS });
  }

  createSystem(system: ISystem): Observable<ISystem> {
    return this.http.post<ISystem>(this.systemsUrl, system, { context: OWN_ERRORS });
  }

  updateSystem(system: ISystem): Observable<ISystem> {
    return this.http.put<ISystem>(`${this.systemsUrl}/${system.id}`, system, { context: OWN_ERRORS });
  }

  /** Refused while the System is on any Integration's canvas. */
  deleteSystem(id: number): Observable<void> {
    return this.http.delete<void>(`${this.systemsUrl}/${id}`, { context: OWN_ERRORS });
  }

  /** With withFlows, its Flows and APIs go with it; refused while one of them is running or paused. */
  delete(id: number, withFlows = false): Observable<HttpResponse<any>> {
    const params: Record<string, boolean> = withFlows ? { withFlows } : {};
    return this.http.delete<any>(`${this.resourceUrl}/${id}`, { params, observe: 'response' });
  }

  start(id: number): Observable<HttpResponse<string>> {
    return this.http.get(`${this.integrationUrl}/start`, { observe: 'response', responseType: 'text' });
  }

  stop(id: number): Observable<HttpResponse<string>> {
    return this.http.get(`${this.integrationUrl}/stop`, { observe: 'response', responseType: 'text' });
  }

  /** Imports the complete configuration (DIL XML) of an integration: POST api/environment/{integrationId}. */
  setIntegrationConfiguration(integrationId: number, configuration: string): Observable<any> {
    const options = {
      headers: new HttpHeaders({ observe: 'response', 'Content-Type': 'application/xml', Accept: 'application/json' }),
      // the import dialog says why the Gateway refused the file, next to the file
      context: new HttpContext().set(HANDLES_OWN_ERRORS, true),
    };
    return this.http.post(`${this.environmentUrl}/${integrationId}`, configuration, options);
  }

  updateBackupFrequency(frequency: string, url: string): Observable<any> {
    const options = {
      headers: new HttpHeaders({ observe: 'response', 'Content-Type': 'application/xml', Accept: 'application/json' }),
    };
    return this.http.post(`${this.resourceUrl}/$updatebackup/${frequency}`, url, options);
  }

  addCollector(collectorid: number | string, collection: unknown) {
    const options = {
      headers: new HttpHeaders({ observe: 'response', 'Content-Type': 'application/json', Accept: 'application/json' }),
    };
    return this.http.post(`${this.integrationUrl}/collector/${collectorid}/add`, collection, options);
  }

  removeCollector(collectorid: number | string) {
    return this.http.delete(`${this.integrationUrl}/collector/${collectorid}/remove`, { responseType: 'text' });
  }
}
