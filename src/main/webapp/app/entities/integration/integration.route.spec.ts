import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, CanDeactivateFn, Router, RouterStateSnapshot, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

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
    ['/scripts/5', true],
    ['/scripts/new?language=groovy&flow=3', true],
    ['/rest-apis', false],
    ['/rest-apis?page=2', false],
    ['/rest-apis/import', false],
    ['/rest-apis/send', false],
    ['/mappers', false],
    ['/scripts', false],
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

  it("doesn't ask the canvas when only the query changes, as a switch to Test or its Stats tab does", async () => {
    @Component({ template: '' })
    class CanvasStub {
      canDeactivate = jest.fn().mockResolvedValue(true);
    }
    const canvasRoute = integrationRoute.find(route => route.path === 'integrations/:id')!;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'integrations/:id', component: CanvasStub, canDeactivate: canvasRoute.canDeactivate },
          { path: 'flows', component: CanvasStub },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    const canvas = await harness.navigateByUrl('/integrations/1', CanvasStub);

    await harness.navigateByUrl('/integrations/1?view=test&tab=stats');
    await TestBed.inject(Router).navigate([], { queryParams: { view: null, tab: null }, queryParamsHandling: 'merge' });
    expect([TestBed.inject(Router).url, canvas.canDeactivate.mock.calls]).toEqual(['/integrations/1', []]);

    await harness.navigateByUrl('/flows');
    expect(canvas.canDeactivate.mock.calls).toEqual([['/flows']]);
  });
});
