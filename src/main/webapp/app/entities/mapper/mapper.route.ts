import { Routes } from '@angular/router';

import { userRouteAccessService } from 'app/core/auth';
import type { MapperDetailComponent } from './mapper-detail.component';

/** The Mapper pages live under /mappers so /api/mapper/* remains reserved for the Gateway REST API. */
export const mapperRoute: Routes = [
  {
    path: 'mappers',
    title: 'Mapper',
    loadComponent: () => import('./mapper-list.component').then(m => m.MapperListComponent),
    data: { authorities: ['ROLE_USER'] },
    canActivate: [userRouteAccessService],
  },
  {
    path: 'mappers/:id',
    title: 'Data Mapper',
    loadComponent: () => import('./mapper-detail.component').then(m => m.MapperDetailComponent),
    data: { authorities: ['ROLE_ADMIN'] },
    canActivate: [userRouteAccessService],
    canDeactivate: [(component: MapperDetailComponent) => component.canDeactivate()],
  },
];
