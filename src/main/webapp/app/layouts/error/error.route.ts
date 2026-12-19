import { Routes } from '@angular/router';

export const errorRoute: Routes = [
  {
    path: 'error',
    loadComponent: () => import('./error'),
    title: 'Error',
  },
  {
    path: 'accessdenied',
    loadComponent: () => import('./error'),
    data: {
      heading: "You don't have access to this page",
      errorMessage: 'This page is for administrators. Ask an administrator for the Admin role if you need it.',
    },
    title: 'Access denied',
  },
  {
    path: '404',
    loadComponent: () => import('./error'),
    data: {
      errorMessage: 'The page does not exist.',
    },
    title: 'Page not found',
  },
  {
    path: '**',
    redirectTo: '/404',
  },
];
