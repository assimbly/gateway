import { ActivatedRouteSnapshot, CanDeactivateFn, RouterStateSnapshot } from '@angular/router';

import type { IntegrationCanvasComponent } from './integration-canvas.component';
import { integrationRoute, opensAnEditor } from './integration.route';

describe('Integration routes', () => {
  it.each([
    ['/flow/editor', true],
    ['/flow/editor/3', true],
    ['/flow/editor/3?mode=edit&editor=flow&id=3&returnTo=%2Fintegrations%2F1', true],
    ['/flow/editor?mode=create&editor=script', true],
    ['/flow/editor/3/clone', true],
    ['/rest-apis/7?operationId=8', true],
    ['/rest-apis/new?name=Orders', true],
    ['/mappers/5', true],
    ['/mappers/5#top', true],
    ['/rest-apis', false],
    ['/rest-apis?page=2', false],
    ['/rest-apis/import', false],
    ['/rest-apis/send', false],
    ['/mappers', false],
    ['/flow', false],
    ['/flow/3/stats', false],
    ['/flows', false],
    ['/integrations', false],
    ['/integrations/2', false],
    ['/', false],
  ])('%s opens an editor: %s', (url, expected) => {
    expect(opensAnEditor(url)).toBe(expected);
  });

  it('tells the canvas where leaving it goes', async () => {
    const guard = integrationRoute.find(route => route.path === 'integrations/:id')!
      .canDeactivate![0] as CanDeactivateFn<IntegrationCanvasComponent>;
    const canDeactivate = jest.fn().mockResolvedValue(true);

    const allowed = await guard(
      { canDeactivate } as unknown as IntegrationCanvasComponent,
      {} as ActivatedRouteSnapshot,
      { url: '/integrations/1' } as RouterStateSnapshot,
      { url: '/flow/editor/3?mode=edit' } as RouterStateSnapshot,
    );

    expect([allowed, canDeactivate.mock.calls]).toEqual([true, [['/flow/editor/3?mode=edit']]]);
  });
});
