import { Routes } from '@angular/router';
import { userRouteAccessService } from 'app/core/auth';
// A type-only import, so the canvas stays out of this chunk
import type { IntegrationCanvasComponent } from './integration-canvas.component';

/** Leaving the canvas with Flows moved but not saved asks first, as the editors do. */
const canLeaveCanvas = (component: IntegrationCanvasComponent): Promise<boolean> => component.canDeactivate();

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
    title: 'Integration',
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
