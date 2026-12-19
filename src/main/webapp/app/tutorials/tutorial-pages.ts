import { Location } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Params, Router, UrlTree } from '@angular/router';

import { Observable, catchError, map, of } from 'rxjs';

import { HANDLES_OWN_ERRORS } from 'app/core/interceptor/error-handler.interceptor';
import { ApiService } from 'app/entities/api/api.service';
import { editorParam } from 'app/entities/flow/designer/flow-graph';
import { FlowService } from 'app/entities/flow/flow.service';
import { IntegrationService } from 'app/entities/integration/integration.service';

/** A Flow, API or Integration the user hasn't made yet is an answer, not an error to show. */
const QUIET = new HttpContext().set(HANDLES_OWN_ERRORS, true);

/** The kinds of page a tutorial names by what the user called it. */
const NAMED_KINDS = ['flow', 'api', 'integration'];

/** The routes the tutorials send the user to, by the name the user knows them by. */
const ROUTE_NAMES: Record<string, string> = {
  '/integrations': 'Integrations',
  '/flow': 'Flows',
  '/rest-apis': 'APIs',
  '/rest-apis/new': 'new API',
  '/mappers': 'Mappers',
  '/scripts': 'Scripts',
  '/broker': 'Broker',
  '/queue': 'Queues',
};

/**
 * The page a Show me button points into, as the tutorial names it after its selector, in
 * `<!-- show: selector @ page -->`:
 *
 * - `/queue`: a route, as it is
 * - `flow:<name>`: the editor of the Flow with this name; `flow:<name>:test` opens it in Test
 * - `api:<name>`: the editor of the API with this name; `api:<name>:test` opens it in Test
 * - `integration:<name>`: the canvas of the Integration with this name; `integration:<name>:test` opens it in Test, and
 *   `integration:<name>:stats` on Test's Stats tab
 */
@Service()
export class TutorialPages {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly flowService = inject(FlowService);
  private readonly apiService = inject(ApiService);
  private readonly integrationService = inject(IntegrationService);

  /** Where the page is, or undefined when the tutorial's Flow, API or Integration isn't there (yet). */
  url(page: string): Observable<UrlTree | undefined> {
    if (page.startsWith('/')) {
      return of(this.router.parseUrl(page));
    }
    const [kind, name = '', view] = page.split(':');
    if (kind === 'flow') {
      return this.flowService.findByName(name, QUIET, true).pipe(
        map(response => response.body),
        map(flow =>
          flow?.id === undefined
            ? undefined
            : this.router.createUrlTree(['/flow/editor', flow.id], {
                queryParams: { mode: 'edit', editor: editorParam(flow.editorType), id: flow.id, ...(view === 'test' ? { view } : {}) },
              }),
        ),
        catchError(() => of(undefined)),
      );
    }
    if (kind === 'api') {
      return this.apiService.query(QUIET).pipe(
        map(apis => apis.find(api => api.name?.toLowerCase() === name.toLowerCase())),
        map(api =>
          api?.id === undefined
            ? undefined
            : this.router.createUrlTree(['/rest-apis', api.id], { queryParams: view === 'test' ? { view } : {} }),
        ),
        catchError(() => of(undefined)),
      );
    }
    if (kind === 'integration') {
      return this.integrationService.query(undefined, QUIET).pipe(
        map(response => (response.body ?? []).find(integration => integration.name?.toLowerCase() === name.toLowerCase())),
        map(integration =>
          integration?.id === undefined
            ? undefined
            : this.router.createUrlTree(['/integrations', integration.id], { queryParams: integrationQuery(view) }),
        ),
        catchError(() => of(undefined)),
      );
    }
    return of(undefined);
  }

  /**
   * Whether the user is on that page already, whatever its query, such as the Design or Test view of an editor. The
   * address bar says so, not the router: an editor that saved a new Flow puts the Flow's id in the address itself.
   */
  isCurrent(url: UrlTree): boolean {
    return pathOf(this.router.parseUrl(this.location.path())) === pathOf(url);
  }
}

/**
 * What the user calls a page: the name of its Flow, API or Integration, as in `flow:TestFlow:test`, or of a route the
 * tutorials use. Undefined for a page without a name.
 */
export function pageName(page: string): string | undefined {
  if (page.startsWith('/')) {
    return ROUTE_NAMES[page];
  }
  const [kind, name] = page.split(':');
  return NAMED_KINDS.includes(kind) && name ? name : undefined;
}

function pathOf(url: UrlTree): string {
  return '/' + (url.root.children['primary']?.segments.map(segment => segment.path).join('/') ?? '');
}

/** The canvas's Test, and its Stats tab, as the canvas reads them from its query. */
function integrationQuery(view: string | undefined): Params {
  return view === 'stats' ? { view: 'test', tab: 'stats' } : view === 'test' ? { view } : {};
}
