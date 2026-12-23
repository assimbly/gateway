import { apiRoute } from './api/api.route';
import { brokerRoute } from './broker/broker.route';
import { certificateRoute } from './certificate/certificate.route';
import { connectionRoute } from './connection/connection.route';
import { environmentVariablesRoute } from './environment-variables/environment-variables.route';
import flowRoute from './flow/flow.route';
import { integrationRoute } from './integration/integration.route';
import { mapperRoute } from './mapper/mapper.route';
import { messageRoute } from './message/message.route';
import { queueRoute } from './queue/queue.route';
import { routeRoute } from './route/route.route';
import { topicRoute } from './topic/topic.route';

describe('Pages that change something', () => {
  const routes = [
    ...flowRoute,
    ...apiRoute,
    ...mapperRoute,
    ...routeRoute,
    ...messageRoute,
    ...connectionRoute,
    ...integrationRoute,
    ...environmentVariablesRoute,
    ...brokerRoute,
    ...queueRoute,
    ...topicRoute,
    ...certificateRoute,
  ];
  const editPages = routes.filter(route => /(^|[/-])(new|edit|editor)($|\/)/.test(route.path!)).map(route => [route.path, route] as const);

  it.each(editPages)('%s is for admins', (_path, route) => {
    expect(route.data?.['authorities']).toEqual(['ROLE_ADMIN']);
    expect(route.canActivate).toHaveLength(1);
  });

  it.each(['connection/all', 'broker/sender/message-sender'])('%s is for admins', path => {
    const route = routes.find(r => r.path === path);
    expect(route?.data?.['authorities']).toEqual(['ROLE_ADMIN']);
    expect(route?.canActivate).toHaveLength(1);
  });
});
