import { Routes } from '@angular/router';

import { userRouteAccessService } from 'app/core/auth';

export const stepRoute: Routes = [
  {
    path: 'steps',
    title: 'Steps',
    loadComponent: () => import('./step-catalog.component').then(m => m.StepCatalogComponent),
    data: { authorities: ['ROLE_USER'] },
    canActivate: [userRouteAccessService],
  },
];
