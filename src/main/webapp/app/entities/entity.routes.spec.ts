import { apiRoute } from './api/api.route';
import { connectionRoute } from './connection/connection.route';
import { environmentVariablesRoute } from './environment-variables/environment-variables.route';
import flowRoute from './flow/flow.route';
import { integrationRoute } from './integration/integration.route';
import { mapperRoute } from './mapper/mapper.route';
import { messageRoute } from './message/message.route';
import { routeRoute } from './route/route.route';

describe('Pages that change a Flow or what belongs to it', () => {
  const routes = [
    ...flowRoute,
    ...apiRoute,
    ...mapperRoute,
    ...routeRoute,
    ...messageRoute,
    ...connectionRoute,
    ...integrationRoute,
    ...environmentVariablesRoute,
  ];
  const editPages = routes.filter(route => /(^|[/-])(new|edit|editor)($|\/)/.test(route.path!)).map(route => [route.path, route] as const);

  it.each(editPages)('%s is for admins', (_path, route) => {
    expect(route.data?.['authorities']).toEqual(['ROLE_ADMIN']);
    expect(route.canActivate).toHaveLength(1);
  });

  it('connection/all is for admins', () => {
    const route = connectionRoute.find(r => r.path === 'connection/all');
    expect(route?.data?.['authorities']).toEqual(['ROLE_ADMIN']);
    expect(route?.canActivate).toHaveLength(1);
  });
});
