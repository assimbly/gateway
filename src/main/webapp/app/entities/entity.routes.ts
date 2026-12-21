import { Routes } from '@angular/router';

import { apiRoute } from './api/api.route';
import { brokerRoute } from './broker/broker.route';
import { certificateRoute } from './certificate/certificate.route';
import { connectionRoute } from './connection/connection.route';
import { environmentVariablesRoute } from './environment-variables/environment-variables.route';
import flowRoute from './flow/flow.route';
import { importRoute } from './import/import.route';
import { integrationRoute } from './integration/integration.route';
import { mapperRoute } from './mapper/mapper.route';
import { messageRoute } from './message/message.route';
import { queueRoute } from './queue/queue.route';
import { routeRoute } from './route/route.route';
import { scriptRoute } from './script/script.route';
import { stepRoute } from './step/step.route';
import { topicRoute } from './topic/topic.route';

const routes: Routes = [
  {
    path: 'user-management',
    title: 'Users',
    loadChildren: () => import('./admin/user-management/user-management.routes'),
  },
  {
    path: 'authority',
    title: 'Authorities',
    loadChildren: () => import('./admin/authority/authority.routes'),
  },
  // Navbar Assimbly entities (orphaned after JHipster 9 standalone router migration)
  ...brokerRoute,
  ...certificateRoute,
  ...environmentVariablesRoute,
  ...integrationRoute,
  ...queueRoute,
  ...topicRoute,
  ...flowRoute,
  ...stepRoute,
  ...apiRoute,
  ...mapperRoute,
  ...scriptRoute,
  ...importRoute,
  ...connectionRoute,
  ...messageRoute,
  ...routeRoute,
  { path: 'topics', redirectTo: '/topic', pathMatch: 'full' },
  { path: 'queues', redirectTo: '/queue', pathMatch: 'full' },
  // jhipster-needle-add-entity-route - JHipster will add entity modules routes here
];

export default routes;
