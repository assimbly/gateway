import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { serverApiUrl } from 'app/config';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { IHandlerFlow, IScript } from './script.model';

// The Script rules are refused as the Mapper rules are, so their messages are read the same way.
export { mapperErrorMessage as scriptErrorMessage } from 'app/entities/mapper/mapper.service';

const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

@Injectable({ providedIn: 'root' })
export class ScriptService {
  private readonly http = inject(HttpClient);
  private readonly resourceUrl = `${serverApiUrl}api/scripts`;

  query(context?: HttpContext): Observable<IScript[]> {
    return this.http.get<IScript[]>(this.resourceUrl, { context });
  }

  find(id: number): Observable<IScript> {
    return this.http.get<IScript>(`${this.resourceUrl}/${id}`);
  }

  create(script: IScript): Observable<IScript> {
    return this.http.post<IScript>(this.resourceUrl, script, { context: OWN_ERRORS });
  }

  update(id: number, script: IScript): Observable<IScript> {
    return this.http.put<IScript>(`${this.resourceUrl}/${id}`, script, { context: OWN_ERRORS });
  }

  delete(id: number): Observable<unknown> {
    return this.http.delete(`${this.resourceUrl}/${id}`, { context: OWN_ERRORS });
  }

  /** The Flows with a Step that uses this Script. */
  handlerFlows(id: number): Observable<IHandlerFlow[]> {
    return this.http.get<IHandlerFlow[]>(`${this.resourceUrl}/${id}/flows`);
  }
}
