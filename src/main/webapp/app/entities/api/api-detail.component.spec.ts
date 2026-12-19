import { Location } from '@angular/common';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';

import { of, throwError } from 'rxjs';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { FlowService } from 'app/entities/flow/flow.service';
import { GatewayStageService } from 'app/entities/integration/gateway-stage.service';
import { IntegrationService } from 'app/entities/integration/integration.service';

import { ApiDetailComponent } from './api-detail.component';
import { IApi, IApiOperation, basePathOf } from './api.model';
import { ApiService } from './api.service';
import { HandlerFlowsService } from './handler-flows.service';
import { OperationPanelComponent } from './operation-panel.component';

// jsdom has no structuredClone, which the Operation panel copies its Operation with.
globalThis.structuredClone ??= <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('ApiDetailComponent', () => {
  function newApi(apiService: Partial<ApiService> = {}): ComponentFixture<ApiDetailComponent> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'new' })) } },
        { provide: ApiService, useValue: apiService },
        { provide: HandlerFlowsService, useValue: {} },
        { provide: FlowService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: GatewayStageService, useValue: { production: () => false } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    return TestBed.createComponent(ApiDetailComponent);
  }

  it('takes the place of /rest-apis/new once a new API is saved, so Back leaves the editor', async () => {
    const fixture = newApi({ create: jest.fn(() => of({ id: 9, name: 'Orders', basePath: '/orders' })) });
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture.detectChanges();
    await fixture.whenStable();

    fixture.componentInstance.form.controls.name.setValue('Orders');
    fixture.componentInstance.save();

    expect(navigate).toHaveBeenCalledWith(['/rest-apis', 9], { replaceUrl: true, queryParams: { flow: undefined } });
  });

  it('puts the cursor in the name of a new API', async () => {
    const fixture = newApi();
    document.body.appendChild(fixture.nativeElement);

    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.activeElement?.id).toBe('api-name');

    // Its base path follows the name until the user types one; it can't be tested before it is saved.
    const { form } = fixture.componentInstance;
    form.controls.name.setValue('Customer orders');
    expect(form.controls.basePath.value).toBe('/customer-orders');
    form.controls.basePath.setValue('/orders');
    form.controls.basePath.markAsDirty();
    form.controls.name.setValue('Orders of customers');
    expect(form.controls.basePath.value).toBe('/orders');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="switch"]').disabled).toBe(true);
    fixture.nativeElement.remove();
  });

  it('opens the Operation named in the URL, such as the one whose Handler Flow the user comes back from', () => {
    const operation = (id: number, path: string): IApiOperation => ({
      id,
      method: 'GET',
      path,
      fullPath: `/customers${path}`,
      handlerFlowId: id * 10,
      parameters: [],
      declaredResponses: [],
    });
    const api: IApi = { id: 5, name: 'Customers', basePath: '/customers', operations: [operation(8, '/'), operation(9, '/{id}')] };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '5' })) } },
        { provide: ApiService, useValue: { find: () => of(api), handlers: () => of({}), listenerUrl: () => of(undefined) } },
        { provide: HandlerFlowsService, useValue: { states: () => of(new Map()) } },
        { provide: FlowService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: GatewayStageService, useValue: { production: () => false } },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const location = TestBed.inject(Location);
    location.replaceState('/rest-apis/5?operationId=9');
    const fixture = TestBed.createComponent(ApiDetailComponent);

    fixture.detectChanges();

    expect(fixture.componentInstance.selected()).toEqual(expect.objectContaining({ id: 9 }));
    location.replaceState('/');
  });

  it('starts a new API with the name typed in the Add a Flow dialog, and a base path of it', () => {
    const fixture = newApi();
    const location = TestBed.inject(Location);
    location.replaceState('/rest-apis/new?name=Customer%20orders');

    fixture.detectChanges();

    const { form } = fixture.componentInstance;
    expect(form.controls.name.value).toBe('Customer orders');
    expect(form.controls.basePath.value).toBe('/customer-orders');
    form.controls.name.setValue('Orders');
    expect(form.controls.basePath.value).toBe('/orders');
    location.replaceState('/');
  });

  it('makes a base path of a name', () => {
    expect(basePathOf('Greetings')).toBe('/greetings');
    expect(basePathOf('  Customer  orders (v2) ')).toBe('/customer-orders-v2');
    expect(basePathOf('')).toBe('/');
  });

  describe('the path before its name', () => {
    const api: IApi = { id: 5, name: 'Customers', basePath: '/customers', integrationId: 1, operations: [] };
    const handlerFlow = { id: 40, name: 'GET /customers', integrationId: 3, editorType: 'api' };
    let flowFind: jest.Mock;
    let integrationFind: jest.Mock;
    let integrationQuery: jest.Mock;
    let flowsOfIntegration: jest.Mock;

    function designer(id: string, url: string): ComponentFixture<ApiDetailComponent> {
      flowFind = jest.fn((flowId: number) =>
        flowId === 40 ? of(new HttpResponse({ body: handlerFlow })) : throwError(() => new HttpErrorResponse({ status: 404 })),
      );
      integrationFind = jest.fn((integrationId: number) =>
        of(new HttpResponse({ body: integrationId === 3 ? { id: 3, name: 'Order process' } : { id: 1, name: 'default' } })),
      );
      integrationQuery = jest.fn(() => of(new HttpResponse({ body: [] })));
      flowsOfIntegration = jest.fn(() => of(new HttpResponse({ body: [] })));
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
          {
            provide: ApiService,
            useValue: { find: () => of(api), handlers: () => of({}), listenerUrl: () => of(undefined), handlerOf: () => of(undefined) },
          },
          { provide: HandlerFlowsService, useValue: { states: () => of(new Map()) } },
          { provide: FlowService, useValue: { find: flowFind, getFlowByIntegrationId: flowsOfIntegration } },
          { provide: IntegrationService, useValue: { find: integrationFind, query: integrationQuery } },
          { provide: GatewayStageService, useValue: { production: () => false } },
        ],
      });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
      TestBed.inject(Location).replaceState(url);
      const fixture = TestBed.createComponent(ApiDetailComponent);
      fixture.detectChanges();
      return fixture;
    }

    const path = (fixture: ComponentFixture<ApiDetailComponent>): string[][] =>
      Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('[data-cy="editor-breadcrumb"] a')).map(link => [
        link.textContent!.trim(),
        link.getAttribute('href')!,
      ]);

    /** The name of each menu of the path, in order. */
    const menus = (fixture: ComponentFixture<ApiDetailComponent>): string[] =>
      Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('[data-cy="path-menu"]')).map(menu =>
        menu.getAttribute('aria-label')!,
      );
    const openMenu = (fixture: ComponentFixture<ApiDetailComponent>, label: string): void => {
      fixture.nativeElement.querySelector(`[data-cy="path-menu"][aria-label="${label}"]`).click();
      fixture.detectChanges();
    };

    afterEach(() => TestBed.inject(Location).replaceState('/'));

    it("lists the Integrations and the Flows of the API's Integration when opened from the APIs", () => {
      const fixture = designer('5', '/rest-apis/5');

      expect(menus(fixture)).toEqual(['Integrations', 'Flows of default']);
      openMenu(fixture, 'Integrations');
      openMenu(fixture, 'Flows of default');
      expect(integrationQuery).toHaveBeenCalledTimes(1);
      expect(flowsOfIntegration).toHaveBeenCalledWith(1, expect.anything(), expect.anything());
    });

    it('lists the Integrations, the Flows of the Integration and the Steps of the Flow it was opened from', () => {
      const fixture = designer('5', '/rest-apis/5?flow=40');
      flowFind.mockClear();

      expect(menus(fixture)).toEqual(['Integrations', 'Flows of Order process', 'Steps of GET /customers']);
      openMenu(fixture, 'Integrations');
      openMenu(fixture, 'Flows of Order process');
      openMenu(fixture, 'Steps of GET /customers');
      expect(integrationQuery).toHaveBeenCalledTimes(1);
      expect(flowsOfIntegration).toHaveBeenCalledWith(3, expect.anything(), expect.anything());
      expect(flowFind).toHaveBeenCalledWith(40, expect.anything());
    });

    it("leads to the API's Integration when opened from the APIs", () => {
      const fixture = designer('5', '/rest-apis/5');

      expect(path(fixture)).toEqual([
        ['Integrations', '/integrations'],
        ['default', '/integrations/1'],
      ]);
      expect(flowFind).not.toHaveBeenCalled();
    });

    it('leads back to the Flow it was opened from, in its Integration', () => {
      const fixture = designer('5', '/rest-apis/5?operationId=8&flow=40');

      expect(path(fixture)).toEqual([
        ['Integrations', '/integrations'],
        ['Order process', '/integrations/3'],
        ['GET /customers', '/flow/editor/40?mode=edit&editor=flow&id=40'],
      ]);
    });

    it("leads to the API's Integration when the Flow it was opened from can't be read", () => {
      const fixture = designer('5', '/rest-apis/5?flow=41');

      expect(path(fixture)).toEqual([
        ['Integrations', '/integrations'],
        ['default', '/integrations/1'],
      ]);
    });

    it('leads to the Integrations from a new API, and keeps the Flow once it is saved', () => {
      const fixture = designer('new', '/rest-apis/new?flow=41');
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      TestBed.inject(ApiService).create = jest.fn(() => of({ ...api, id: 9 }));

      expect(path(fixture)).toEqual([['Integrations', '/integrations']]);
      expect(menus(fixture)).toEqual(['Integrations']);
      expect(integrationFind).not.toHaveBeenCalled();

      fixture.componentInstance.form.controls.name.setValue('Orders');
      fixture.componentInstance.save();

      expect(navigate).toHaveBeenCalledWith(['/rest-apis', 9], { replaceUrl: true, queryParams: { flow: 41 } });
    });
  });

  describe('a saved API', () => {
    const api: IApi = {
      id: 5,
      name: 'Customers',
      basePath: '/customers',
      operations: [
        {
          id: 8,
          method: 'GET',
          path: '/',
          fullPath: '/customers',
          handlerFlowId: 40,
          handlerFlowName: 'GET /customers',
          parameters: [],
          declaredResponses: [],
        },
      ],
    };
    let fixture: ComponentFixture<ApiDetailComponent>;
    let apiService: Record<string, jest.Mock>;
    let flowService: Record<string, jest.Mock>;
    let answer: string | undefined;
    let open: jest.SpyInstance;

    beforeEach(() => {
      apiService = {
        find: jest.fn(() => of(api)),
        // The Gateway answers with the whole API, its Operations too.
        update: jest.fn((saved: IApi) => of({ ...saved, operations: api.operations })),
        delete: jest.fn(() => of({})),
        handlers: jest.fn(() => of({})),
        listenerUrl: jest.fn(() => of('http://localhost:9000')),
        updateOperation: jest.fn((_apiId: number, operation: IApiOperation) => of(operation)),
        createOperation: jest.fn((_apiId: number, operation: IApiOperation) => of({ ...operation, id: 9 })),
      };
      flowService = { configureAndStart: jest.fn(() => of({ body: '{"flow": {"event": "started"}}' })) };
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '5' })) } },
          { provide: ApiService, useValue: apiService },
          { provide: HandlerFlowsService, useValue: { states: () => of(new Map([[40, { status: 'inactive', draft: false }]])) } },
          { provide: FlowService, useValue: flowService },
          { provide: IntegrationService, useValue: {} },
          { provide: GatewayStageService, useValue: { production: () => false } },
        ],
      });
      TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
      answer = undefined;
      open = jest
        .spyOn(TestBed.inject(NgbModal), 'open')
        .mockImplementation(
          () => ({ componentInstance: {}, result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')) }) as NgbModalRef,
        );
      jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      fixture = TestBed.createComponent(ApiDetailComponent);
      fixture.detectChanges();
    });

    const dialog = (): { title: string; message: string } => open.mock.results[0].value.componentInstance;

    it("asks in the app's dialog before it deletes the API", async () => {
      answer = 'cancel';
      fixture.componentInstance.deleteApi();
      await Promise.resolve();
      expect(dialog().title).toBe('Delete API');
      expect(dialog().message).toBe("Delete API 'Customers'? Its 1 Operation and its Handler Flow are deleted too. This cannot be undone.");
      expect(apiService.delete).not.toHaveBeenCalled();

      answer = 'delete';
      fixture.componentInstance.deleteApi();
      await Promise.resolve();
      expect(apiService.delete).toHaveBeenCalledWith(5);
    });

    it('leaves at once without changes, and asks with changes', async () => {
      expect(await fixture.componentInstance.canDeactivate()).toBe(true);
      expect(open).not.toHaveBeenCalled();

      fixture.componentInstance.form.controls.name.setValue('Clients');
      fixture.componentInstance.form.markAsDirty();
      answer = 'stay';
      expect(await fixture.componentInstance.canDeactivate()).toBe(false);
      expect(dialog().title).toBe('Unsaved changes');

      answer = 'save';
      expect(await fixture.componentInstance.canDeactivate()).toBe(true);
      expect(apiService.update).toHaveBeenCalledWith(expect.objectContaining({ id: 5, name: 'Clients' }));
      expect(fixture.componentInstance.form.pristine).toBe(true);
    });

    it('lets the browser ask before a reload with unsaved changes, as the Flow editor does', () => {
      const unchanged = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unchanged);
      expect(unchanged.defaultPrevented).toBe(false);

      fixture.componentInstance.form.markAsDirty();
      const changed = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(changed);
      expect(changed.defaultPrevented).toBe(true);
    });

    it('saves the changed API on Ctrl+S', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));
      expect(apiService.update).not.toHaveBeenCalled();

      fixture.componentInstance.form.controls.description.setValue('Our customers');
      fixture.componentInstance.form.markAsDirty();
      fixture.detectChanges();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }));

      expect(apiService.update).toHaveBeenCalledWith(expect.objectContaining({ description: 'Our customers' }));
    });

    it('opens a Handler Flow so that the editor comes back to this API and Operation', () => {
      const link: HTMLAnchorElement = fixture.nativeElement.querySelector('[data-tour="operation-handler-flow"]');

      expect(new URL(link.href).searchParams.get('returnTo')).toBe('/rest-apis/5?operationId=8');
    });

    const operationRow = (): HTMLElement => fixture.nativeElement.querySelector('.api-operations tbody tr');
    const panel = (): OperationPanelComponent | undefined =>
      fixture.debugElement.query(node => node.componentInstance instanceof OperationPanelComponent)?.componentInstance;

    it('shows how many Operations run beside the name', () => {
      expect(fixture.nativeElement.querySelector('[data-cy="api-state"]').textContent.trim()).toBe('0 of 1 Operation running');
    });

    it('edits an Operation beside the list, in the page, so nothing lies over the Tutorials panel', () => {
      operationRow().click();
      fixture.detectChanges();

      expect(panel()).toBeDefined();
      expect(fixture.nativeElement.querySelector('.api-layout > .api-panel')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.api-panel-backdrop')).toBeNull();
      expect(fixture.nativeElement.querySelector('.api-panel [data-tour="operation-save"]')).toBeNull();
    });

    it('opens the first Operation beside the list, marked in the list, as the Flow editor opens its panel', () => {
      expect(panel()?.operation()?.id).toBe(8);
      expect(operationRow().classList).toContain('api-operation--selected');
      expect(operationRow().getAttribute('aria-current')).toBe('true');
    });

    it('hides the panel, and shows it again when an Operation is clicked, as the Flow editor does', () => {
      const button = (cy: string): HTMLButtonElement | null => fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
      const aside = (): HTMLElement => fixture.nativeElement.querySelector('.api-panel');

      button('panel-enlarge')!.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.api-layout__main').classList).toContain('d-none');

      button('panel-hide')!.click();
      fixture.detectChanges();
      expect(aside().classList).toContain('d-none');
      expect(button('panel-hide')).toBeNull();
      expect(fixture.nativeElement.querySelector('.api-layout__main').classList).not.toContain('d-none');

      operationRow().click();
      fixture.detectChanges();
      expect(aside().classList).not.toContain('d-none');
      expect(button('panel-hide')).not.toBeNull();
    });

    it('saves the Operation being edited with the one Save, and keeps it open', async () => {
      operationRow().click();
      fixture.detectChanges();
      await fixture.whenStable();
      const summary: HTMLInputElement = fixture.nativeElement.querySelector('#operation-summary');
      summary.value = 'All customers';
      summary.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-cy="save-state"]').textContent).toContain('Unsaved changes');

      fixture.nativeElement.querySelector('[data-cy="api-save"]').click();
      fixture.detectChanges();

      expect(apiService.updateOperation).toHaveBeenCalledWith(5, expect.objectContaining({ id: 8, summary: 'All customers' }));
      expect(apiService.update).not.toHaveBeenCalled();
      expect(panel()).toBeDefined();
    });

    it('keeps what was typed in the Operation while Settings shows', () => {
      operationRow().click();
      fixture.detectChanges();
      panel()!.draft.summary = 'All customers';

      fixture.nativeElement.querySelector('[data-cy="api-tab-settings"]').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-cy="api-tab-operations"]').click();
      fixture.detectChanges();

      expect(panel()!.draft.summary).toBe('All customers');
    });

    it('asks before another Operation takes the place of one with unsaved changes, and saves it first on Save', async () => {
      const component = fixture.componentInstance;
      panel()!.draft.summary = 'All customers';

      answer = 'stay';
      await component.newOperation();
      expect(dialog().title).toBe('Unsaved changes');
      expect(component.selected()).toEqual(expect.objectContaining({ id: 8 }));
      expect(apiService.updateOperation).not.toHaveBeenCalled();

      answer = 'save';
      await component.newOperation();
      expect(apiService.updateOperation).toHaveBeenCalledWith(5, expect.objectContaining({ id: 8, summary: 'All customers' }));
      expect(component.selected()).toBe('new');
    });

    it('drops the unsaved changes of the open Operation when the user discards them', async () => {
      panel()!.draft.summary = 'All customers';

      answer = 'discard';
      await fixture.componentInstance.newOperation();
      fixture.detectChanges();

      expect(fixture.componentInstance.selected()).toBe('new');
      expect(apiService.updateOperation).not.toHaveBeenCalled();
    });

    it('opens another Operation at once when the open one has no changes', async () => {
      await fixture.componentInstance.newOperation();

      expect(open).not.toHaveBeenCalled();
      expect(fixture.componentInstance.selected()).toBe('new');
    });

    it('does not save a new Operation that was added and left as it is, so Test does not create it', async () => {
      const component = fixture.componentInstance;
      await component.newOperation();
      fixture.detectChanges();
      expect(component.hasUnsavedChanges).toBe(false);

      component.setMode('test');

      expect(apiService.createOperation).not.toHaveBeenCalled();
      expect(component.mode()).toBe('test');
      expect(component.selected()).toEqual(expect.objectContaining({ id: 8 }));
    });

    it('tidies a path pasted after the / of a new Operation, when the cursor leaves the field', async () => {
      await fixture.componentInstance.newOperation();
      fixture.detectChanges();
      await fixture.whenStable();
      const path: HTMLInputElement = fixture.nativeElement.querySelector('#operation-path');
      expect(path.value).toBe('/');

      path.value = '//{name}';
      path.dispatchEvent(new Event('input'));
      path.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(panel()!.draft.path).toBe('/{name}');
      expect(path.value).toBe('/{name}');
      expect(panel()!.draft.parameters).toEqual([expect.objectContaining({ name: 'name', in: 'path' })]);
    });

    it('tidies that path on a save that comes while the cursor is still in the field', async () => {
      await fixture.componentInstance.newOperation();
      fixture.detectChanges();
      await fixture.whenStable();
      const path: HTMLInputElement = fixture.nativeElement.querySelector('#operation-path');
      path.value = '//{name}';
      path.dispatchEvent(new Event('input'));

      fixture.nativeElement.querySelector('[data-cy="api-save"]').click();

      expect(apiService.createOperation).toHaveBeenCalledWith(5, expect.objectContaining({ path: '/{name}' }));
    });

    it('leaves a saved path as it is when the user only passes through the field', async () => {
      operationRow().click();
      fixture.detectChanges();
      await fixture.whenStable();
      panel()!.draft.path = '/orders/';
      (panel()!.operation() as IApiOperation).path = '/orders/';

      panel()!.tidyDraftPath();

      expect(panel()!.draft.path).toBe('/orders/');
    });

    it('counts a new Operation as a change once the user fills it in', async () => {
      await fixture.componentInstance.newOperation();
      fixture.detectChanges();

      panel()!.draft.summary = 'One customer';

      expect(fixture.componentInstance.hasUnsavedChanges).toBe(true);
    });

    it('saves before it switches to Test, where the first Operation is ready to try and its Handler Flow can be started', () => {
      const component = fixture.componentInstance;
      component.form.controls.description.setValue('Our customers');
      component.form.markAsDirty();

      component.setMode('test');
      fixture.detectChanges();

      expect(apiService.update).toHaveBeenCalledWith(expect.objectContaining({ description: 'Our customers' }));
      expect(component.mode()).toBe('test');
      expect(fixture.nativeElement.querySelector('jhi-operation-try')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('[data-tour="api-new-operation"]')).toBeNull();

      component.startHandler(api.operations![0]);
      expect(flowService.configureAndStart).toHaveBeenCalledWith(40);

      component.setMode('design');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('jhi-operation-try')).toBeNull();
    });

    it('stays in Design when the API cannot be saved', () => {
      const component = fixture.componentInstance;
      component.form.controls.name.setValue('');
      component.form.markAsDirty();

      component.setMode('test');

      expect(component.mode()).toBe('design');
      expect(apiService.update).not.toHaveBeenCalled();
    });
  });
});
