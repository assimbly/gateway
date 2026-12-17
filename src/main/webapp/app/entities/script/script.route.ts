import { Routes } from '@angular/router';

import { userRouteAccessService } from 'app/core/auth';

export const scriptRoute: Routes = [
  {
    path: 'scripts',
    title: 'Scripts',
    loadComponent: () => import('./script-list.component').then(m => m.ScriptListComponent),
    data: { authorities: ['ROLE_USER'] },
    canActivate: [userRouteAccessService],
  },
];
