import { CanDeactivateFn, Routes } from '@angular/router';
import { userRouteAccessService } from 'app/core/auth';
// A type-only import, so the canvas stays out of this chunk
import type { IntegrationCanvasComponent } from './integration-canvas.component';

/**
 * Whether `url` opens an editor the canvas leads to: a Flow's, an API's (a new one too), a Mapper's or a Script's, but
 * not their lists, the API import or the API sender. The query and fragment don't count.
 */
export function opensAnEditor(url: string): boolean {
  const path = url.split('#')[0].split('?')[0];
  const [first, second, ...rest] = path.split('/').filter(segment => segment !== '');
  switch (first) {
    case 'flow':
      return second === 'editor';
    case 'rest-apis':
      return second !== undefined && second !== 'import' && second !== 'send' && rest.length === 0;
    case 'mappers':
    case 'scripts':
      return second !== undefined && rest.length === 0;
    default:
      return false;
  }
}

/** Leaving the canvas with changes not saved asks first, as the editors do; opening an editor from it saves first. */
const canLeaveCanvas: CanDeactivateFn<IntegrationCanvasComponent> = (component, _route, _state, next) => component.canDeactivate(next.url);

export const integrationRoute: Routes = [
  {
    path: 'integrations',
    title: 'Integrations',
    loadComponent: () => import('./integration-overview.component').then(m => m.IntegrationOverviewComponent),
    data: {
      authorities: ['ROLE_USER'],
    },
    canActivate: [userRouteAccessService],
  },
  {
    path: 'integrations/:id',
    title: 'Integration editor',
    loadComponent: () => import('./integration-canvas.component').then(m => m.IntegrationCanvasComponent),
    data: {
      authorities: ['ROLE_USER'],
    },
    canActivate: [userRouteAccessService],
    canDeactivate: [canLeaveCanvas],
  },
  {
    path: 'gateway-settings',
    title: 'Gateway settings',
    loadComponent: () => import('./gateway-settings.component').then(m => m.GatewaySettingsComponent),
    data: {
      authorities: ['ROLE_ADMIN'],
    },
    canActivate: [userRouteAccessService],
  },
];
