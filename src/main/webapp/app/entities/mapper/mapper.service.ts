import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { PreviewRequest, PreviewResponse } from '@assimbly/mapper-core';

import { serverApiUrl } from 'app/config';
import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { IDataMapping } from './mapper.model';

const OWN_ERRORS = new HttpContext().set(HANDLES_OWN_ERRORS, true);

@Injectable({ providedIn: 'root' })
export class MapperService {
  private readonly http = inject(HttpClient);
  private readonly resourceUrl = `${serverApiUrl}api/mappers`;
  private readonly previewUrl = `${serverApiUrl}api/mapper/preview`;

  query(context?: HttpContext): Observable<IDataMapping[]> {
    return this.http.get<IDataMapping[]>(this.resourceUrl, { context });
  }

  find(id: number): Observable<IDataMapping> {
    return this.http.get<IDataMapping>(`${this.resourceUrl}/${id}`);
  }

  create(mapping: IDataMapping): Observable<IDataMapping> {
    return this.http.post<IDataMapping>(this.resourceUrl, mapping, { context: OWN_ERRORS });
  }

  update(id: number, mapping: IDataMapping): Observable<IDataMapping> {
    return this.http.put<IDataMapping>(`${this.resourceUrl}/${id}`, mapping, { context: OWN_ERRORS });
  }

  delete(id: number): Observable<unknown> {
    return this.http.delete(`${this.resourceUrl}/${id}`, { context: OWN_ERRORS });
  }

  exportScript(id: number): Observable<{ text: string; fileName: string }> {
    return this.http.get(`${this.resourceUrl}/${id}/script`, { observe: 'response', responseType: 'text', context: OWN_ERRORS }).pipe(
      map(response => {
        const disposition = response.headers.get('content-disposition') ?? '';
        const match = /filename="?([^"]+)"?/i.exec(disposition);
        return { text: response.body ?? '', fileName: match?.[1] ?? `mapping-${id}.ds` };
      }),
    );
  }

  preview(request: PreviewRequest): Observable<PreviewResponse> {
    return this.http.post<PreviewResponse>(this.previewUrl, request, { context: OWN_ERRORS });
  }
}

export function mapperErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (typeof error.error === 'string' && error.error.trim()) {
      return error.error.trim();
    }
    if (error.error && typeof error.error === 'object') {
      const detail = (error.error as { detail?: string; message?: string; title?: string }).detail;
      const message = (error.error as { message?: string }).message;
      const title = (error.error as { title?: string }).title;
      return detail ?? message ?? title ?? error.message;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : 'An unexpected error occurred.';
}
