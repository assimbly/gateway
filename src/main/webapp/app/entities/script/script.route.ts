import { Routes } from '@angular/router';

import { userRouteAccessService } from 'app/core/auth';
import type { ScriptDetailComponent } from './script-detail.component';

export const scriptRoute: Routes = [
  {
    path: 'scripts',
    title: 'Scripts',
    loadComponent: () => import('./script-list.component').then(m => m.ScriptListComponent),
    data: { authorities: ['ROLE_USER'] },
    canActivate: [userRouteAccessService],
  },
  {
    path: 'scripts/:id',
    title: 'Script editor',
    loadComponent: () => import('./script-detail.component').then(m => m.ScriptDetailComponent),
    data: { authorities: ['ROLE_ADMIN'] },
    canActivate: [userRouteAccessService],
    canDeactivate: [(component: ScriptDetailComponent) => component.canDeactivate()],
  },
];
