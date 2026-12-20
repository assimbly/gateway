import { HttpErrorResponse, HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { FaIconLibrary } from '@fortawesome/angular-fontawesome';
import {
  FCanvasChangeEvent,
  FCanvasComponent,
  FCreateConnectionEvent,
  FDraggableDirective,
  FMoveNodesEvent,
  FNodeDirective,
  FSelectionChangeEvent,
} from '@foblex/flow';
import { NgbModal, NgbModalRef, NgbTooltip } from '@ng-bootstrap/ng-bootstrap';
import { NEVER, Observable, Subject, defer, map, of, startWith, throwError } from 'rxjs';

import { createEmptyMapping, generateDataSonnet } from '@assimbly/mapper-core';

import { fontAwesomeIcons } from 'app/config/font-awesome-icons';
import { AccountService } from 'app/core/auth/account.service';
import { ApiService } from 'app/entities/api/api.service';
import { IApiHandler } from 'app/entities/api/api.model';
import { ConnectionService } from 'app/entities/connection/connection.service';
import { FlowAlertsDrawerComponent } from 'app/entities/flow/flow-alerts-drawer.component';
import { FlowService, IFlowStats } from 'app/entities/flow/flow.service';
import { IDataMapping } from 'app/entities/mapper/mapper.model';
import { MapperService } from 'app/entities/mapper/mapper.service';
import { NewFlow, roleFlow } from 'app/entities/flow/templates/role-flow';
import { FlowTestPanelComponent } from 'app/entities/flow/test/flow-test-panel.component';
import { RouteService } from 'app/entities/route/route.service';
import { StepService } from 'app/entities/step/step.service';
import { IConnection } from 'app/shared/model/connection.model';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration, ISystem, ISystemPlacement } from 'app/shared/model/integration.model';
import { ILink } from 'app/shared/model/link.model';
import { IRoute } from 'app/shared/model/route.model';
import { IStep } from 'app/shared/model/step.model';

import { AddFlowDialogComponent } from './add-flow-dialog.component';
import { IntegrationCanvasComponent } from './integration-canvas.component';
import { CHANNEL_KIND_HINTS } from './integration-edit';
import { IntegrationService } from './integration.service';
import { IntegrationFlowState, IntegrationFlowsService, IntegrationRun } from './integration-flows.service';
import { MoveFlowHereDialogComponent } from './move-flow-here-dialog.component';
import { PlaceSystemDialogComponent } from './place-system-dialog.component';
import { SystemDialogComponent } from './system-dialog.component';
import { ChangedFlow, KeyedStep } from './integration-save';

const step = (id: number, stepType: string, componentType: string, extra: Partial<IStep> = {}): IStep =>
  ({ id, stepType, componentType, ...extra }) as IStep;
const timer = (id: number): IStep => step(id, 'SOURCE', 'timer', { uri: 'tick' });
const callFlow = (id: number, kind: 'ACTION' | 'SINK', targetFlowId: number, transport = 'sync'): IStep =>
  step(id, kind, 'flowlink', { options: `transport=${transport}&targetFlowId=${targetFlowId}` });
const callFlowSource = (id: number, transport = 'sync'): IStep => step(id, 'SOURCE', 'flowlink', { options: `transport=${transport}` });
const queueSink = (id: number, targetQueueId: number): IStep =>
  step(id, 'SINK', 'queue', { options: `targetQueueId=${targetQueueId}`, connectionId: 1 });
const fileSink = (id: number): IStep => step(id, 'SINK', 'file', { uri: 'out' });
const flow = (id: number, name: string, steps: IStep[], extra: Partial<IFlow> = {}): IFlow => ({
  id,
  name,
  integrationId: 1,
  steps,
  ...extra,
});
const inbound = (name: string): ILink => ({ name, bound: 'in', transport: 'sync' });
const outbound = (name: string, extra: Partial<ILink> = {}): ILink => ({ name, bound: 'out', transport: 'sync', ...extra });
/** Steps one after the other, joined by Links as the server returns them. */
const chain = (flowId: number, steps: IStep[]): IStep[] =>
  steps.map((s, i) => ({
    ...s,
    links: [...(i > 0 ? [inbound(`${flowId}-${s.id}`)] : []), ...(i < steps.length - 1 ? [outbound(`${flowId}-${steps[i + 1].id}`)] : [])],
  }));
/** A Flow that starts with a timer and a Router whose Branches end in the given Steps, each Branch with its Link settings. */
const routing = (id: number, name: string, kind: string, branches: [IStep, Partial<ILink>?][], extra: Partial<IFlow> = {}): IFlow =>
  flow(
    id,
    name,
    [
      step(id * 10, 'SOURCE', 'timer', { uri: 'tick', links: [outbound(`${id}-${id * 10 + 1}`)] }),
      step(id * 10 + 1, 'ROUTER', kind, {
        links: [inbound(`${id}-${id * 10 + 1}`), ...branches.map(([end, link]) => outbound(`${id}-${end.id}`, link))],
      }),
      ...branches.map(([end]) => ({ ...end, links: [inbound(`${id}-${end.id}`)] })),
    ],
    extra,
  );

/** The Flow the server creates from a new Flow: its Steps get ids from `id * 100` on, joined by Links as the server returns them. */
const createdFlow = (id: number, newFlow: NewFlow): IFlow => {
  const ids = new Map(newFlow.steps.map(({ key }, i) => [key, id * 100 + i]));
  const steps = newFlow.steps.map(({ key, step: created }) => ({
    ...created,
    id: ids.get(key),
    links: [
      ...newFlow.links.filter(link => link.to === key).map(() => inbound(`${id}-${ids.get(key)}`)),
      ...newFlow.links.filter(link => link.from === key).map(link => outbound(`${id}-${ids.get(link.to)}`)),
    ],
  }));
  return flow(id, newFlow.name, steps, {
    type: newFlow.type,
    editorType: newFlow.editorType,
    coordinateX: newFlow.x,
    coordinateY: newFlow.y,
  });
};

const handler: IApiHandler = {
  apiId: 7,
  apiName: 'Orders',
  operationId: 8,
  method: 'POST',
  fullPath: '/orders',
  runtimePath: '/api/orders',
  declaredStatuses: ['200'],
};

/** An Integration with every kind of Channel, two ways out of one Flow, a Handler Flow and a Flow of another Integration. */
const orderFlows: IFlow[] = [
  flow(1, 'Order intake', [
    step(10, 'SOURCE', 'timer', { uri: 'tick', links: [outbound('1-11')] }),
    step(11, 'ROUTER', 'if', {
      links: [inbound('1-11'), outbound('1-12', { rule: 'if', language: 'simple', expression: 'x' }), outbound('1-13')],
    }),
    { ...callFlow(12, 'SINK', 2), links: [inbound('1-12')] },
    { ...queueSink(13, 3), links: [inbound('1-13')] },
  ]),
  flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'ACTION', 4), step(22, 'SINK', 'activemq', { uri: 'topic:orders' })]),
  flow(3, 'Order store', [step(30, 'SOURCE', 'queue')]),
  flow(4, 'Order lookup', [callFlowSource(40), fileSink(41)], { integrationId: 2 }),
  flow(5, 'Order audit', [step(50, 'SOURCE', 'activemq', { uri: 'topic:orders' }), fileSink(51)]),
  flow(6, 'Create order', [step(60, 'SOURCE', 'rest'), callFlow(61, 'SINK', 7, 'async')]),
  flow(7, 'Order queue', [callFlowSource(70, 'async'), fileSink(71)]),
];

const flowStats = (status: string, extra: Partial<IFlowStats> = {}): IFlowStats =>
  ({ id: 'x', status, transactionsCompleted: 12, transactionsFailed: 1, transactionsPending: 0, ...extra }) as IFlowStats;

const integrations: IIntegration[] = [
  { id: 1, name: 'Order process', description: 'Takes orders from the webshop to the ERP.' },
  { id: 2, name: 'Lookup process' },
];
/**
 * Integration 1 as the Default Integration, which saves Flows not joined to the others and Camel route Flows: for
 * pictures that are not one whole, such as one being drawn.
 */
const inDefault = { integration: of({ ...integrations[0], standalone: true }) };

describe('Integrations → canvas', () => {
  let find: jest.Mock;
  let query: jest.Mock;
  let flowQuery: jest.Mock;
  let getFlowStatus: jest.Mock;
  let getFlowStats: jest.Mock;
  let getFlowAlertsPage: jest.Mock;
  let saveCanvas: jest.Mock;
  let integrationUpdate: jest.Mock;
  let findSystems: jest.Mock;
  let querySystems: jest.Mock;
  let createFlow: jest.Mock;
  let createApi: jest.Mock;
  let apiHandlers: jest.Mock;
  let flowFind: jest.Mock;
  let flowUpdate: jest.Mock;
  let mapperQuery: jest.Mock;
  let mapperCreate: jest.Mock;
  let mapperDelete: jest.Mock;
  let stepsUpdate: jest.Mock;
  let testRun: jest.Mock;
  /**
   * The start, pause, resume, restart and stop calls made, such as `start 2`, and the answers to give instead of the
   * runtime's usual one.
   */
  let calls: string[];
  let answers: Record<string, () => Observable<unknown>>;
  const EVENTS: Record<string, string> = { start: 'started', pause: 'suspended', resume: 'resumed', restart: 'restarted', stop: 'stopped' };

  beforeAll(() => {
    (globalThis as any).ResizeObserver ??= class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  });

  function open(
    flows: IFlow[],
    options: {
      integration?: Observable<IIntegration>;
      status?: (id: number) => Observable<string>;
      connections?: IConnection[];
      systems?: Observable<ISystemPlacement[]>;
      allSystems?: ISystem[];
      routes?: Observable<IRoute[]>;
      handlers?: Record<number, IApiHandler>;
      view?: string;
      tab?: string;
      stats?: (id: number) => Observable<IFlowStats | null>;
      schema?: (component: string) => Observable<unknown>;
      alerts?: (id: number) => Observable<number>;
      /** The canvas is an Admin's, unless it is given other authorities. */
      authorities?: string[];
    } = {},
  ): ComponentFixture<IntegrationCanvasComponent> {
    find = jest.fn(() => (options.integration ?? of(integrations[0])).pipe(map(body => new HttpResponse({ body }))));
    query = jest.fn(() => of(new HttpResponse({ body: integrations })));
    flowQuery = jest.fn(() => of(new HttpResponse({ body: flows })));
    const status = options.status ?? ((id: number) => of(id === 1 ? 'started' : 'stopped'));
    getFlowStatus = jest.fn((id: number) => status(id).pipe(map(body => new HttpResponse({ body }))));
    const stats = options.stats ?? ((id: number) => of(flowStats(id === 1 ? 'started' : 'stopped')));
    getFlowStats = jest.fn((id: number) => stats(id).pipe(map(read => new HttpResponse({ body: { flow: read } }))));
    const alerts = options.alerts ?? (() => of(0));
    getFlowAlertsPage = jest.fn((id: number) => alerts(id).pipe(map(total => new HttpResponse({ body: { total, messages: [] } }))));
    saveCanvas = jest.fn(() => of(undefined));
    integrationUpdate = jest.fn((body: IIntegration) => of(new HttpResponse({ body })));
    findSystems = jest.fn(() => options.systems ?? of([]));
    querySystems = jest.fn(() => of(options.allSystems ?? []));
    createFlow = jest.fn((_id: number, newFlow: NewFlow) => of(createdFlow(99, newFlow)));
    createApi = jest.fn();
    apiHandlers = jest.fn(() => of(options.handlers ?? { 6: handler }));
    flowFind = jest.fn((id: number) => of(new HttpResponse({ body: flows.find(other => other.id === id) })));
    flowUpdate = jest.fn((body: IFlow) => of(new HttpResponse({ body })));
    mapperQuery = jest.fn(() => of([]));
    mapperCreate = jest.fn((mapping: IDataMapping) => of({ ...mapping, id: 55 }));
    mapperDelete = jest.fn(() => of({}));
    stepsUpdate = jest.fn((body: IStep[]) => of(new HttpResponse({ body })));
    testRun = jest.fn(() => NEVER);
    calls = [];
    answers = {};
    const call =
      (name: string) =>
      (id: number): Observable<unknown> =>
        defer(() => {
          calls.push(`${name} ${id}`);
          return answers[`${name} ${id}`]?.() ?? of(new HttpResponse({ body: `{"flow":{"event":"${EVENTS[name] ?? ''}"}}` }));
        });
    const actions = Object.fromEntries(
      ['configure', 'applyTrace', 'start', 'pause', 'resume', 'restart', 'stop'].map(name => [name, call(name)]),
    );
    TestBed.configureTestingModule({
      imports: [IntegrationCanvasComponent],
      providers: [
        provideRouter([]),
        // The Flow editor's Tester in Test offers the saved message templates, which are read over HTTP.
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: IntegrationService,
          useValue: {
            find,
            query,
            saveCanvas,
            update: integrationUpdate,
            findSystems,
            querySystems,
            createFlow,
            createApi,
            removeCollector: call('removeCollector'),
          },
        },
        {
          provide: FlowService,
          useValue: {
            query: flowQuery,
            getFlowStatus,
            getFlowStats,
            getFlowAlertsPage,
            find: flowFind,
            update: flowUpdate,
            testRun,
            getComponentOptions: (component: string) =>
              (options.schema?.(component) ?? of({})).pipe(map(body => new HttpResponse({ body }))),
            ...actions,
          },
        },
        { provide: ApiService, useValue: { handlers: apiHandlers } },
        { provide: ConnectionService, useValue: { getAllConnections: () => of(new HttpResponse({ body: options.connections ?? [] })) } },
        { provide: RouteService, useValue: { query: () => (options.routes ?? of([])).pipe(map(body => new HttpResponse({ body }))) } },
        { provide: MapperService, useValue: { query: mapperQuery, create: mapperCreate, delete: mapperDelete } },
        { provide: StepService, useValue: { updateMultiple: stepsUpdate } },
        {
          provide: AccountService,
          useValue: { hasAnyAuthority: (role: string) => (options.authorities ?? ['ROLE_USER', 'ROLE_ADMIN']).includes(role) },
        },
      ],
    });
    TestBed.inject(FaIconLibrary).addIcons(...fontAwesomeIcons);
    const fixture = TestBed.createComponent(IntegrationCanvasComponent);
    fixture.componentRef.setInput('id', '1');
    // Always set, as the router does, so a later switch of the view or tab is no first change.
    fixture.componentRef.setInput('view', options.view);
    fixture.componentRef.setInput('tab', options.tab);
    fixture.detectChanges();
    return fixture;
  }

  const text = (fixture: ComponentFixture<IntegrationCanvasComponent>): string => fixture.nativeElement.textContent;
  const all = (root: HTMLElement, selector: string): HTMLElement[] => Array.from(root.querySelectorAll(selector));
  const nodeNamed = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement =>
    all(fixture.nativeElement, '[data-cy="integration-node"]').find(
      node => node.querySelector('[data-cy="node-name"]')!.textContent!.trim() === name,
    )!;
  const shown = (node: HTMLElement, cy: string): string | undefined => node.querySelector(`[data-cy="${cy}"]`)?.textContent?.trim();
  /** Opens the Flow's panel and turns its name into a field, as a click on the pencil does. */
  const renameField = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLInputElement => {
    nodeNamed(fixture, name).click();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-cy="panel-rename"]').click();
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('[data-cy="panel-rename-input"]');
  };
  const typeName = (fixture: ComponentFixture<IntegrationCanvasComponent>, field: HTMLInputElement, name: string): void => {
    field.value = name;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const pressOn = (fixture: ComponentFixture<IntegrationCanvasComponent>, target: HTMLElement, key: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    fixture.detectChanges();
  };

  it('shows the path, the name and the description of the Integration', () => {
    const fixture = open(orderFlows);
    const breadcrumb = fixture.nativeElement.querySelector('nav[aria-label="Breadcrumb"]');

    expect(breadcrumb.querySelector('a').getAttribute('href')).toBe('/integrations');
    expect(all(breadcrumb, 'li').map(item => item.textContent!.trim())).toEqual(['Integrations']);
    expect(fixture.nativeElement.querySelector('#field_integrationName').value).toBe('Order process');
    expect(text(fixture)).toContain('Takes orders from the webshop to the ERP.');
    expect(flowQuery).toHaveBeenCalledWith({ page: 0, size: 1000, sort: ['name,asc'] });
  });

  /** The name of each menu of the path and after the Integration's name, in order. */
  const pathMenus = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
    all(fixture.nativeElement, '[data-cy="path-menu"]').map(menu => menu.getAttribute('aria-label')!);

  it("lists the Integrations from the path, this one marked, and this Integration's Flows after its name", () => {
    const fixture = open(orderFlows);
    expect(pathMenus(fixture)).toEqual(['Integrations', 'Flows of this Integration']);
    expect(fixture.nativeElement.querySelector('jhi-editor-name + jhi-path-menu')).not.toBeNull();
    query.mockClear();

    fixture.nativeElement.querySelector('[data-cy="path-menu"][aria-label="Integrations"]').click();
    fixture.detectChanges();

    expect(query).toHaveBeenCalledTimes(1);
    expect(
      all(document.body, '[data-cy="path-menu-items"] a').map(item => [
        item.textContent!.trim(),
        item.getAttribute('href'),
        item.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['Order process', '/integrations/1', 'page'],
      ['Lookup process', '/integrations/2', null],
    ]);
  });

  describe('the name in the header', () => {
    const nameField = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLInputElement =>
      fixture.nativeElement.querySelector('#field_integrationName');
    const saveButton = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save"]');
    const hint = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
      fixture.nativeElement.querySelector('#field_integrationName_hint')?.textContent.trim();

    it('makes the canvas unsaved when changed and saves only the name when nothing else changed', () => {
      const fixture = open(orderFlows);
      expect([saveButton(fixture).classList.contains('btn-fx-primary'), fixture.componentInstance.unsaved()]).toEqual([false, false]);

      typeName(fixture, nameField(fixture), ' Order intake process ');
      expect([
        saveButton(fixture).classList.contains('btn-fx-primary'),
        fixture.componentInstance.unsaved(),
        shown(fixture.nativeElement, 'canvas-save-state'),
      ]).toEqual([true, true, 'Unsaved changes']);

      saveButton(fixture).click();
      fixture.detectChanges();
      expect(integrationUpdate).toHaveBeenCalledWith({ ...integrations[0], name: 'Order intake process' });
      expect([
        saveCanvas.mock.calls.length,
        fixture.componentInstance.unsaved(),
        saveButton(fixture).classList.contains('btn-fx-primary'),
      ]).toEqual([0, false, false]);
    });

    describe('the Save button and Ctrl+S, as in the editors', () => {
      const pressCtrlS = (fixture: ComponentFixture<IntegrationCanvasComponent>, target: EventTarget = document): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event;
      };

      it('is an icon button right after the name with the shortcut in its tooltip', () => {
        const fixture = open(orderFlows);
        const button = saveButton(fixture);

        expect(button.closest('.flow-editor-header__title')).not.toBeNull();
        expect(button.classList).toContain('flow-editor-header__save');
        expect([button.getAttribute('aria-label'), button.getAttribute('aria-keyshortcuts'), button.textContent!.trim()]).toEqual([
          'Save',
          'Control+S',
          '',
        ]);
        expect(fixture.debugElement.query(By.css('[data-cy="canvas-save"]')).injector.get(NgbTooltip).ngbTooltip).toBe('Save (Ctrl+S)');
      });

      it('is enabled and secondary on a clean canvas, and saves nothing when clicked', () => {
        const fixture = open(orderFlows);
        expect([saveButton(fixture).disabled, saveButton(fixture).classList.contains('btn-fx-secondary')]).toEqual([false, true]);

        saveButton(fixture).click();
        fixture.detectChanges();

        expect([
          saveCanvas.mock.calls.length,
          integrationUpdate.mock.calls.length,
          shown(fixture.nativeElement, 'canvas-save-error'),
        ]).toEqual([0, 0, undefined]);
      });

      it('is primary while something is unsaved and disabled while it is being saved', () => {
        const fixture = open(orderFlows);
        const answer = new Subject<HttpResponse<IIntegration>>();
        integrationUpdate.mockReturnValueOnce(answer);
        typeName(fixture, nameField(fixture), 'Order intake process');
        expect([saveButton(fixture).disabled, saveButton(fixture).classList.contains('btn-fx-primary')]).toEqual([false, true]);

        saveButton(fixture).click();
        fixture.detectChanges();
        expect([saveButton(fixture).disabled, shown(fixture.nativeElement, 'canvas-save-state')]).toEqual([true, 'Saving…']);

        answer.next(new HttpResponse({ body: { ...integrations[0], name: 'Order intake process' } }));
        answer.complete();
        fixture.detectChanges();
        expect([saveButton(fixture).disabled, saveButton(fixture).classList.contains('btn-fx-secondary')]).toEqual([false, true]);
      });

      it('saves with Ctrl+S, also while typing in the name field, and does nothing with Ctrl+S on a clean canvas', () => {
        const fixture = open(orderFlows);
        expect(pressCtrlS(fixture).defaultPrevented).toBe(true);
        expect(integrationUpdate).not.toHaveBeenCalled();

        typeName(fixture, nameField(fixture), 'Order intake process');
        pressCtrlS(fixture, nameField(fixture));

        expect(integrationUpdate).toHaveBeenCalledWith({ ...integrations[0], name: 'Order intake process' });
        expect(fixture.componentInstance.unsaved()).toBe(false);
      });

      it('saves nothing with Ctrl+S while something is being stored', () => {
        const fixture = open(orderFlows);
        typeName(fixture, nameField(fixture), 'Order intake process');
        fixture.componentInstance.storingNotes.set(true);

        pressCtrlS(fixture);

        expect(integrationUpdate).not.toHaveBeenCalled();
      });

      it('is there in Test too, where it stores a changed name and nothing of the canvas', () => {
        const fixture = open(orderFlows, { view: 'test' });
        expect(saveButton(fixture).closest('[hidden], .d-none')).toBeNull();

        typeName(fixture, nameField(fixture), 'Order intake process');
        saveButton(fixture).click();
        fixture.detectChanges();

        expect([integrationUpdate.mock.calls.length, saveCanvas.mock.calls.length, fixture.componentInstance.unsaved()]).toEqual([
          1,
          0,
          false,
        ]);
      });
    });

    it('saves the canvas first and then the name', () => {
      const fixture = open(orderFlows, inDefault);
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-3', position: { x: 40, y: 300 } }]));
      typeName(fixture, nameField(fixture), 'Order intake process');

      saveButton(fixture).click();
      fixture.detectChanges();
      expect(saveCanvas.mock.invocationCallOrder[0]).toBeLessThan(integrationUpdate.mock.invocationCallOrder[0]);
      expect(integrationUpdate.mock.calls[0][0].name).toBe('Order intake process');
      expect(fixture.componentInstance.unsaved()).toBe(false);
    });

    it('shows why the name was refused and keeps it unsaved', () => {
      const fixture = open(orderFlows);
      integrationUpdate.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The name is taken.' } })),
      );
      typeName(fixture, nameField(fixture), 'Lookup process');

      saveButton(fixture).click();
      fixture.detectChanges();
      expect([shown(fixture.nativeElement, 'canvas-save-error'), fixture.componentInstance.unsaved(), nameField(fixture).value]).toEqual([
        'The name could not be saved. The name is taken.',
        true,
        'Lookup process',
      ]);
    });

    it('saves nothing without a name and says so under the field', () => {
      const fixture = open(orderFlows, inDefault);
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-3', position: { x: 40, y: 300 } }]));
      typeName(fixture, nameField(fixture), '  ');
      expect(hint(fixture)).toBe('Name the Integration to save it.');

      saveButton(fixture).click();
      fixture.detectChanges();
      expect([saveCanvas.mock.calls.length, integrationUpdate.mock.calls.length, fixture.componentInstance.unsaved()]).toEqual([
        0,
        0,
        true,
      ]);
      expect(nameField(fixture).getAttribute('aria-describedby')).toBe('field_integrationName_hint');
    });

    it('keeps a typed name over a Refresh and takes the name as read otherwise', async () => {
      const fixture = open(orderFlows);
      typeName(fixture, nameField(fixture), 'Order intake process');
      await fixture.componentInstance.refresh();
      fixture.detectChanges();
      expect([nameField(fixture).value, fixture.componentInstance.unsaved()]).toEqual(['Order intake process', true]);

      typeName(fixture, nameField(fixture), 'Order process');
      find.mockReturnValue(of(new HttpResponse({ body: { ...integrations[0], name: 'Order handling' } })));
      await fixture.componentInstance.refresh();
      fixture.detectChanges();
      expect([nameField(fixture).value, fixture.componentInstance.unsaved()]).toEqual(['Order handling', false]);
    });
  });

  it('draws each Flow with its name, Flow type and Flow status, and marks a Draft', () => {
    const fixture = open(orderFlows);
    const intake = nodeNamed(fixture, 'Order intake');
    const store = nodeNamed(fixture, 'Order store');

    expect(all(fixture.nativeElement, '[data-cy="node-name"]').map(name => name.textContent!.trim())).toEqual([
      'Order intake',
      'Order check',
      'Order store',
      'Order audit',
      'Create order',
      'Order queue',
      'Order lookup',
    ]);
    expect(intake.querySelector<HTMLElement>('[data-cy="node-name"]')!.title).toBe('Order intake');
    expect([shown(intake, 'node-type'), shown(intake, 'node-status'), shown(intake, 'node-draft')]).toEqual([
      'Visual',
      'Running',
      undefined,
    ]);
    expect(intake.querySelector('.table-fx-state__dot')!.getAttribute('data-tone')).toBe('started');
    expect([shown(store, 'node-status'), shown(store, 'node-draft')]).toEqual(['Stopped', 'Draft']);
  });

  it('marks a Flow with an empty required path as a Draft once the rules of its Component are read, and saves it as one', () => {
    const directoryName = { kind: 'path', displayName: 'Directory Name', required: true };
    const fileSchema = new Subject<unknown>();
    const fixture = open([flow(1, 'Order intake', chain(1, [timer(10), { ...fileSink(11), uri: '' }]))], {
      schema: component => (component === 'file' ? fileSchema : of({})),
    });
    const isDraftShown = (): boolean => shown(nodeNamed(fixture, 'Order intake'), 'node-draft') === 'Draft';
    expect(isDraftShown()).toBe(false);

    fileSchema.next({ component: { syntax: 'file:directoryName' }, properties: { directoryName } });
    fileSchema.complete();
    fixture.detectChanges();
    expect(isDraftShown()).toBe(true);

    (fixture.componentInstance as any).flows.update((flows: IFlow[]) => flows.map(changed => ({ ...changed })));
    fixture.componentInstance.save();
    expect(saveCanvas.mock.calls[0][2].map((changed: ChangedFlow) => changed.draft)).toEqual([true]);
  });

  it('shows no Flow status until it has arrived', () => {
    const fixture = open(orderFlows, { status: () => NEVER });

    expect(all(fixture.nativeElement, '[data-cy="node-status"]')).toEqual([]);
  });

  it("shows a Handler Flow's Operation and API", () => {
    const fixture = open(orderFlows);

    expect(shown(nodeNamed(fixture, 'Create order'), 'node-operation')?.replace(/\s+/g, ' ')).toBe('POST /orders · Orders');
    expect(shown(nodeNamed(fixture, 'Order intake'), 'node-operation')).toBeUndefined();
  });

  it('draws a Flow of another Integration faded, with the name of its Integration', () => {
    const fixture = open(orderFlows);
    const lookup = nodeNamed(fixture, 'Order lookup');

    expect(lookup.classList).toContain('integration-node-foreign');
    expect(shown(lookup, 'node-integration')).toBe('in Lookup process');
    expect(nodeNamed(fixture, 'Order check').classList).not.toContain('integration-node-foreign');
    expect(shown(nodeNamed(fixture, 'Order check'), 'node-integration')).toBeUndefined();
  });

  it('labels each Channel with its kind in words, a Topic with its name, and a call that waits with a reply mark', () => {
    const fixture = open(orderFlows);
    const labels = all(fixture.nativeElement, '[data-cy="channel-label"]').map(label => [
      shown(label, 'channel-kind'),
      label.querySelector<HTMLElement>('[data-cy="channel-reply"]')?.textContent?.trim(),
    ]);

    expect(labels).toEqual([
      ['Sync', undefined],
      ['Queue', undefined],
      // The text form of the arrow, not the colour emoji.
      ['Sync', '↩︎'],
      ['Topic: orders', undefined],
      ['Async', undefined],
    ]);
    expect(fixture.nativeElement.querySelector('[data-cy="channel-reply"]').title).toBe(
      'The sending Flow waits for the answer and carries on with it.',
    );
  });

  it('names each way out of a Flow with several ends beside its connector', () => {
    const fixture = open(orderFlows);

    expect(all(nodeNamed(fixture, 'Order intake'), '[data-cy="way-out"]').map(wayOut => wayOut.textContent!.trim())).toEqual([
      'if',
      'default',
    ]);
    expect(all(nodeNamed(fixture, 'Order check'), '[data-cy="way-out"]')).toEqual([]);
  });

  describe('connectors', () => {
    const connectorFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10), callFlow(11, 'ACTION', 2), fileSink(12)])),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
      flow(3, 'Order check', chain(3, [timer(30)])),
      routing(4, 'Order fan', 'link', [[callFlow(42, 'SINK', 2)], [callFlow(43, 'SINK', 5)]]),
      flow(5, 'Order mail', chain(5, [callFlowSource(50), fileSink(51)])),
      routing(7, 'Order split', 'if', [[fileSink(72), { rule: 'if', language: 'simple', expression: 'x' }], [fileSink(73)]]),
      flow(6, 'Order lookup', chain(6, [timer(60), callFlow(61, 'SINK', 2)]), { integrationId: 2 }),
    ];
    /** Each connector a Channel can be drawn from, with its id, the name beside it, its title and whether it is enabled. */
    const wayOutConnectors = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): (string | boolean | undefined)[][] =>
      all(nodeNamed(fixture, name), '[data-cy="way-out-connector"]').map(connector => [
        connector.getAttribute('data-f-connector-id')!,
        shown(connector, 'way-out'),
        connector.title,
        !connector.classList.contains('f-connector-disabled'),
      ]);
    const sourcesOf = (fixture: ComponentFixture<IntegrationCanvasComponent>, to: number): string[] =>
      fixture.componentInstance
        .channels()
        .filter(channel => channel.to === `in-${to}`)
        .map(channel => channel.from);

    it('offers a connector to draw from on a Flow that sends nothing yet', () => {
      const fixture = open(connectorFlows);

      expect(wayOutConnectors(fixture, 'Order check')).toEqual([['way-30', undefined, 'Drag to another Flow to draw a Channel', true]]);
    });

    it('names each way out of a Flow with several on its connector', () => {
      const fixture = open(connectorFlows);

      expect(wayOutConnectors(fixture, 'Order split')).toEqual([
        ['way-72', 'if', 'Way out if: drag to another Flow to draw a Channel', true],
        ['way-73', 'default', 'Way out default: drag to another Flow to draw a Channel', true],
      ]);
    });

    it('gives a fan-out one connector, which all its Channels leave from', () => {
      const fixture = open(connectorFlows);

      expect(wayOutConnectors(fixture, 'Order fan')).toEqual([['way-41', undefined, 'Drag to another Flow to draw a Channel', true]]);
      expect(sourcesOf(fixture, 5)).toEqual(['way-41']);
      expect(sourcesOf(fixture, 2)).toContain('way-41');
    });

    it('lets a Channel be drawn from a Flow of another Integration too', () => {
      const fixture = open(connectorFlows);

      expect(wayOutConnectors(fixture, 'Order lookup')).toEqual([['way-61', undefined, 'Drag to another Flow to draw a Channel', true]]);
    });

    it('still draws a Channel from a Step in the middle of a Flow, from a connector nothing can be drawn from', () => {
      const fixture = open(connectorFlows);
      const call = nodeNamed(fixture, 'Order intake').querySelector<HTMLElement>('[data-cy="call-connector"]')!;

      expect([call.getAttribute('data-f-connector-id'), call.title, call.classList.contains('f-connector-disabled')]).toEqual([
        'call-11',
        'A Step of this Flow calls another Flow here',
        true,
      ]);
      expect(wayOutConnectors(fixture, 'Order intake').map(([id]) => id)).toEqual(['way-12']);
      expect(sourcesOf(fixture, 2)).toEqual(['call-11', 'way-41', 'way-61']);
    });
  });

  it('shows no warnings when there is nothing to warn about', () => {
    const fixture = open(orderFlows.filter(flow => flow.name !== 'Create order' && flow.name !== 'Order queue'));

    expect(fixture.nativeElement.querySelector('[data-cy="integration-warnings"]')).toBeNull();
  });

  it('names the Flows not joined to the others and marks their cards', () => {
    const fixture = open(orderFlows);
    const looseShown = (name: string): string | undefined => shown(nodeNamed(fixture, name), 'node-loose');

    expect(shown(fixture.nativeElement, 'warning-not-connected')).toBe(
      'Not connected: Create order, Order queue. Draw a Channel to the other Flows, or move them to the Default Integration.',
    );
    expect(['Order intake', 'Create order', 'Order queue', 'Order lookup'].map(looseShown)).toEqual([
      undefined,
      'Not connected',
      'Not connected',
      undefined,
    ]);
    expect(nodeNamed(fixture, 'Create order').querySelector<HTMLElement>('[data-cy="node-loose"]')!.title).toBe(
      'This Flow is not joined to the other Flows of this Integration.',
    );
  });

  it('neither warns about nor marks Flows that are not joined in the Default Integration', () => {
    const fixture = open(orderFlows, { integration: of({ ...integrations[0], standalone: true }) });

    expect(fixture.nativeElement.querySelector('[data-cy="integration-warnings"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-cy="node-loose"]')).toBeNull();
  });

  it('warns about a loop of Sync Channels and a Channel that will not deliver, and marks their Channels', () => {
    const fixture = open([
      flow(1, 'Order intake', [callFlowSource(10), callFlow(11, 'ACTION', 2)]),
      flow(2, 'Order check', [callFlowSource(20), callFlow(21, 'SINK', 1)]),
      flow(3, 'Order mail', [timer(30), callFlow(31, 'SINK', 4, 'async')]),
      flow(4, 'Order archive', [callFlowSource(40), fileSink(41)]),
    ]);
    const warnings = fixture.nativeElement.querySelector('[data-cy="integration-warnings"]');
    const channels = all(fixture.nativeElement, 'f-connection');

    expect(warnings.getAttribute('role')).toBe('status');
    expect(shown(warnings, 'warning-loop')).toBe(
      'Loop of Sync Channels between Order intake and Order check. A message that enters it never leaves.',
    );
    expect(shown(warnings, 'warning-problem')).toBe('Order mail sends Async messages, but Order archive receives Sync messages.');
    expect(
      channels.map(c => [c.classList.contains('integration-channel-loop'), c.classList.contains('integration-channel-problem')]),
    ).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it('names a Flow that calls itself in the loop warning', () => {
    const fixture = open([flow(1, 'Retry', [callFlowSource(10), callFlow(11, 'SINK', 1)])]);

    expect(shown(fixture.nativeElement, 'warning-loop')).toBe(
      'Loop of Sync Channels: Retry calls itself. A message that enters it never leaves.',
    );
  });

  describe('Camel route Flows', () => {
    const routeFlows: IFlow[] = [
      flow(1, 'Order store', chain(1, [callFlowSource(10), fileSink(11)])),
      flow(2, 'Order route', [step(20, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' }),
    ];
    const routes: IRoute[] = [
      { id: 100, name: 'Route1', type: 'xml', content: '<route><from uri="timer:tick"/><to uri="sync:1"/></route>' },
    ];

    it('reads the Routes and draws the Channels a route sends, from one way out that a Channel can be dragged from', () => {
      const fixture = open(routeFlows, { routes: of(routes) });
      const route = nodeNamed(fixture, 'Order route');
      const wayOut = route.querySelector<HTMLElement>('[data-cy="way-out-connector"]')!;

      expect(shown(route, 'node-type')).toBe('Camel route');
      expect(fixture.componentInstance.channels().map(channel => [channel.from, channel.to, channel.label, channel.problem])).toEqual([
        ['way-20', 'in-1', 'Sync', undefined],
      ]);
      expect(all(fixture.nativeElement, '[data-cy="channel-kind"]').map(label => label.textContent!.trim())).toEqual(['Sync']);
      expect([wayOut.getAttribute('data-f-connector-id'), wayOut.title, wayOut.classList.contains('f-connector-disabled')]).toEqual([
        'way-20',
        'The Channels of this Camel route leave here. Change where it sends to in its editor.',
        false,
      ]);
    });

    it('still shows the canvas, without the Channels of routes, when the Routes could not be read', () => {
      const fixture = open(routeFlows, { routes: throwError(() => new HttpErrorResponse({ status: 500 })) });

      expect(all(fixture.nativeElement, '[data-cy="node-name"]').map(name => name.textContent!.trim())).toEqual([
        'Order store',
        'Order route',
      ]);
      expect(fixture.componentInstance.channels()).toEqual([]);
      expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
    });
  });

  it('says so when there is no Integration with the id, and links back to the overview', () => {
    const fixture = open(orderFlows, { integration: throwError(() => new HttpErrorResponse({ status: 404 })) });
    const alert = fixture.nativeElement.querySelector('[role="alert"]');

    expect(alert.textContent).toContain('There is no Integration with this id.');
    expect(alert.querySelector('a').getAttribute('href')).toBe('/integrations');
    expect(fixture.nativeElement.querySelector('f-flow')).toBeNull();
  });

  it('says so when the Integration could not be loaded', () => {
    const fixture = open(orderFlows, { integration: throwError(() => new HttpErrorResponse({ status: 500 })) });

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('The Integration could not be loaded.');
  });

  it('says so while the Integration loads', () => {
    const fixture = open(orderFlows, { integration: NEVER });

    // The header's save state is a status too.
    expect(fixture.nativeElement.querySelector('p[role="status"]').textContent).toContain('Loading the Integration');
  });

  it('shows the canvas of an Integration without Flows with a big + to add the first one', () => {
    const fixture = open([flow(9, 'Invoice intake', [timer(90)], { integrationId: 2 })]);
    const addFirst = fixture.nativeElement.querySelector('[data-cy="canvas-add-first"]');

    expect(fixture.nativeElement.querySelector('f-flow')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-cy="integration-empty"]')).toBeNull();
    expect(addFirst.getAttribute('aria-label')).toBe('Add a Flow');
    expect(fixture.nativeElement.querySelector(`#${addFirst.getAttribute('aria-describedby')}`).textContent.trim()).toBe(
      'Add the first Flow',
    );
  });

  it('reads everything again on Refresh', () => {
    const fixture = open(orderFlows);

    fixture.nativeElement.querySelector('[data-cy="refresh"]').click();

    expect(find).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenCalledTimes(2);
    expect(flowQuery).toHaveBeenCalledTimes(2);
    expect(getFlowStatus).toHaveBeenCalledTimes(2 * orderFlows.length);
  });

  describe('adding a Flow', () => {
    let opened: { component: unknown; options: unknown; instance: Record<string, unknown> }[];
    let result: Promise<unknown>;

    function openToAdd(): ComponentFixture<IntegrationCanvasComponent> {
      const fixture = open(orderFlows);
      opened = [];
      result = Promise.resolve(true);
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation((component, options) => {
        const instance = {};
        opened.push({ component, options, instance });
        return { componentInstance: instance, result } as NgbModalRef;
      });
      return fixture;
    }

    const menuItems = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement[] => {
      fixture.nativeElement.querySelector('[data-cy="canvas-add"]').click();
      fixture.detectChanges();
      return all(fixture.nativeElement, '[aria-labelledby="canvas-add"] [ngbDropdownItem]') as HTMLButtonElement[];
    };

    it('offers New Flow, Move a Flow here, New System and Place a System from an Add menu left of Refresh', () => {
      const fixture = openToAdd();
      const actions = all(fixture.nativeElement, '.flow-editor-header__actions [data-cy]').map(e => e.getAttribute('data-cy'));

      expect(actions.indexOf('canvas-add')).toBeLessThan(actions.indexOf('refresh'));
      expect(menuItems(fixture).map(item => item.textContent!.trim())).toEqual([
        'New Flow',
        'Move a Flow here',
        'New System…',
        'Place a System…',
      ]);
    });

    it('opens the Add a Flow dialog with every role and no Channel kind, whose editors lead back here', () => {
      const fixture = openToAdd();
      result = Promise.reject(new Error('cancel'));

      menuItems(fixture)[0].click();

      expect(opened).toEqual([
        {
          component: AddFlowDialogComponent,
          options: { size: 'lg', backdrop: 'static', ariaLabelledBy: 'add-flow-title' },
          instance: {
            roles: ['source', 'action', 'sink'],
            takenNames: orderFlows.map(shownFlow => shownFlow.name),
            brokers: [],
            topics: ['orders'],
            integrationId: 1,
            integrationName: 'Order process',
          },
        },
      ]);
    });

    it('opens the dialog to move a Flow here, and reads everything again after a move', async () => {
      const fixture = openToAdd();

      menuItems(fixture)[1].click();
      await result;
      await Promise.resolve();

      expect(opened.map(({ component, instance }) => [component, instance])).toEqual([
        [MoveFlowHereDialogComponent, { integration: integrations[0] }],
      ]);
      expect(find).toHaveBeenCalledTimes(2);
      expect(flowQuery).toHaveBeenCalledTimes(2);
    });

    it('reads nothing again when moving a Flow here is cancelled', async () => {
      const fixture = openToAdd();
      result = Promise.reject(new Error('cancel'));

      menuItems(fixture)[1].click();
      await result.catch(() => undefined);
      await Promise.resolve();

      expect(find).toHaveBeenCalledTimes(1);
    });
  });

  describe('adding a Flow on the canvas', () => {
    const broker: IConnection = { id: 1, name: 'Gateway broker', type: 'activemq' };
    /** A Source Flow that sends nothing yet, a Sink that receives Sync from no one, and one that receives Queue messages from a sender. */
    const addFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10)]), { type: 'source' }),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      flow(3, 'Order archive', chain(3, [step(30, 'SOURCE', 'queue', { connectionId: 1 }), fileSink(31)]), { type: 'sink' }),
      flow(4, 'Order check', chain(4, [timer(40), queueSink(41, 3)]), { type: 'source' }),
    ];

    /** What each dialog closes with, in turn: the Add a Flow choice, or a confirmation's value; none closes it without one. */
    let answers: unknown[];
    let asked: { component: unknown; instance: Record<string, unknown> }[];

    function openToAdd(flows = addFlows, options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
      const fixture = open(flows, options);
      // Read again after the save of an add from a +, the Flows are the ones saved, as the server would answer.
      flowQuery.mockImplementation(() => of(new HttpResponse({ body: fixture.componentInstance['savedFlows']() })));
      answers = [];
      asked = [];
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(component => {
        const instance = {};
        asked.push({ component, instance });
        const answer = answers.shift();
        return {
          componentInstance: instance,
          result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')),
        } as NgbModalRef;
      });
      return fixture;
    }

    const settle = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      fixture.detectChanges();
    };
    const click = async (fixture: ComponentFixture<IntegrationCanvasComponent>, element: HTMLElement): Promise<void> => {
      element.click();
      await settle(fixture);
    };
    const plus = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string, side: 'after' | 'before'): HTMLElement[] =>
      all(nodeNamed(fixture, name), `[data-cy="node-add-${side}"]`);
    const channelsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.channels().map(channel => `${channel.fromName} → ${channel.toName}: ${channel.label}`);
    const saveState = (fixture: ComponentFixture<IntegrationCanvasComponent>): string =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').textContent.trim();
    const panelName = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
      shown(fixture.nativeElement, 'panel-name');
    const created = (call = 0): NewFlow => createFlow.mock.calls[call][1];
    /** A change left unsaved before an add from a +, so the add is not saved with it and stays undoable. */
    const renameIntegration = (fixture: ComponentFixture<IntegrationCanvasComponent>): void =>
      typeName(fixture, fixture.nativeElement.querySelector('#field_integrationName'), 'Order process v2');

    it('adds the first Flow of an empty Integration from its +, without reading everything again, and selects it', async () => {
      const fixture = openToAdd([flow(9, 'Invoice intake', [timer(90)], { integrationId: 2 })]);
      answers = [{ role: 'source', name: 'Order intake', editorType: 'visual' }];

      await click(fixture, fixture.nativeElement.querySelector('[data-cy="canvas-add-first"]'));

      expect(asked.map(({ component, instance }) => [component, instance])).toEqual([
        [
          AddFlowDialogComponent,
          {
            roles: ['source', 'action', 'sink'],
            takenNames: ['Invoice intake'],
            brokers: [],
            topics: [],
            integrationId: 1,
            integrationName: 'Order process',
          },
        ],
      ]);
      expect(createFlow).toHaveBeenCalledWith(1, {
        ...roleFlow({ name: 'Order intake', role: 'source' }),
        x: expect.any(Number),
        y: expect.any(Number),
      });
      expect(all(fixture.nativeElement, '[data-cy="node-name"]').map(name => name.textContent!.trim())).toEqual(['Order intake']);
      expect(shown(nodeNamed(fixture, 'Order intake'), 'node-role')).toBe('Source');
      expect(panelName(fixture)).toBe('Order intake');
      expect(fixture.nativeElement.querySelector('[data-cy="canvas-add-first"]')).toBeNull();
      expect([flowQuery.mock.calls.length, saveState(fixture)]).toEqual([1, '']);
    });

    it('keeps the unsaved changes elsewhere when a Flow is added, and puts it right of the right-most card', async () => {
      const fixture = openToAdd(addFlows, inDefault);
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fCreateConnection.emit(new FCreateConnectionEvent('way-10', 'in-2', { x: 0, y: 0 }));
      fixture.detectChanges();
      const rightMost = Math.max(...fixture.componentInstance.nodes().map(node => node.position.x));
      answers = [{ role: 'action', name: 'Order enrich', editorType: 'mapper' }];

      fixture.componentInstance.openNewFlow();
      await settle(fixture);

      expect(created()).toEqual(
        expect.objectContaining({ name: 'Order enrich', type: 'action', editorType: 'mapper', x: rightMost + 400 }),
      );
      expect(channelsShown(fixture).sort()).toEqual(['Order check → Order archive: Queue', 'Order intake → Order store: Sync']);
      expect(saveState(fixture)).toBe('Unsaved changes');
      expect(flowQuery).toHaveBeenCalledTimes(1);

      fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
      const [, places, changedFlows] = saveCanvas.mock.calls[0];
      expect(changedFlows.map(({ id }: ChangedFlow) => id)).toEqual([1]);
      expect(places.map(({ id }: { id: number }) => id)).toContain(99);
    });

    it('puts a Source added from the toolbar in front of the other Flows', async () => {
      const fixture = openToAdd([
        flow(5, 'Order enrich', chain(5, [callFlowSource(50), callFlow(51, 'SINK', 2)]), { type: 'action' }),
        addFlows[1],
      ]);
      const enrich = fixture.componentInstance.nodes().find(node => node.name === 'Order enrich')!.position;
      answers = [{ role: 'source', name: 'Order intake', editorType: 'visual' }];

      fixture.componentInstance.openNewFlow();
      await settle(fixture);

      expect(created()).toEqual(expect.objectContaining({ name: 'Order intake', type: 'source', x: enrich.x - 400, y: enrich.y }));
    });

    it('fits the Flows into view after an add, not once the user panned or zoomed, and again after Fit', async () => {
      const fixture = openToAdd();
      const canvas = fixture.debugElement.query(By.directive(FCanvasComponent)).injector.get(FCanvasComponent);
      const fitToScreen = jest.spyOn(canvas, 'fitToScreen').mockImplementation(() => undefined);
      const add = async (id: number, name: string): Promise<void> => {
        createFlow.mockImplementationOnce((_id: number, newFlow: NewFlow) => of(createdFlow(id, newFlow)));
        answers = [{ role: 'source', name, editorType: 'visual' }];
        fixture.componentInstance.openNewFlow();
        await settle(fixture);
        TestBed.tick();
      };

      await add(95, 'Order new');
      expect(fitToScreen).toHaveBeenCalledTimes(1);

      // Foblex tells of a pan or a zoom by the user, such as with the wheel or the zoom buttons.
      canvas.fCanvasChange.emit(new FCanvasChangeEvent({ x: 40, y: 0 }, 1));
      await add(96, 'Order newer');
      expect(fitToScreen).toHaveBeenCalledTimes(1);

      fixture.nativeElement.querySelector('button[aria-label="Fit"]').click();
      await add(97, 'Order newest');
      expect(fitToScreen).toHaveBeenCalledTimes(3);
    });

    it('offers a + after each way out of a Source and Action Flow and before an Action and Sink Flow, not on Flows of another Integration or Camel routes', () => {
      const fixture = openToAdd([
        ...addFlows,
        flow(5, 'Order enrich', chain(5, [callFlowSource(50)]), { type: 'action' }),
        flow(6, 'Order lookup', chain(6, [callFlowSource(60)]), { integrationId: 2 }),
        flow(7, 'Order route', [step(70, 'ROUTE', '', { routeId: 100 })], { editorType: 'route', type: 'action' }),
        routing(
          8,
          'Order split',
          'if',
          [[callFlow(83, 'SINK', 6), { rule: 'if', language: 'simple', expression: 'x' }], [queueSink(84, 3)]],
          { type: 'source' },
        ),
      ]);
      const count = (name: string): number[] => [plus(fixture, name, 'before').length, plus(fixture, name, 'after').length];

      expect(count('Order intake')).toEqual([0, 1]);
      expect(count('Order enrich')).toEqual([1, 1]);
      expect(count('Order store')).toEqual([1, 0]);
      expect(count('Order lookup')).toEqual([0, 0]);
      expect(count('Order route')).toEqual([0, 0]);
      expect(count('Order split')).toEqual([0, 2]);
      expect(plus(fixture, 'Order intake', 'after')[0].getAttribute('aria-label')).toBe('Add a Flow that receives from Order intake');
      expect(plus(fixture, 'Order store', 'before')[0].getAttribute('aria-label')).toBe('Add a Flow that sends to Order store');
      // A + where a Channel already leaves or arrives only shows on the card in use.
      expect(plus(fixture, 'Order archive', 'before')[0].classList).toContain('integration-node-add-quiet');
      expect(plus(fixture, 'Order store', 'before')[0].classList).not.toContain('integration-node-add-quiet');
    });

    it('adds a receiver after a Source from its +, joined by the Channel kind chosen, and saves the Channel', async () => {
      const fixture = openToAdd(addFlows, { connections: [broker], ...inDefault });
      const intake = fixture.componentInstance.nodes().find(node => node.name === 'Order intake')!.position;
      answers = [{ role: 'sink', name: 'Order mail', editorType: 'visual', channel: { kind: 'Async' } }];

      await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

      expect(asked[0].instance).toEqual(expect.objectContaining({ roles: ['action', 'sink'], askKind: true, brokers: [broker] }));
      expect(createFlow).toHaveBeenCalledWith(
        1,
        // A row lower when a card stands there, which the position's own tests cover.
        roleFlow({
          name: 'Order mail',
          role: 'sink',
          receiving: { kind: 'Async' },
          position: { x: intake.x + 400, y: expect.any(Number) },
        }),
      );
      expect(channelsShown(fixture)).toContain('Order intake → Order mail: Async');
      expect([saveState(fixture), panelName(fixture), fixture.nativeElement.querySelector('[data-cy="flow-panel"]') !== null]).toEqual([
        '',
        'Order mail',
        true,
      ]);
      // Selecting the + neither selected its own card nor started anything else.
      expect(asked).toHaveLength(1);

      const changedFlows: ChangedFlow[] = saveCanvas.mock.calls[0][2];
      expect(changedFlows.map(({ id }) => id)).toEqual([1]);
      expect(changedFlows[0].steps.map(({ step: saved }) => [saved.componentType, saved.options])).toEqual([
        ['timer', undefined],
        ['flowlink-async', 'transport=async&targetFlowId=99&exchangePattern=InOnly'],
      ]);
    });

    it('leaves the name of the Default Integration out of the names it suggests', async () => {
      const fixture = openToAdd(addFlows, { integration: of({ id: 1, name: 'Default', standalone: true }) });

      await click(fixture, plus(fixture, 'Order archive', 'before')[0]);

      expect(asked[0].instance).toEqual(expect.objectContaining({ integrationId: 1, integrationName: undefined }));
    });

    it('keeps the name of another Integration named default in the names it suggests', async () => {
      const fixture = openToAdd(addFlows, { integration: of({ id: 1, name: ' Default ', standalone: false }) });

      await click(fixture, plus(fixture, 'Order archive', 'before')[0]);

      expect(asked[0].instance).toEqual(expect.objectContaining({ integrationId: 1, integrationName: 'Default' }));
    });

    it('adds a sender before a Sink that has one with the kind fixed to the one it receives', async () => {
      const fixture = openToAdd(addFlows, { connections: [broker] });
      answers = [{ role: 'source', name: 'Webshop intake', editorType: 'visual' }];

      await click(fixture, plus(fixture, 'Order archive', 'before')[0]);

      expect(asked[0].instance).toEqual(
        expect.objectContaining({
          roles: ['source', 'action'],
          askKind: true,
          fixedKind: { kind: 'Queue', reason: 'Every Channel into Order archive is Queue: the receiving Flow sets the kind.' },
        }),
      );
      expect(created()).toEqual(expect.objectContaining({ name: 'Webshop intake', type: 'source' }));
      expect(channelsShown(fixture)).toContain('Webshop intake → Order archive: Queue');
      expect(saveState(fixture)).toBe('Unsaved changes');
    });

    it('adds a sender before a Sink without one in the kind chosen, switching the Sink to it first', async () => {
      const fixture = openToAdd();
      answers = [{ role: 'action', name: 'Order enrich', editorType: 'visual', channel: { kind: 'Async' } }];

      await click(fixture, plus(fixture, 'Order store', 'before')[0]);

      expect(asked[0].instance).toEqual(expect.objectContaining({ roles: ['source', 'action'], askKind: true, kind: 'Sync' }));
      // The new Action Flow has no sender yet, so it receives Sync itself.
      expect(created()).toEqual({ ...roleFlow({ name: 'Order enrich', role: 'action' }), x: expect.any(Number), y: expect.any(Number) });
      expect(channelsShown(fixture)).toContain('Order enrich → Order store: Async');
      expect(asked).toHaveLength(1);
    });

    it('shows why the Flow could not be created, and adds nothing', async () => {
      const fixture = openToAdd();
      createFlow.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'There is a Flow named Order intake already.' } })),
      );
      answers = [{ role: 'sink', name: 'Order intake', editorType: 'visual', channel: { kind: 'Sync' } }];

      await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

      expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('There is a Flow named Order intake already.');
      expect([fixture.componentInstance.nodes().length, channelsShown(fixture), saveState(fixture), panelName(fixture)]).toEqual([
        4,
        ['Order check → Order archive: Queue'],
        '',
        undefined,
      ]);
    });

    it('lets Save, Undo, Refresh and another add wait while the Flow is created, so its Channel is not lost as saved', async () => {
      const fixture = openToAdd(addFlows, inDefault);
      const component = fixture.componentInstance;
      const answer = new Subject<IFlow>();
      createFlow.mockReturnValueOnce(answer);
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-1', position: { x: 40, y: 300 } }]));
      answers = [{ role: 'sink', name: 'Order mail', editorType: 'visual', channel: { kind: 'Async' } }];
      const disabled = (): boolean[] => [
        ...['canvas-save', 'refresh', 'canvas-new-flow'].map(cy => fixture.nativeElement.querySelector(`[data-cy="${cy}"]`).disabled),
        !component.canUndo(),
      ];

      await click(fixture, plus(fixture, 'Order intake', 'after')[0]);
      expect(disabled()).toEqual([true, true, true, true]);
      component.save();
      void component.refresh();
      component.openNewFlow();
      expect([saveCanvas.mock.calls.length, flowQuery.mock.calls.length, asked.length]).toEqual([0, 1, 1]);

      answer.next(createdFlow(99, created()));
      answer.complete();
      await settle(fixture);
      expect(channelsShown(fixture)).toContain('Order intake → Order mail: Async');
      expect(disabled()).toEqual([false, false, false, false]);
      component.save();
      expect(saveCanvas.mock.calls[0][2].map(({ id }: ChangedFlow) => id)).toEqual([1]);
    });

    it('lets Save go on when the Flow could not be created', async () => {
      const fixture = openToAdd();
      const answer = new Subject<IFlow>();
      createFlow.mockReturnValueOnce(answer);
      answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual' }];
      fixture.componentInstance.openNewFlow();
      await settle(fixture);
      expect(fixture.componentInstance.storing()).toBe(true);

      answer.error(new HttpErrorResponse({ status: 500 }));
      await settle(fixture);

      expect(fixture.componentInstance.storing()).toBe(false);
    });

    it('puts the kind of the receiver back when the Channel of a Flow added before it is cancelled, and keeps the Flow', async () => {
      const listener = flow(
        5,
        'Order audit',
        chain(5, [step(50, 'SOURCE', 'activemq', { uri: 'topic:orders', connectionId: 1 }), fileSink(51)]),
      );
      const fixture = openToAdd([...addFlows, listener], { connections: [broker] });
      const storeReceives = (): string | undefined =>
        fixture.componentInstance.nodes().find(node => node.name === 'Order store')!.receives?.kind;
      const channel = { kind: 'Topic', topic: 'orders', connectionId: 1 };
      answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual', channel }];

      await click(fixture, plus(fixture, 'Order store', 'before')[0]);

      expect(asked[1].instance['title']).toBe('Draw this Channel?');
      expect([storeReceives(), channelsShown(fixture), panelName(fixture), saveState(fixture)]).toEqual([
        'Sync',
        ['Order check → Order archive: Queue'],
        'Order webshop',
        '',
      ]);

      fixture.componentInstance.undo();
      fixture.detectChanges();
      expect(nodeNamed(fixture, 'Order webshop')).toBeUndefined();
      expect([storeReceives(), fixture.componentInstance.canUndo(), saveState(fixture)]).toEqual(['Sync', false, 'Unsaved changes']);
    });

    describe('an Action put in between', () => {
      /** Order intake sends Sync messages to Order store. */
      const pair: IFlow[] = [
        flow(1, 'Order intake', chain(1, [timer(10), callFlow(11, 'SINK', 2)]), { type: 'source' }),
        flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      ];
      const enrich = { role: 'action', name: 'Order enrich', editorType: 'visual' };
      const positionOf = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string) =>
        fixture.componentInstance.nodes().find(node => node.name === name)?.position;
      const intakeSink = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
        fixture.componentInstance['flows']()
          .find((f: IFlow) => f.id === 1)!
          .steps!.find((s: IStep) => s.stepType === 'SINK')?.options;

      it('before a Sink: its sender hands over to the new Action, which sends on to the Sink, moved a column right; one undo takes it all back', async () => {
        const fixture = openToAdd(pair);
        const store = positionOf(fixture, 'Order store')!;
        renameIntegration(fixture);
        answers = [enrich];

        await click(fixture, plus(fixture, 'Order store', 'before')[0]);

        expect(createFlow).toHaveBeenCalledWith(
          1,
          roleFlow({ name: 'Order enrich', role: 'action', receiving: { kind: 'Sync' }, position: store }),
        );
        expect(channelsShown(fixture)).toEqual(['Order intake → Order enrich: Sync', 'Order enrich → Order store: Sync']);
        expect(intakeSink(fixture)).toBe('transport=sync&targetFlowId=99');
        expect([positionOf(fixture, 'Order enrich'), positionOf(fixture, 'Order store')]).toEqual([
          store,
          { x: store.x + 400, y: store.y },
        ]);
        expect([shown(fixture.nativeElement, 'canvas-refusal-reason'), saveState(fixture)]).toEqual([undefined, 'Unsaved changes']);

        fixture.componentInstance.undo();
        fixture.detectChanges();
        expect([
          fixture.componentInstance.nodes().map(node => node.name),
          channelsShown(fixture),
          intakeSink(fixture),
          positionOf(fixture, 'Order store'),
          fixture.componentInstance.canUndo(),
        ]).toEqual([['Order intake', 'Order store'], ['Order intake → Order store: Sync'], 'transport=sync&targetFlowId=2', store, false]);
      });

      it('saves the moved Channel, the new one and where the Sink stands now', async () => {
        const fixture = openToAdd(pair);
        const store = positionOf(fixture, 'Order store')!;
        answers = [enrich];

        await click(fixture, plus(fixture, 'Order store', 'before')[0]);

        const [, places, changedFlows] = saveCanvas.mock.calls[0];
        expect((changedFlows as ChangedFlow[]).map(({ id }) => id).sort()).toEqual([1, 99]);
        expect(places.find(({ id }: { id: number }) => id === 2)).toEqual(expect.objectContaining({ x: store.x + 400, y: store.y }));
      });

      it('after a way out that sends to a Flow: with the kind fixed to the one that Flow receives', async () => {
        const fixture = openToAdd(pair);
        const store = positionOf(fixture, 'Order store')!;
        answers = [enrich];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect(asked[0].instance).toEqual(
          expect.objectContaining({
            roles: ['action', 'sink'],
            fixedKind: {
              kind: 'Sync',
              reason:
                'Order intake already sends Sync messages to Order store from here: an Action goes in between them, and a Sink receives them as well, in the same kind.',
            },
          }),
        );
        expect(created()).toEqual(roleFlow({ name: 'Order enrich', role: 'action', receiving: { kind: 'Sync' }, position: store }));
        expect(channelsShown(fixture)).toEqual(['Order intake → Order enrich: Sync', 'Order enrich → Order store: Sync']);
        expect([intakeSink(fixture), positionOf(fixture, 'Order store')]).toEqual([
          'transport=sync&targetFlowId=99',
          { x: store.x + 400, y: store.y },
        ]);
      });

      it('adds a Sink after a way out that sends to a Flow beside it, in the kind fixed, as before', async () => {
        const fixture = openToAdd(pair, inDefault);
        const store = positionOf(fixture, 'Order store')!;
        answers = [{ role: 'sink', name: 'Order mail', editorType: 'visual' }];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect(created()).toEqual(expect.objectContaining({ type: 'sink' }));
        expect(channelsShown(fixture).sort()).toEqual(['Order intake → Order mail: Sync', 'Order intake → Order store: Sync']);
        expect(positionOf(fixture, 'Order store')).toEqual(store);
      });

      it('adds a Source before a Flow that has a sender beside it, moving nothing', async () => {
        const fixture = openToAdd(pair, inDefault);
        const store = positionOf(fixture, 'Order store')!;
        answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual' }];

        await click(fixture, plus(fixture, 'Order store', 'before')[0]);

        expect(channelsShown(fixture)).toEqual(['Order intake → Order store: Sync', 'Order webshop → Order store: Sync']);
        expect([intakeSink(fixture), positionOf(fixture, 'Order store'), shown(fixture.nativeElement, 'canvas-refusal-reason')]).toEqual([
          'transport=sync&targetFlowId=2',
          store,
          undefined,
        ]);
      });

      it('before a Flow that receives from a Topic: adds it beside the sender and says why it stays', async () => {
        const broker: IConnection = { id: 1, name: 'Gateway broker', type: 'activemq' };
        const fixture = openToAdd(
          [
            flow(1, 'Order intake', chain(1, [timer(10), step(11, 'SINK', 'activemq', { uri: 'topic:orders', connectionId: 1 })]), {
              type: 'source',
            }),
            flow(2, 'Order audit', chain(2, [step(20, 'SOURCE', 'activemq', { uri: 'topic:orders', connectionId: 1 }), fileSink(21)]), {
              type: 'sink',
            }),
          ],
          { connections: [broker] },
        );
        const audit = positionOf(fixture, 'Order audit')!;
        answers = [enrich];

        await click(fixture, plus(fixture, 'Order audit', 'before')[0]);

        expect(created()).toEqual({ ...roleFlow({ name: 'Order enrich', role: 'action' }), x: audit.x - 400, y: expect.any(Number) });
        expect(channelsShown(fixture)).toEqual(['Order intake → Order audit: Topic: orders', 'Order enrich → Order audit: Topic: orders']);
        expect([positionOf(fixture, 'Order audit'), shown(fixture.nativeElement, 'canvas-refusal-reason')]).toEqual([
          audit,
          "Order enrich was added before Order audit. A Topic Channel can't be moved, so Order intake still sends to Order audit.",
        ]);
      });
    });

    describe('undoing the add', () => {
      const pressCtrl = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string): void => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
        fixture.detectChanges();
      };
      const names = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
        fixture.componentInstance.nodes().map(node => node.name);

      it('takes a Flow added from the Add menu away again, and Save deletes it after reading its status, which a new Flow has not', async () => {
        // The runtime answers unconfigured for a Flow that was never started.
        const fixture = openToAdd(addFlows, { status: id => of(id === 99 ? 'unconfigured' : 'stopped'), ...inDefault });
        answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual' }];
        fixture.componentInstance.openNewFlow();
        await settle(fixture);
        expect([names(fixture), saveState(fixture)]).toEqual([
          ['Order intake', 'Order store', 'Order archive', 'Order check', 'Order webshop'],
          '',
        ]);

        pressCtrl(fixture, 'z');
        expect([names(fixture), saveState(fixture), panelName(fixture)]).toEqual([
          ['Order intake', 'Order store', 'Order archive', 'Order check'],
          'Unsaved changes',
          undefined,
        ]);
        getFlowStatus.mockClear();

        fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
        fixture.detectChanges();

        const [, places, changedFlows, , , deletedFlows] = saveCanvas.mock.calls[0];
        expect([places.map(({ id }: { id: number }) => id), changedFlows, deletedFlows]).toEqual([[1, 2, 3, 4], [], [99]]);
        expect(getFlowStatus.mock.calls[0]).toEqual([99]);
      });

      it('takes a Flow added from a + away with its Channel and the kind it switched, and brings all back before Save', async () => {
        const fixture = openToAdd(addFlows, inDefault);
        renameIntegration(fixture);
        answers = [{ role: 'action', name: 'Order enrich', editorType: 'visual', channel: { kind: 'Async' } }];
        await click(fixture, plus(fixture, 'Order store', 'before')[0]);
        expect(channelsShown(fixture)).toEqual(['Order check → Order archive: Queue', 'Order enrich → Order store: Async']);

        pressCtrl(fixture, 'z');
        expect([names(fixture), channelsShown(fixture)]).toEqual([
          ['Order intake', 'Order store', 'Order archive', 'Order check'],
          ['Order check → Order archive: Queue'],
        ]);
        expect(fixture.componentInstance.nodes().find(node => node.name === 'Order store')!.receives?.kind).toBe('Sync');

        pressCtrl(fixture, 'y');
        expect(channelsShown(fixture)).toEqual(['Order check → Order archive: Queue', 'Order enrich → Order store: Async']);
        expect(fixture.componentInstance.nodes().find(node => node.name === 'Order store')!.receives?.kind).toBe('Async');

        // Brought back, the new Flow is stored as it is shown, so only the Channel waits for Save.
        fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
        const [, , changedFlows, , , deletedFlows] = saveCanvas.mock.calls[0];
        expect([(changedFlows as ChangedFlow[]).map(({ id }) => id).sort(), deletedFlows]).toEqual([[2, 99], []]);
      });

      it('leaves nothing unsaved when the add is undone and redone', async () => {
        const fixture = openToAdd();
        answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual' }];
        fixture.componentInstance.openNewFlow();
        await settle(fixture);

        pressCtrl(fixture, 'z');
        pressCtrl(fixture, 'y');

        expect([
          names(fixture).at(-1),
          saveState(fixture),
          fixture.nativeElement.querySelector('[data-cy="canvas-save"]').classList.contains('btn-fx-primary'),
        ]).toEqual(['Order webshop', '', false]);
      });
    });

    describe('saving the add', () => {
      const mail = { role: 'sink', name: 'Order mail', editorType: 'visual', channel: { kind: 'Async' } };

      it('saves the Channel of a Flow added from a + on a clean canvas, and keeps its card selected', async () => {
        const fixture = openToAdd(addFlows, inDefault);
        answers = [mail];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect(saveCanvas).toHaveBeenCalledTimes(1);
        expect((saveCanvas.mock.calls[0][2] as ChangedFlow[]).map(({ id }) => id)).toEqual([1]);
        // Read again, without an undo: what is saved can't be undone.
        expect([
          flowQuery.mock.calls.length,
          channelsShown(fixture).sort(),
          saveState(fixture),
          panelName(fixture),
          fixture.componentInstance.canUndo(),
        ]).toEqual([2, ['Order check → Order archive: Queue', 'Order intake → Order mail: Async'], '', 'Order mail', false]);
      });

      it('leaves it unsaved with the changes made before, which were not saved yet', async () => {
        const fixture = openToAdd(addFlows, inDefault);
        renameIntegration(fixture);
        answers = [mail];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect([saveCanvas.mock.calls.length, integrationUpdate.mock.calls.length, saveState(fixture)]).toEqual([0, 0, 'Unsaved changes']);
        expect(channelsShown(fixture)).toContain('Order intake → Order mail: Async');
      });

      it('says why the save failed, and leaves the add unsaved', async () => {
        const fixture = openToAdd(addFlows, inDefault);
        saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500, error: { detail: 'The disk is full.' } })));
        answers = [mail];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect([shown(fixture.nativeElement, 'canvas-save-error'), saveState(fixture), panelName(fixture)]).toEqual([
          'The changes could not be saved. The disk is full.',
          'Unsaved changes',
          'Order mail',
        ]);
      });

      it('leaves it unsaved without a word where Save would be refused, as the user asked for no save', async () => {
        // Not in the Default Integration, Order store is still not connected to the other Flows.
        const fixture = openToAdd();
        answers = [mail];

        await click(fixture, plus(fixture, 'Order intake', 'after')[0]);

        expect([saveCanvas.mock.calls.length, saveState(fixture)]).toEqual([0, 'Unsaved changes']);
        expect(fixture.nativeElement.querySelector('[data-cy="canvas-save-error"]')).toBeNull();
      });

      it('saves nothing for a Flow added without a +, which is stored as it is shown', async () => {
        const fixture = openToAdd();
        answers = [{ role: 'source', name: 'Order webshop', editorType: 'visual' }];

        fixture.componentInstance.openNewFlow();
        await settle(fixture);

        expect([saveCanvas.mock.calls.length, saveState(fixture), panelName(fixture)]).toEqual([0, '', 'Order webshop']);
      });
    });

    describe('an API', () => {
      /** The Handler Flow the server creates for the API's POST / Operation, as a Source where it was asked to stand. */
      const handlerFlow = (_id: number, { x, y }: { x: number; y: number }): IFlow =>
        flow(99, 'Order API', chain(99, [step(9900, 'SOURCE', 'rest'), step(9901, 'SINK', 'setmessage', { options: 'status=200' })]), {
          type: 'source',
          editorType: 'api',
          coordinateX: x,
          coordinateY: y,
        });
      const orderApi: IApiHandler = { ...handler, apiId: 17, apiName: 'Order API', operationId: 18, fullPath: '/order-api' };

      it('creates it with its POST / Operation where a Visual Flow would go, and shows its Handler Flow, from which its API opens', async () => {
        const fixture = openToAdd();
        // An API is a Source, so it goes in the column of the Source Flows.
        const sources = fixture.componentInstance.nodes().filter(node => node.role === 'source');
        const sourceColumn = Math.min(...sources.map(node => node.position.x));
        createApi.mockImplementation((id: number, newApi: { x: number; y: number }) => of(handlerFlow(id, newApi)));
        apiHandlers.mockReturnValue(of({ 6: handler, 99: orderApi }));
        const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
        answers = [{ role: 'source', name: 'Order API', editorType: 'api' }];

        fixture.componentInstance.openNewFlow();
        await settle(fixture);

        expect(createApi).toHaveBeenCalledWith(1, { name: 'Order API', basePath: '/order-api', x: sourceColumn, y: expect.any(Number) });
        expect(createFlow).not.toHaveBeenCalled();
        expect(apiHandlers).toHaveBeenCalledTimes(2);
        expect(shown(nodeNamed(fixture, 'Order API'), 'node-role')).toBe('Source');
        expect(panelName(fixture)).toBe('Order API');
        const panel: HTMLElement = fixture.nativeElement.querySelector('[data-cy="flow-panel"]');
        expect(shown(panel, 'panel-operation')?.replace(/\s+/g, ' ')).toBe('POST /order-api · Order API');
        expect(panel.querySelector('[data-cy="panel-open-api"]')!.getAttribute('href')).toBe('/rest-apis/17?operationId=18&flow=99');
        expect([flowQuery.mock.calls.length, saveState(fixture)]).toEqual([1, '']);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('keeps it on Ctrl+Z, as its Handler Flow cannot be deleted on the canvas', async () => {
        const fixture = openToAdd();
        createApi.mockImplementation((id: number, newApi: { x: number; y: number }) => of(handlerFlow(id, newApi)));
        apiHandlers.mockReturnValue(of({ 6: handler, 99: orderApi }));
        answers = [{ role: 'source', name: 'Order API', editorType: 'api' }];
        fixture.componentInstance.openNewFlow();
        await settle(fixture);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
        fixture.detectChanges();

        expect([nodeNamed(fixture, 'Order API') !== undefined, saveState(fixture), fixture.componentInstance.canUndo()]).toEqual([
          true,
          '',
          false,
        ]);
      });

      it('places it before the Flow whose + added it, without joining it, as its Handler Flow answers with its Response', async () => {
        const fixture = openToAdd();
        const store = fixture.componentInstance.nodes().find(node => node.name === 'Order store')!.position;
        createApi.mockImplementation((id: number, newApi: { x: number; y: number }) => of(handlerFlow(id, newApi)));
        apiHandlers.mockReturnValue(of({ 6: handler, 99: orderApi }));
        answers = [{ role: 'source', name: 'Order API', editorType: 'api' }];

        await click(fixture, plus(fixture, 'Order store', 'before')[0]);

        expect(createApi).toHaveBeenCalledWith(1, expect.objectContaining({ x: store.x - 400 }));
        expect(channelsShown(fixture)).toEqual(['Order check → Order archive: Queue']);
        expect([saveState(fixture), panelName(fixture), shown(fixture.nativeElement, 'canvas-refusal-reason')]).toEqual([
          '',
          'Order API',
          undefined,
        ]);
      });

      it('offers a + after its Response and where it hands over, but none where it answers the request without a Response', () => {
        const tapping = flow(
          98,
          'Order tap',
          [
            step(980, 'SOURCE', 'rest', { links: [outbound('98-981')] }),
            step(981, 'ROUTER', 'wiretap', { links: [inbound('98-981'), outbound('98-982', { rule: 'wiretap' }), outbound('98-983')] }),
            { ...fileSink(982), links: [inbound('98-982')] },
            { ...step(983, 'SINK', 'setmessage', { options: 'status=200' }), links: [inbound('98-983')] },
          ],
          { type: 'source' },
        );
        const unfinished = flow(97, 'Order draft', chain(97, [step(970, 'SOURCE', 'rest')]), { type: 'source' });
        const fixture = openToAdd([...addFlows, handlerFlow(99, { x: 0, y: 0 }), tapping, unfinished], {
          handlers: { 97: orderApi, 98: orderApi, 99: orderApi },
        });

        expect(plus(fixture, 'Order API', 'after').map(add => add.getAttribute('aria-label'))).toEqual([
          'Add a Flow that receives from Order API',
        ]);
        expect(plus(fixture, 'Order tap', 'after').map(add => add.getAttribute('aria-label'))).toEqual([
          'Add a Flow that receives from Order tap, way out wiretap',
          'Add a Flow that receives from Order tap, way out default',
        ]);
        expect(plus(fixture, 'Order draft', 'after')).toEqual([]);
        expect(all(nodeNamed(fixture, 'Order draft'), '[data-cy="way-out-connector"]')).toHaveLength(1);
        expect(plus(fixture, 'Order intake', 'after')).toHaveLength(1);
      });

      it('adds a Flow after its Response over Sync or Async only, called before the Response, and the add saves the Handler Flow with the call', async () => {
        const api = flow(
          96,
          'Order API',
          chain(96, [step(960, 'SOURCE', 'rest'), step(961, 'SINK', 'setmessage', { options: 'status=200' })]),
          {
            type: 'source',
            editorType: 'api',
          },
        );
        const fixture = openToAdd([...addFlows, api], { connections: [broker], handlers: { 96: orderApi }, ...inDefault });
        answers = [{ role: 'action', name: 'Order enrich', editorType: 'visual', channel: { kind: 'Async' } }];

        await click(fixture, plus(fixture, 'Order API', 'after')[0]);

        expect(asked[0].instance).toEqual(
          expect.objectContaining({
            roles: ['action', 'sink'],
            askKind: true,
            kinds: ['Sync', 'Async'],
            kindsReason:
              'Order API waits for the answer of the new Flow before its Response, which a Channel gives over Sync or Async only.',
          }),
        );
        expect(channelsShown(fixture)).toContain('Order API → Order enrich: Async');
        expect(fixture.componentInstance.channels().find(channel => channel.fromName === 'Order API')!.reply).toBe(true);
        expect(shown(nodeNamed(fixture, 'Order API'), 'node-draft')).toBeUndefined();

        const changedFlows: ChangedFlow[] = saveCanvas.mock.calls[0][2];
        expect(changedFlows.map(({ id, draft, deletedStepIds }) => [id, draft, deletedStepIds])).toEqual([[96, false, []]]);
        const [handlerSaved] = changedFlows;
        const keyOf = (id: number | undefined): string => handlerSaved.steps.find(({ step: saved }) => saved.id === id)!.key;
        const call = handlerSaved.steps.find(({ step: saved }) => saved.id === undefined)!;
        expect(call.step).toEqual(
          expect.objectContaining({
            stepType: 'ACTION',
            componentType: 'flowlink-async',
            options: 'transport=async&targetFlowId=99&exchangePattern=InOut',
          }),
        );
        expect(handlerSaved.links.map(({ from, to }) => [from, to])).toEqual([
          [call.key, keyOf(961)],
          [keyOf(960), call.key],
        ]);
      });

      it('shows why the API could not be created, and adds nothing', async () => {
        const fixture = openToAdd();
        createApi.mockReturnValue(
          throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'There is already an API named Order API.' } })),
        );
        answers = [{ role: 'source', name: 'Order API', editorType: 'api' }];

        fixture.componentInstance.openNewFlow();
        await settle(fixture);

        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('There is already an API named Order API.');
        expect([fixture.componentInstance.nodes().length, saveState(fixture), panelName(fixture)]).toEqual([4, '', undefined]);
        expect(apiHandlers).toHaveBeenCalledTimes(1);
      });
    });

    it('creates nothing when the dialog is closed without a choice, and a + neither drags, selects nor opens its card', async () => {
      const fixture = openToAdd();
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
      const button = plus(fixture, 'Order store', 'before')[0];

      await click(fixture, button);
      button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

      expect(createFlow).not.toHaveBeenCalled();
      expect(button.classList).toContain('f-drag-blocker');
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe("a Flow's side panel", () => {
    const panel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="flow-panel"]');
    const href = (root: HTMLElement, cy: string): string | null | undefined =>
      root.querySelector(`[data-cy="${cy}"]`)?.getAttribute('href');
    const click = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement => {
      const node = nodeNamed(fixture, name);
      node.click();
      fixture.detectChanges();
      return panel(fixture)!;
    };

    it("opens on a click with the Flow's name, Flow type, Flow status and editor, and marks the Flow", () => {
      const fixture = open(orderFlows);
      expect(panel(fixture)).toBeNull();

      const shownPanel = click(fixture, 'Order intake');

      expect([shown(shownPanel, 'panel-name'), shown(shownPanel, 'panel-type'), shown(shownPanel, 'panel-status')]).toEqual([
        'Order intake',
        'Visual',
        'Running',
      ]);
      expect(href(shownPanel, 'panel-open-editor')).toBe('/flow/editor/1?mode=edit&editor=flow&id=1&returnTo=%2Fintegrations%2F1');
      expect(shown(shownPanel, 'panel-open-editor')).toBe('Edit Flow');
      expect([href(shownPanel, 'panel-open-api'), href(shownPanel, 'panel-open-mapper')]).toEqual([undefined, undefined]);
      expect(shownPanel.querySelector('[data-cy="panel-create-mapper"]')).toBeNull();
      expect(nodeNamed(fixture, 'Order intake').classList).toContain('integration-node-selected');
      expect(nodeNamed(fixture, 'Order check').classList).not.toContain('integration-node-selected');
    });

    it('switches to the Flow clicked next and marks a Draft', () => {
      const fixture = open(orderFlows);
      click(fixture, 'Order intake');

      const shownPanel = click(fixture, 'Order store');

      expect([shown(shownPanel, 'panel-name'), shown(shownPanel, 'panel-draft')]).toEqual(['Order store', 'Draft']);
    });

    it("shows a Handler Flow's Operation and opens its API at the Operation", () => {
      const fixture = open(orderFlows);
      const shownPanel = click(fixture, 'Create order');

      expect(shown(shownPanel, 'panel-operation')?.replace(/\s+/g, ' ')).toBe('POST /orders · Orders');
      expect(href(shownPanel, 'panel-open-api')).toBe('/rest-apis/7?operationId=8&flow=6');
      expect(shown(shownPanel, 'panel-open-api')).toBe('Open API Designer');
    });

    it('opens each Mapper the Flow uses once, numbered when there are several, from the menu of a Visual Flow', () => {
      const mapper = (id: number, mapperId: number): IStep => step(id, 'ACTION', 'Mapper', { options: `mapperId=${mapperId}` });
      const fixture = open([
        flow(1, 'Order mapping', [timer(10), mapper(11, 21), fileSink(12)]),
        flow(2, 'Order mappings', [timer(20), mapper(21, 31), mapper(22, 32), mapper(23, 31), fileSink(24)]),
        flow(3, 'Order maps', [timer(30), mapper(31, 41), mapper(32, 42), fileSink(33)], { editorType: 'mapper' }),
      ]);
      /** Each Mapper link with its text, its address and whether it is in the menu. */
      const links = (shownPanel: HTMLElement): (string | boolean)[][] =>
        all(shownPanel, '[data-cy="panel-open-mapper"]').map(link => [
          link.textContent!.trim(),
          link.getAttribute('href')!,
          !!link.closest('.dropdown-menu'),
        ]);

      expect(links(click(fixture, 'Order mapping'))).toEqual([['Open mapper', '/mappers/21?flow=1', true]]);
      expect(shown(panel(fixture)!, 'panel-open-editor')).toBe('Edit Flow');
      expect(links(click(fixture, 'Order mappings'))).toEqual([
        ['Open mapper', '/mappers/31?flow=2', true],
        ['Open mapper 2', '/mappers/32?flow=2', true],
      ]);
      // A Mapper Flow leads with its first Mapper; the others stay in the menu.
      expect(links(click(fixture, 'Order maps'))).toEqual([
        ['Open mapper', '/mappers/41?flow=3', false],
        ['Open mapper 2', '/mappers/42?flow=3', true],
      ]);
    });

    describe('creating the Mapper of a Mapper Flow', () => {
      const mapperStep = (id: number, extra: Partial<IStep> = {}): IStep => step(id, 'ACTION', 'mapper', extra);
      /** A Mapper Flow without a Mapper yet, one with its Mapper, a Visual Flow and a Mapper Flow of another Integration. */
      const mapperFlows: IFlow[] = [
        flow(1, 'Order mapping', [timer(10), mapperStep(11), fileSink(12)], { editorType: 'mapper' }),
        flow(2, 'Order mapped', [timer(20), mapperStep(21, { uri: 'Order map', options: 'mapperId=31' }), fileSink(22)], {
          editorType: 'mapper',
        }),
        flow(3, 'Order visual', [timer(30), mapperStep(31), callFlow(32, 'SINK', 4)]),
        flow(4, 'Order lookup mapping', [callFlowSource(40), mapperStep(41), fileSink(42)], { editorType: 'mapper', integrationId: 2 }),
      ];
      const settle = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
        for (let i = 0; i < 20; i++) {
          await Promise.resolve();
        }
        fixture.detectChanges();
      };
      const createButton = (shownPanel: HTMLElement): HTMLButtonElement | null =>
        shownPanel.querySelector('[data-cy="panel-create-mapper"]');
      const create = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
        createButton(click(fixture, 'Order mapping'))!.click();
        await settle(fixture);
      };
      const moveAFlow = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-1', position: { x: 40, y: 300 } }]));
        fixture.detectChanges();
      };
      const attachedSteps = (call = 0): IStep[] => stepsUpdate.mock.calls[call][0];
      let navigate: jest.SpyInstance;

      function openMappers(options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
        const fixture = open(mapperFlows, options);
        navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        return fixture;
      }

      it('is offered only for a Mapper Flow of this Integration whose Mapper Step has no Mapper', () => {
        const fixture = openMappers();

        expect(shown(click(fixture, 'Order mapping'), 'panel-create-mapper')).toBe('Open mapper');
        expect(href(panel(fixture)!, 'panel-open-mapper')).toBeUndefined();
        expect(createButton(click(fixture, 'Order mapped'))).toBeNull();
        expect(href(panel(fixture)!, 'panel-open-mapper')).toBe('/mappers/31?flow=2');
        expect(createButton(click(fixture, 'Order visual'))).toBeNull();
        expect(createButton(click(fixture, 'Order lookup mapping'))).toBeNull();
      });

      it("leads with the Mapper Flow's Mapper, or with creating it, and moves Edit Flow to the top of the menu", () => {
        const fixture = openMappers();
        /** The blue button's action, text and address. */
        const primary = (shownPanel: HTMLElement): (string | null)[] => {
          const button = shownPanel.querySelector('.integration-flow-panel-footer .btn-fx-primary')!;
          return [button.getAttribute('data-cy'), button.textContent!.trim(), button.getAttribute('href')];
        };
        const menu = (shownPanel: HTMLElement): (string | null)[] =>
          all(shownPanel, '.dropdown-menu .dropdown-item').map(item => item.getAttribute('data-cy'));
        const editInMenu = ['panel-open-editor', 'panel-add-system', 'panel-rename', 'panel-delete'];

        const mapped = click(fixture, 'Order mapped');
        expect(primary(mapped)).toEqual(['panel-open-mapper', 'Open mapper', '/mappers/31?flow=2']);
        expect(menu(mapped)).toEqual(editInMenu);
        expect(href(mapped, 'panel-open-editor')).toMatch(/^\/flow\/editor\/2\?/);

        const mapping = click(fixture, 'Order mapping');
        expect(primary(mapping)).toEqual(['panel-create-mapper', 'Open mapper', null]);
        expect(menu(mapping)).toEqual(editInMenu);

        expect(primary(click(fixture, 'Order visual'))).toEqual([
          'panel-open-editor',
          'Edit Flow',
          expect.stringMatching(/^\/flow\/editor\/3\?/),
        ]);
        // Of another Integration, without a Mapper to open: nothing to create it from here, so the Flow is edited.
        expect(primary(click(fixture, 'Order lookup mapping'))).toEqual([
          'panel-open-editor',
          'Edit Flow',
          expect.stringMatching(/^\/flow\/editor\/4\?/),
        ]);
      });

      it('creates an empty Mapper under a free name, attaches it to the Flow read fresh and opens it', async () => {
        const fixture = openMappers();
        mapperQuery.mockReturnValue(of([{ name: 'order mapping mapper' }, { name: 'Order mapping Mapper 2' }]));
        const empty = createEmptyMapping();

        await create(fixture);

        const created: IDataMapping = mapperCreate.mock.calls[0][0];
        expect(created).toEqual({
          name: 'Order mapping Mapper 3',
          description: null,
          sourceMimeType: 'application/json',
          targetMimeType: 'application/json',
          mode: 'visual',
          mappingIr: expect.any(String),
          compiledScript: generateDataSonnet(empty),
          integrationId: 1,
        });
        expect(JSON.parse(created.mappingIr)).toEqual(empty);
        expect(empty.mappings).toEqual([]);
        expect(flowFind).toHaveBeenCalledWith(1);
        expect(attachedSteps()).toEqual([{ ...mapperFlows[0].steps![1], uri: 'Order mapping Mapper 3', options: 'mapperId=55' }]);
        expect(flowUpdate).not.toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith(['/mappers', 55], { queryParams: { flow: 1 } });
        expect([fixture.componentInstance.unsaved(), saveCanvas.mock.calls.length, mapperDelete.mock.calls.length]).toEqual([false, 0, 0]);
        expect(href(panel(fixture)!, 'panel-open-mapper')).toBe('/mappers/55?flow=1');
        expect(createButton(panel(fixture)!)).toBeNull();
      });

      it('is disabled while the Mapper is being stored', async () => {
        const fixture = openMappers();
        const answer = new Subject<IDataMapping>();
        mapperCreate.mockReturnValueOnce(answer);

        await create(fixture);
        expect(createButton(panel(fixture)!)!.disabled).toBe(true);

        answer.next({ ...mapperCreate.mock.calls[0][0], id: 56 });
        answer.complete();
        await settle(fixture);
        expect(navigate).toHaveBeenCalledWith(['/mappers', 56], { queryParams: { flow: 1 } });
        expect(createButton(panel(fixture)!)).toBeNull();
      });

      it('does not refresh while the Mapper is being stored, which would read the Flow without it', async () => {
        const fixture = openMappers();
        mapperCreate.mockReturnValueOnce(NEVER);

        await create(fixture);
        void fixture.componentInstance.refresh();

        expect([fixture.nativeElement.querySelector('[data-cy="refresh"]').disabled, flowQuery.mock.calls.length]).toEqual([true, 1]);
      });

      it.each(['made', 'refused'])('neither opens a Mapper %s once another Integration was opened, nor says why', async outcome => {
        const fixture = openMappers();
        const answer = new Subject<IDataMapping>();
        mapperCreate.mockReturnValueOnce(answer);

        await create(fixture);
        fixture.componentRef.setInput('id', '2');
        fixture.detectChanges();
        if (outcome === 'made') {
          answer.next({ ...mapperCreate.mock.calls[0][0], id: 56 });
        } else {
          answer.error(new HttpErrorResponse({ status: 500 }));
        }
        await settle(fixture);

        expect([stepsUpdate.mock.calls.length, navigate.mock.calls.length]).toEqual([outcome === 'made' ? 1 : 0, 0]);
        expect(fixture.componentInstance.refusal()).toBeUndefined();
      });

      it('saves the canvas first when it has unsaved changes, and creates nothing when that save fails', async () => {
        const fixture = openMappers(inDefault);
        moveAFlow(fixture);
        saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Not now.' } })));

        await create(fixture);
        expect(shown(fixture.nativeElement, 'canvas-save-error')).toBe('The changes could not be saved. Not now.');
        expect([mapperCreate.mock.calls.length, stepsUpdate.mock.calls.length, navigate.mock.calls.length]).toEqual([0, 0, 0]);

        await create(fixture);
        expect(saveCanvas).toHaveBeenCalledTimes(2);
        expect(saveCanvas.mock.invocationCallOrder[1]).toBeLessThan(mapperCreate.mock.invocationCallOrder[0]);
        expect(attachedSteps()[0].options).toBe('mapperId=55');
        expect(navigate).toHaveBeenCalledWith(['/mappers', 55], { queryParams: { flow: 1 } });
        expect(fixture.componentInstance.unsaved()).toBe(false);
      });

      it("says the server's reason and opens nothing when creating the Mapper fails", async () => {
        const fixture = openMappers();
        mapperCreate.mockReturnValueOnce(
          throwError(() => new HttpErrorResponse({ status: 400, error: { detail: "A mapping named 'x' already exists." } })),
        );

        await create(fixture);

        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe("A mapping named 'x' already exists.");
        expect([stepsUpdate.mock.calls.length, navigate.mock.calls.length]).toEqual([0, 0]);
        expect(createButton(panel(fixture)!)!.disabled).toBe(false);
      });

      it('deletes the new Mapper again when attaching it fails, and says so when that fails too', async () => {
        const fixture = openMappers();
        const refused = (): Observable<never> =>
          throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The Flow is locked.' } }));
        stepsUpdate.mockReturnValueOnce(refused());

        await create(fixture);
        expect(mapperDelete).toHaveBeenCalledWith(55);
        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('The Flow is locked.');
        expect(navigate).not.toHaveBeenCalled();

        stepsUpdate.mockReturnValueOnce(refused());
        mapperDelete.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
        await create(fixture);
        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe(
          'The Mapper Order mapping Mapper was created but not attached to Order mapping. The Flow is locked.',
        );
        expect([navigate.mock.calls.length, fixture.componentInstance.unsaved()]).toEqual([0, false]);
      });
    });

    it('names the Integration of a Flow of another Integration, whose editor still leads back to this canvas', () => {
      const fixture = open(orderFlows);
      const shownPanel = click(fixture, 'Order lookup');

      expect(shown(shownPanel, 'panel-integration')).toBe('in Lookup process');
      expect(href(shownPanel, 'panel-open-editor')).toBe('/flow/editor/4?mode=edit&editor=flow&id=4&returnTo=%2Fintegrations%2F1');
    });

    const clickOnce = (target: HTMLElement): boolean => target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const doubleClick = (target: HTMLElement): void => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    };

    it("opens the Flow's editor on a double click", () => {
      const fixture = open(orderFlows);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const node = nodeNamed(fixture, 'Order check');

      clickOnce(node);
      doubleClick(node);

      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith(['/flow/editor', 2], {
        queryParams: { mode: 'edit', editor: 'flow', id: 2, returnTo: '/integrations/1' },
      });
    });

    it('opens the editor of the Flow the first click selected when the second lands on the panel it opened, or on the background', () => {
      const fixture = open(orderFlows);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      clickOnce(nodeNamed(fixture, 'Order check'));
      fixture.detectChanges();
      doubleClick(panel(fixture)!.querySelector('[data-cy="panel-name"]')!);
      expect(navigate).toHaveBeenLastCalledWith(['/flow/editor', 2], expect.anything());

      clickOnce(nodeNamed(fixture, 'Order store'));
      fixture.detectChanges();
      doubleClick(fixture.nativeElement.querySelector('f-flow'));
      expect(navigate).toHaveBeenLastCalledWith(['/flow/editor', 3], expect.anything());
      expect(navigate).toHaveBeenCalledTimes(2);
    });

    it('opens no editor on a double click that started beside every Flow', () => {
      const fixture = open(orderFlows);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      clickOnce(nodeNamed(fixture, 'Order check'));
      fixture.detectChanges();
      const name: HTMLElement = panel(fixture)!.querySelector('[data-cy="panel-name"]')!;

      clickOnce(name);
      doubleClick(name);

      expect(navigate).not.toHaveBeenCalled();
    });

    it('closes with its close button and with Escape', () => {
      const fixture = open(orderFlows);
      click(fixture, 'Order intake').querySelector<HTMLButtonElement>('[data-cy="panel-close"]')!.click();
      fixture.detectChanges();
      expect(panel(fixture)).toBeNull();

      click(fixture, 'Order intake');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(panel(fixture)).toBeNull();
    });

    it('closes only the More actions menu with Escape while it is open, and then the panel', () => {
      const fixture = open(orderFlows);
      click(fixture, 'Order check').querySelector<HTMLButtonElement>('[aria-label="More actions"]')!.click();
      fixture.detectChanges();
      const menu = (): Element | null => document.querySelector('.dropdown-menu.show');
      expect(menu()?.querySelector('[data-cy="panel-rename"]')).not.toBeNull();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect([menu(), panel(fixture) !== null]).toEqual([null, true]);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(panel(fixture)).toBeNull();
    });

    describe('renaming the Flow', () => {
      const field = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLInputElement | null =>
        fixture.nativeElement.querySelector('[data-cy="panel-rename-input"]');
      const renameSave = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement =>
        fixture.nativeElement.querySelector('[data-cy="panel-rename-save"]');

      it('stores the new name at once on the Flow read fresh, and shows it on the card and in the panel', () => {
        const fixture = open(orderFlows);
        const fresh = flow(2, 'Order check', [], { type: 'action' });
        flowFind.mockReturnValueOnce(of(new HttpResponse({ body: fresh })));
        const input = renameField(fixture, 'Order check');
        expect([input.value, document.activeElement === input, shown(panel(fixture)!, 'panel-name')]).toEqual([
          'Order check',
          true,
          undefined,
        ]);

        typeName(fixture, input, '  Order validation ');
        pressOn(fixture, input, 'Enter');

        expect(flowFind).toHaveBeenCalledWith(2);
        expect(flowUpdate).toHaveBeenCalledWith({ ...fresh, name: 'Order validation' });
        expect(field(fixture)).toBeNull();
        expect(shown(panel(fixture)!, 'panel-name')).toBe('Order validation');
        expect(shown(nodeNamed(fixture, 'Order validation'), 'node-type')).toBe('Visual');
        expect(fixture.componentInstance.channels().find(channel => channel.channel.to === 2)?.toName).toBe('Order validation');
        expect([fixture.componentInstance.unsaved(), shown(panel(fixture)!, 'panel-restart')]).toEqual([false, undefined]);
        expect(saveCanvas).not.toHaveBeenCalled();
      });

      it('marks a running Flow to restart, as it keeps its old name in the runtime until then', () => {
        const fixture = open(orderFlows);
        const input = renameField(fixture, 'Order intake');

        typeName(fixture, input, 'Order entry');
        renameSave(fixture).click();
        fixture.detectChanges();

        expect([shown(panel(fixture)!, 'panel-name'), shown(panel(fixture)!, 'panel-restart')]).toEqual([
          'Order entry',
          'Restart to apply',
        ]);
        expect(shown(nodeNamed(fixture, 'Order entry'), 'node-restart')).toBe('Restart to apply');
      });

      it('refuses an empty name and the name of another Flow of the Gateway in any case, without a request', () => {
        const fixture = open(orderFlows);
        const input = renameField(fixture, 'Order check');
        const problem = (): string | undefined => shown(panel(fixture)!, 'panel-rename-problem');

        typeName(fixture, input, '   ');
        pressOn(fixture, input, 'Enter');
        expect([problem(), input.classList.contains('is-invalid'), renameSave(fixture).disabled]).toEqual([
          'Give the Flow a name.',
          true,
          true,
        ]);

        typeName(fixture, input, 'order LOOKUP');
        pressOn(fixture, input, 'Enter');
        expect([problem(), renameSave(fixture).disabled]).toEqual(['There is a Flow named order LOOKUP already.', true]);

        typeName(fixture, input, 'ORDER CHECK');
        expect([problem(), renameSave(fixture).disabled]).toEqual([undefined, false]);
        expect([flowFind, flowUpdate].map(mock => mock.mock.calls.length)).toEqual([0, 0]);
      });

      it("keeps the field with the typed name and says the server's reason when storing fails", () => {
        const fixture = open(orderFlows);
        flowUpdate.mockReturnValueOnce(
          throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The name is too long.' } })),
        );
        const input = renameField(fixture, 'Order check');

        typeName(fixture, input, 'Order validation');
        pressOn(fixture, input, 'Enter');

        expect([field(fixture)?.value, field(fixture)?.readOnly, renameSave(fixture).disabled]).toEqual(['Order validation', false, false]);
        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('The name is too long.');
        expect(shown(nodeNamed(fixture, 'Order check'), 'node-name')).toBe('Order check');
      });

      it('cancels with Escape or Cancel, which leave the panel open', () => {
        const fixture = open(orderFlows);
        const input = renameField(fixture, 'Order check');
        typeName(fixture, input, 'Order validation');

        pressOn(fixture, input, 'Escape');
        expect([field(fixture), shown(panel(fixture)!, 'panel-name')]).toEqual([null, 'Order check']);

        fixture.nativeElement.querySelector('[data-cy="panel-rename"]').click();
        fixture.detectChanges();
        fixture.nativeElement.querySelector('[data-cy="panel-rename-cancel"]').click();
        fixture.detectChanges();
        expect([field(fixture), shown(panel(fixture)!, 'panel-name')]).toEqual([null, 'Order check']);
        expect(flowFind).not.toHaveBeenCalled();
      });

      it('is not offered for a Flow of another Integration', () => {
        const fixture = open(orderFlows);

        expect(click(fixture, 'Order lookup').querySelector('[data-cy="panel-rename"]')).toBeNull();
        expect(click(fixture, 'Order check').querySelector('[data-cy="panel-rename"]')).not.toBeNull();
      });
    });

    it("shows the icon of each Flow's editor type before its type, on the card and in the panel", () => {
      const fixture = open([
        flow(1, 'Order intake', chain(1, [timer(10), fileSink(11)])),
        flow(2, 'Order mapping', chain(2, [timer(20), fileSink(21)]), { editorType: 'mapper' }),
        flow(3, 'Order route', [step(30, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' }),
      ]);
      const names = ['Order intake', 'Order mapping', 'Order route'];
      const icon = (root: HTMLElement, cy: string): (string | null)[] => {
        const shownIcon = root.querySelector(`[data-cy="${cy}"]`)!;
        return [shownIcon.getAttribute('aria-hidden'), shownIcon.querySelector('svg')!.getAttribute('data-icon')];
      };
      const expected = [
        ['true', 'sitemap'],
        ['true', 'wand-magic-sparkles'],
        ['true', 'code'],
      ];

      expect(names.map(name => icon(nodeNamed(fixture, name), 'node-type-icon'))).toEqual(expected);
      expect(names.map(name => icon(click(fixture, name), 'panel-type-icon'))).toEqual(expected);
      expect(shown(panel(fixture)!, 'panel-type')).toBe('Camel route');
    });

    const tooltipOf = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): NgbTooltip =>
      fixture.debugElement
        .queryAll(By.css('[data-cy="integration-node"]'))
        .find(node => node.nativeElement === nodeNamed(fixture, name))!
        .injector.get(NgbTooltip);

    it("shows a Flow's notes on hover of its card and under its name in the panel with an edit button, and Add notes for a Flow without", () => {
      const fixture = open([
        flow(1, 'Order intake', chain(1, [timer(10), fileSink(11)]), { notes: ' Takes orders.\nFrom the webshop. ' }),
        flow(2, 'Order store', chain(2, [timer(20), fileSink(21)]), { notes: '  ' }),
      ]);
      const tooltip = (name: string): NgbTooltip => tooltipOf(fixture, name);

      const noted = nodeNamed(fixture, 'Order intake').querySelector('[data-cy="node-notes"]')!;
      expect([noted.querySelector('fa-icon')!.getAttribute('aria-hidden'), noted.textContent!.trim()]).toEqual(['true', 'Has notes']);
      expect([tooltip('Order intake').ngbTooltip, tooltip('Order intake').disableTooltip]).toEqual([
        'Takes orders.\nFrom the webshop.',
        false,
      ]);
      const shownPanel = click(fixture, 'Order intake');
      expect([shown(shownPanel, 'panel-notes'), shown(shownPanel, 'panel-no-notes')]).toEqual([
        'Takes orders.\nFrom the webshop.',
        undefined,
      ]);
      expect(shownPanel.querySelector('[data-cy="panel-notes-edit"]')!.getAttribute('aria-label')).toBe('Edit notes');
      expect(shownPanel.textContent).not.toContain('Edit the notes in the Flow editor.');

      expect(nodeNamed(fixture, 'Order store').querySelector('[data-cy="node-notes"]')).toBeNull();
      expect(tooltip('Order store').disableTooltip).toBe(true);
      expect([
        shown(click(fixture, 'Order store'), 'panel-notes'),
        shown(panel(fixture)!, 'panel-no-notes'),
        shown(panel(fixture)!, 'panel-notes-edit'),
      ]).toEqual([undefined, undefined, 'Add notes']);
    });

    it('shows the status bar first, then the name, the notes and the facts, with Edit Flow and the menu last', () => {
      const fixture = open([
        flow(1, 'Order intake', chain(1, [timer(10), fileSink(11)]), { notes: 'Takes orders.' }),
        flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      ]);
      const shownPanel = click(fixture, 'Order intake');
      const order = ['panel-status', 'panel-close', 'panel-name', 'panel-notes', 'panel-type', 'panel-role', 'panel-open-editor'];
      const at = (cy: string): HTMLElement => shownPanel.querySelector(`[data-cy="${cy}"]`)!;

      for (let i = 1; i < order.length; i++) {
        expect([order[i - 1], at(order[i - 1]).compareDocumentPosition(at(order[i])) & Node.DOCUMENT_POSITION_FOLLOWING]).toEqual([
          order[i - 1],
          Node.DOCUMENT_POSITION_FOLLOWING,
        ]);
      }
      expect(all(shownPanel, 'dt').map(label => label.textContent!.trim())).toEqual(['Flow type', 'Role']);
      expect(all(shownPanel, '.dropdown-menu .dropdown-item').map(item => item.getAttribute('data-cy'))).toEqual([
        'panel-add-system',
        'panel-rename',
        'panel-delete',
      ]);
      expect(all(click(fixture, 'Order store'), 'dt').map(label => label.textContent!.trim())).toEqual(['Flow type', 'Role', 'Channel']);
    });

    describe('editing the notes', () => {
      const notesField = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLTextAreaElement | null =>
        fixture.nativeElement.querySelector('[data-cy="panel-notes-input"]');
      /** Opens the Flow's panel and turns its notes into a field, as a click on their pencil does. */
      const editNotes = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLTextAreaElement => {
        click(fixture, name).querySelector<HTMLButtonElement>('[data-cy="panel-notes-edit"]')!.click();
        fixture.detectChanges();
        TestBed.tick();
        return notesField(fixture)!;
      };
      const typeNotes = (fixture: ComponentFixture<IntegrationCanvasComponent>, field: HTMLTextAreaElement, notes: string): void => {
        field.value = notes;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };
      const pressCtrl = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string, target: EventTarget = document): boolean => {
        const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        fixture.detectChanges();
        return event.defaultPrevented;
      };
      /** A Source that sends nothing yet and a Sync receiver, so a Channel can be drawn between them. */
      const notesFlows: IFlow[] = [
        flow(1, 'Order intake', chain(1, [timer(10)]), { type: 'source', notes: 'Takes orders.' }),
        flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      ];

      it('stores the notes at once on the Flow read fresh with Ctrl+Enter or Save, and shows them on the card and in the panel', () => {
        const fixture = open(notesFlows);
        const fresh = flow(2, 'Order store', [], { type: 'sink' });
        flowFind.mockReturnValueOnce(of(new HttpResponse({ body: fresh })));
        const field = editNotes(fixture, 'Order store');
        expect([field.value, document.activeElement === field, shown(panel(fixture)!, 'panel-no-notes')]).toEqual(['', true, undefined]);

        typeNotes(fixture, field, 'Stores orders.\nIn the ERP.');
        pressCtrl(fixture, 'Enter', field);

        expect(flowFind).toHaveBeenCalledWith(2);
        expect(flowUpdate).toHaveBeenCalledWith({ ...fresh, notes: 'Stores orders.\nIn the ERP.' });
        expect([notesField(fixture), shown(panel(fixture)!, 'panel-notes')]).toEqual([null, 'Stores orders.\nIn the ERP.']);
        expect(nodeNamed(fixture, 'Order store').querySelector('[data-cy="node-notes"]')).not.toBeNull();
        expect([tooltipOf(fixture, 'Order store').ngbTooltip, tooltipOf(fixture, 'Order store').disableTooltip]).toEqual([
          'Stores orders.\nIn the ERP.',
          false,
        ]);
        expect([fixture.componentInstance.unsaved(), saveCanvas.mock.calls.length]).toEqual([false, 0]);

        const again = editNotes(fixture, 'Order intake');
        expect(again.value).toBe('Takes orders.');
        typeNotes(fixture, again, '');
        fixture.nativeElement.querySelector('[data-cy="panel-notes-save"]').click();
        fixture.detectChanges();
        expect(flowUpdate).toHaveBeenLastCalledWith({ ...notesFlows[0], notes: '' });
        expect([
          shown(panel(fixture)!, 'panel-notes'),
          shown(panel(fixture)!, 'panel-notes-edit'),
          nodeNamed(fixture, 'Order intake').querySelector('[data-cy="node-notes"]'),
        ]).toEqual([undefined, 'Add notes', null]);
      });

      it('keeps the unsaved canvas changes unsaved, and no Ctrl+Z brings back the old notes', () => {
        const fixture = open(notesFlows);
        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        draggable.fCreateConnection.emit(new FCreateConnectionEvent('way-10', 'in-2', { x: 0, y: 0 }));
        fixture.detectChanges();
        const channelsShown = (): string[] =>
          fixture.componentInstance.channels().map(channel => `${channel.fromName} → ${channel.toName}`);

        const field = editNotes(fixture, 'Order intake');
        typeNotes(fixture, field, 'Takes orders from the webshop.');
        pressCtrl(fixture, 'Enter', field);
        expect([channelsShown(), fixture.componentInstance.unsaved()]).toEqual([['Order intake → Order store'], true]);

        pressCtrl(fixture, 'z');
        expect([channelsShown(), fixture.componentInstance.unsaved(), shown(panel(fixture)!, 'panel-notes')]).toEqual([
          [],
          false,
          'Takes orders from the webshop.',
        ]);
        pressCtrl(fixture, 'y');
        expect([channelsShown(), shown(panel(fixture)!, 'panel-notes')]).toEqual([
          ['Order intake → Order store'],
          'Takes orders from the webshop.',
        ]);

        fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
        const changedFlows: ChangedFlow[] = saveCanvas.mock.calls[0][2];
        expect(changedFlows.map(({ id }) => id)).toEqual([1]);
      });

      it('cancels with Escape or Cancel, which leave the panel open, and keeps Delete and Ctrl+Z from the canvas while typing', () => {
        const fixture = open(notesFlows, { status: () => of('stopped') });
        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        draggable.fCreateConnection.emit(new FCreateConnectionEvent('way-10', 'in-2', { x: 0, y: 0 }));
        fixture.detectChanges();
        const field = editNotes(fixture, 'Order intake');
        typeNotes(fixture, field, 'Something else');

        pressOn(fixture, field, 'Delete');
        expect(pressCtrl(fixture, 'z', field)).toBe(false);
        expect([fixture.componentInstance.nodes().length, fixture.componentInstance.channels().length]).toEqual([2, 1]);

        pressOn(fixture, field, 'Escape');
        expect([notesField(fixture), shown(panel(fixture)!, 'panel-name'), shown(panel(fixture)!, 'panel-notes')]).toEqual([
          null,
          'Order intake',
          'Takes orders.',
        ]);

        editNotes(fixture, 'Order intake');
        fixture.nativeElement.querySelector('[data-cy="panel-notes-cancel"]').click();
        fixture.detectChanges();
        expect([notesField(fixture), shown(panel(fixture)!, 'panel-notes')]).toEqual([null, 'Takes orders.']);
        expect([flowFind, flowUpdate].map(mock => mock.mock.calls.length)).toEqual([0, 0]);
      });

      it("keeps the field with the typed notes and says the server's reason when storing fails", () => {
        const fixture = open(notesFlows);
        flowUpdate.mockReturnValueOnce(
          throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'The notes are too long.' } })),
        );
        const field = editNotes(fixture, 'Order intake');

        typeNotes(fixture, field, 'Takes orders from the webshop.');
        fixture.nativeElement.querySelector('[data-cy="panel-notes-save"]').click();
        fixture.detectChanges();

        expect([notesField(fixture)?.value, notesField(fixture)?.readOnly]).toEqual(['Takes orders from the webshop.', false]);
        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('The notes are too long.');
        expect(tooltipOf(fixture, 'Order intake').ngbTooltip).toBe('Takes orders.');
      });

      it('is not offered for a Flow of another Integration', () => {
        const fixture = open(orderFlows);

        expect(click(fixture, 'Order lookup').querySelector('[data-cy="panel-notes-edit"]')).toBeNull();
        expect(shown(panel(fixture)!, 'panel-no-notes')).toBe('No notes');
      });
    });

    it('stays open after a Refresh while the Flow is drawn, and closes once it is gone', () => {
      const fixture = open(orderFlows);
      click(fixture, 'Order store');

      fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
      fixture.detectChanges();
      expect(shown(panel(fixture)!, 'panel-name')).toBe('Order store');

      flowQuery.mockReturnValue(of(new HttpResponse({ body: orderFlows.filter(other => other.id !== 3) })));
      fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
      fixture.detectChanges();
      expect(panel(fixture)).toBeNull();
    });

    it('opens from the keyboard on a Flow named for screen readers', () => {
      const fixture = open(orderFlows);
      const node = nodeNamed(fixture, 'Order check');

      expect([node.getAttribute('tabindex'), node.getAttribute('aria-label')]).toEqual(['0', 'Flow Order check']);
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      fixture.detectChanges();

      expect(shown(panel(fixture)!, 'panel-name')).toBe('Order check');
    });

    it('does not open when a pan started on the Flow, which moved along with the pointer', () => {
      const fixture = open(orderFlows);
      const node = nodeNamed(fixture, 'Order check');
      const press = (x: number, y: number): boolean => node.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y }));
      const release = (x: number, y: number): boolean => node.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y }));

      press(100, 100);
      release(100, 28);
      fixture.detectChanges();
      expect(panel(fixture)).toBeNull();

      press(100, 100);
      release(102, 101);
      fixture.detectChanges();
      expect(shown(panel(fixture)!, 'panel-name')).toBe('Order check');
    });

    it('brings a Flow the panel would hide into view at the same zoom, and leaves one in full view where it is', () => {
      const fixture = open(orderFlows);
      const canvas = fixture.debugElement.query(By.directive(FCanvasComponent)).injector.get(FCanvasComponent);
      const center = jest.spyOn(canvas, 'centerGroupOrNode').mockImplementation(() => undefined);
      const box = (left: number, width: number) => ({ left, right: left + width, top: 40, bottom: 136, width, height: 96 }) as DOMRect;
      jest.spyOn(fixture.nativeElement.querySelector('.integration-canvas-area'), 'getBoundingClientRect').mockReturnValue(box(0, 455));
      jest.spyOn(nodeNamed(fixture, 'Order intake'), 'getBoundingClientRect').mockReturnValue(box(40, 220));
      jest.spyOn(nodeNamed(fixture, 'Order queue'), 'getBoundingClientRect').mockReturnValue(box(400, 220));

      click(fixture, 'Order intake');
      expect(center).not.toHaveBeenCalled();

      click(fixture, 'Order queue');
      // Without fCanvasChange, so the canvas still fits the view by itself.
      expect(center).toHaveBeenCalledWith('flow-7', true, false);
    });

    it('fits the Flows into view when the canvas area changes size, until the user moves the view', () => {
      const stub = (globalThis as any).ResizeObserver;
      const watched: { area: Element; changed: () => void }[] = [];
      (globalThis as any).ResizeObserver = class {
        constructor(private readonly changed: () => void) {}
        observe(area: Element): void {
          watched.push({ area, changed: this.changed });
        }
        unobserve(): void {}
        disconnect(): void {}
      };
      try {
        const fixture = open(orderFlows);
        // As Foblex does once the first picture is drawn; a second time changes nothing.
        fixture.componentInstance.onFullRendered();
        const canvas = fixture.debugElement.query(By.directive(FCanvasComponent)).injector.get(FCanvasComponent);
        const fitToScreen = jest.spyOn(canvas, 'fitToScreen').mockImplementation(() => undefined);
        // Other parts of the page may watch their own elements.
        const areaWatched = watched.filter(({ area }) => area === fixture.nativeElement.querySelector('.integration-canvas-area'));
        const resized = (): void => {
          areaWatched[0].changed();
          TestBed.tick();
        };
        expect(areaWatched.length).toBe(1);

        // The Flow panel opens and narrows the canvas.
        click(fixture, 'Order intake');
        resized();
        expect(fitToScreen).toHaveBeenCalledTimes(1);

        canvas.fCanvasChange.emit(new FCanvasChangeEvent({ x: 40, y: 0 }, 1));
        resized();
        expect(fitToScreen).toHaveBeenCalledTimes(1);

        fixture.componentInstance.fit();
        resized();
        expect(fitToScreen).toHaveBeenCalledTimes(3);

        fixture.destroy();
      } finally {
        (globalThis as any).ResizeObserver = stub;
      }
    });

    it('has no Start or Stop in Design: Test starts and stops a Flow, as in the Flow editor', () => {
      const fixture = open(orderFlows);

      const shownPanel = click(fixture, 'Order queue');

      expect([shown(shownPanel, 'panel-status'), shownPanel.querySelector('jhi-status-controls')]).toEqual(['Stopped', null]);
    });
  });

  describe("Test's Tester", () => {
    const openTest = (flows: IFlow[], options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> =>
      open(flows, { view: 'test', ...options });
    const tester = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement =>
      fixture.nativeElement.querySelector('[data-cy="integration-test-panel"]');
    const select = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): void => {
      nodeNamed(fixture, name).click();
      fixture.detectChanges();
    };
    /** The Flow's controls in the Flow editor's Tester, each with whether it is disabled. */
    const controls = (fixture: ComponentFixture<IntegrationCanvasComponent>): [string, boolean][] =>
      all(tester(fixture), 'jhi-flow-test-panel jhi-status-controls button').map(button => [
        button.getAttribute('aria-label')!,
        (button as HTMLButtonElement).disabled,
      ]);
    const press = (fixture: ComponentFixture<IntegrationCanvasComponent>, label: string): void => {
      tester(fixture).querySelector<HTMLButtonElement>(`jhi-flow-test-panel jhi-status-controls button[aria-label="${label}"]`)!.click();
      fixture.detectChanges();
    };
    const cardStatus = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): string | undefined =>
      shown(nodeNamed(fixture, name), 'node-status');
    const failure = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] | undefined => {
      const block = tester(fixture).querySelector('[data-cy="tester-failure"]');
      return block ? [block.getAttribute('role')!, ...all(block as HTMLElement, 'div').map(line => line.textContent!.trim())] : undefined;
    };
    const refresh = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
      fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
      fixture.detectChanges();
    };

    it('lists the Flows of this Integration, and tests a Flow selected on the canvas or in the list until Escape', () => {
      const fixture = openTest(orderFlows);
      const flowTester = (): FlowTestPanelComponent | undefined =>
        fixture.debugElement.query(By.directive(FlowTestPanelComponent))?.componentInstance;

      expect(all(tester(fixture), '[data-cy="tester-flow-name"]').map(name => name.textContent!.trim())).toEqual([
        'Create order',
        'Order audit',
        'Order check',
        'Order intake',
        'Order queue',
        'Order store',
      ]);

      select(fixture, 'Order intake');
      expect([flowTester()!.flowId(), flowTester()!.flowName(), flowTester()!.graph()!.flowId]).toEqual([1, 'Order intake', 1]);
      expect(nodeNamed(fixture, 'Order intake').classList).toContain('integration-node-selected');

      pressOn(fixture, fixture.nativeElement.querySelector('#field_integrationName'), 'Escape');
      expect(flowTester()!.flowName()).toBe('Order intake');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect([fixture.componentInstance.selectedId(), flowTester()]).toEqual([undefined, undefined]);

      all(tester(fixture), '[data-cy="tester-flow"]')[2].click();
      fixture.detectChanges();
      expect(flowTester()!.flowName()).toBe('Order check');
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
    });

    it('says a Draft is one, and leaves a Camel route Flow to its own editor', () => {
      const route = flow(8, 'Order route', [step(80, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' });
      const fixture = openTest([...orderFlows, route]);

      select(fixture, 'Order store');
      expect(fixture.debugElement.query(By.directive(FlowTestPanelComponent)).componentInstance.draftReason()).toEqual(expect.any(String));

      select(fixture, 'Order route');
      expect(shown(tester(fixture), 'tester-other-editor')).toBe('Order route is tested in its own editor.');
      expect(tester(fixture).querySelector('[data-cy="tester-open-test"]')!.getAttribute('href')).toBe(
        '/flow/editor/8?mode=edit&editor=route&id=8&returnTo=%2Fintegrations%2F1%3Fview%3Dtest&view=test',
      );
    });

    it('offers the controls of the Flow editor for the Flow status', () => {
      const fixture = openTest(orderFlows);

      select(fixture, 'Order queue');
      expect(controls(fixture)).toEqual([
        ['Start', false],
        ['Pause', true],
        ['Stop', true],
      ]);

      select(fixture, 'Order intake');
      expect(controls(fixture)).toEqual([
        ['Pause', false],
        ['Stop', false],
        ['Restart', false],
      ]);
    });

    it("doesn't let a Draft start, and still lets it stop", () => {
      const fixture = openTest(orderFlows);
      select(fixture, 'Order store');
      expect(controls(fixture)[0]).toEqual(['Start', true]);

      getFlowStatus.mockImplementation(() => of(new HttpResponse({ body: 'started' })));
      refresh(fixture);
      expect(controls(fixture)).toEqual([
        ['Pause', false],
        ['Stop', false],
        ['Restart', false],
      ]);
    });

    it('offers nothing while the Flow status is not known yet', () => {
      const fixture = openTest(orderFlows, { status: () => NEVER });

      select(fixture, 'Order queue');

      expect(controls(fixture).every(([, disabled]) => disabled)).toBe(true);
    });

    it('makes the calls of a Flows row, and shows the new Flow status at once in the Tester and on the card', () => {
      const fixture = openTest(orderFlows);
      select(fixture, 'Order queue');

      press(fixture, 'Start');
      expect(calls).toEqual(['configure 7', 'applyTrace 7', 'start 7']);
      expect([cardStatus(fixture, 'Order queue'), controls(fixture)[0]]).toEqual(['Running', ['Pause', false]]);

      press(fixture, 'Pause');
      expect(calls.slice(3)).toEqual(['pause 7']);
      expect(cardStatus(fixture, 'Order queue')).toBe('Paused');

      press(fixture, 'Resume');
      expect(calls.slice(4)).toEqual(['configure 7', 'resume 7']);

      press(fixture, 'Restart');
      expect(calls.slice(6)).toEqual(['configure 7', 'applyTrace 7', 'restart 7']);

      press(fixture, 'Stop');
      expect(calls.slice(9)).toEqual(['removeCollector 7', 'stop 7']);
      expect(cardStatus(fixture, 'Order queue')).toBe('Stopped');
      // Only when the status is read every 10 seconds, not after an action.
      expect(getFlowStatus).toHaveBeenCalledTimes(orderFlows.length);
    });

    it("is busy while the call runs, ignores a status read meanwhile, and shows another Flow's own state", () => {
      jest.useFakeTimers();
      try {
        const fixture = openTest(orderFlows);
        const answer = new Subject<HttpResponse<string>>();
        answers['start 7'] = () => answer;
        select(fixture, 'Order queue');

        press(fixture, 'Start');
        expect(controls(fixture).every(([, disabled]) => disabled)).toBe(true);

        getFlowStatus.mockImplementation(() => of(new HttpResponse({ body: 'suspended' })));
        jest.advanceTimersByTime(10000);
        fixture.detectChanges();
        expect(cardStatus(fixture, 'Order queue')).toBe('Stopped');

        select(fixture, 'Order intake');
        expect(controls(fixture)).toEqual([
          ['Resume', false],
          ['Stop', false],
          ['Restart', false],
        ]);

        answer.next(new HttpResponse({ body: '{"flow":{"event":"started"}}' }));
        answer.complete();
        fixture.detectChanges();
        expect(cardStatus(fixture, 'Order queue')).toBe('Running');
      } finally {
        jest.useRealTimers();
      }
    });

    it('shows Error and why when the answer reports a failure, keeps it while the Flow is read as stopped, and clears it on Start', () => {
      const fixture = openTest(orderFlows);
      answers['start 7'] = () =>
        of(
          new HttpResponse({
            body: JSON.stringify({
              flow: {
                status: 'error',
                installed: { total: 3, failed: 2 },
                steps: [
                  { id: 22, uri: 'activemq:topic:orders', status: 'error', message: 'Connection refused' },
                  { id: 21, status: 'error', message: 'No such Flow' },
                ],
              },
            }),
          }),
        );
      select(fixture, 'Order queue');

      press(fixture, 'Start');
      expect(cardStatus(fixture, 'Order queue')).toBe('Error');
      expect(failure(fixture)).toEqual([
        'alert',
        '2 of 3 Steps failed to start.',
        'activemq:topic:orders: Connection refused',
        'No such Flow',
      ]);

      refresh(fixture);
      expect([cardStatus(fixture, 'Order queue'), failure(fixture)?.[1]]).toEqual(['Error', '2 of 3 Steps failed to start.']);

      delete answers['start 7'];
      press(fixture, 'Start');
      expect([cardStatus(fixture, 'Order queue'), failure(fixture)]).toEqual(['Running', undefined]);
    });

    it('shows Error and why when the call fails', () => {
      const fixture = openTest(orderFlows);
      answers['configure 7'] = () => throwError(() => new HttpErrorResponse({ status: 500, error: 'The runtime is not reachable.' }));
      select(fixture, 'Order queue');

      press(fixture, 'Start');

      expect(calls).toEqual(['configure 7']);
      expect([cardStatus(fixture, 'Order queue'), failure(fixture)]).toEqual(['Error', ['alert', 'The runtime is not reachable.']]);
      expect(controls(fixture)[0]).toEqual(['Start', false]);
    });

    it('starts a Flow of another Integration too', () => {
      const fixture = openTest(orderFlows);
      select(fixture, 'Order lookup');

      press(fixture, 'Start');

      expect(calls).toEqual(['configure 4', 'applyTrace 4', 'start 4']);
      expect(cardStatus(fixture, 'Order lookup')).toBe('Running');
    });

    it('starts a stopped Flow on Run, and then sends the message through it', () => {
      const fixture = openTest(orderFlows);
      select(fixture, 'Order queue');

      tester(fixture).querySelector<HTMLButtonElement>('[data-cy="test-run"]')!.click();

      expect(calls).toEqual(['configure 7', 'applyTrace 7', 'start 7']);
      expect(testRun).toHaveBeenCalledWith(7, expect.objectContaining({ body: '' }));
    });

    it("sends a message into a Source Flow, reads the stats again at once, and shows each Flow's counts in the list, not on the cards", () => {
      // Every Flow runs, so Run doesn't start the Integration first.
      const fixture = openTest(orderFlows, { status: () => of('started') });
      const counts = (): (string | undefined)[][] =>
        all(tester(fixture), '[data-cy="tester-flow"]').map(row => [shown(row, 'tester-flow-name'), shown(row, 'tester-flow-counts')]);
      const choice = tester(fixture).querySelector<HTMLSelectElement>('[data-cy="tester-source"]')!;

      expect(Array.from(choice.options).map(option => option.textContent!.trim())).toEqual(['Create order', 'Order intake']);
      expect(counts()).toEqual([
        ['Create order', undefined],
        ['Order audit', undefined],
        ['Order check', undefined],
        ['Order intake', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order queue', undefined],
        ['Order store', undefined],
      ]);
      expect(all(fixture.nativeElement, '[data-cy="integration-node"]').some(card => card.textContent!.includes('Completed'))).toBe(false);

      choice.value = '1';
      choice.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      getFlowStats.mockClear();
      testRun.mockReturnValue(of({ runId: 'r1', status: 'completed', durationMillis: 5, response: null, steps: [] }));
      tester(fixture).querySelector<HTMLButtonElement>('[data-cy="tester-run"]')!.click();
      fixture.detectChanges();

      expect(testRun).toHaveBeenCalledWith(1, { entryStepId: '11', body: '', headers: {} });
      expect(getFlowStats.mock.calls.map(([id]) => id)).toEqual([1, 2, 3, 5, 6, 7]);
      expect(shown(tester(fixture), 'tester-summary')).toContain('Passed');
    });
  });

  describe('the Integration status in the header and its actions in the Tester', () => {
    /** Order intake sends to Order store, which sends to Order lookup of another Integration. */
    const runFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10), callFlow(11, 'SINK', 2)])),
      flow(2, 'Order store', chain(2, [callFlowSource(20), callFlow(21, 'SINK', 3)])),
      flow(3, 'Order lookup', chain(3, [callFlowSource(30), fileSink(31)]), { integrationId: 2 }),
    ];
    const openTest = (flows: IFlow[], options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> =>
      open(flows, { view: 'test', ...options });
    const header = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement =>
      fixture.nativeElement.querySelector('.integration-canvas-header');
    const tester = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement =>
      fixture.nativeElement.querySelector('[data-cy="integration-test-panel"]');
    /** The header's Integration status, or its progress while an action runs. */
    const state = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
      shown(header(fixture), 'integration-state') ?? shown(header(fixture), 'integration-progress');
    const buttons = (fixture: ComponentFixture<IntegrationCanvasComponent>): [string, boolean][] =>
      all(tester(fixture), '[data-cy="integration-actions"] button[aria-label]:not([aria-label="More actions"])').map(button => [
        button.getAttribute('aria-label')!,
        (button as HTMLButtonElement).disabled,
      ]);
    const menu = (fixture: ComponentFixture<IntegrationCanvasComponent>): [string, boolean, string][] =>
      all(tester(fixture), '[data-cy="integration-actions"] [ngbDropdownItem]').map(item => [
        item.textContent!.trim(),
        (item as HTMLButtonElement).disabled,
        item.title,
      ]);
    const press = (fixture: ComponentFixture<IntegrationCanvasComponent>, label: string): void => {
      all(tester(fixture), '[data-cy="integration-actions"] button, [data-cy="integration-actions"] [ngbDropdownItem]')
        .find(button => button.getAttribute('aria-label') === label || button.textContent!.trim() === label)!
        .click();
      fixture.detectChanges();
    };
    const tooltip = (fixture: ComponentFixture<IntegrationCanvasComponent>): NgbTooltip =>
      fixture.debugElement.query(By.css('[data-cy="integration-actions"]')).injector.get(NgbTooltip);
    const spyOnRun = (): jest.SpyInstance => jest.spyOn(TestBed.inject(IntegrationFlowsService), 'run');

    it('shows only the status in the header, in Design and on both tabs of Test', () => {
      const fixture = open(runFlows);
      expect([state(fixture), fixture.nativeElement.querySelector('[data-cy="integration-actions"]')]).toEqual(['1 of 2 running', null]);

      fixture.componentRef.setInput('view', 'test');
      fixture.detectChanges();
      expect([state(fixture), header(fixture).querySelector('[data-cy="integration-actions"]'), buttons(fixture)]).toEqual([
        '1 of 2 running',
        null,
        [['Start', false]],
      ]);

      fixture.componentRef.setInput('tab', 'stats');
      fixture.detectChanges();
      expect([state(fixture), fixture.nativeElement.querySelector('[data-cy="integration-actions"]')]).toEqual(['1 of 2 running', null]);
    });

    it('sums up the Flow statuses of its own Flows only, and offers the actions of its tile', () => {
      const fixture = openTest(runFlows);
      expect([state(fixture), buttons(fixture), menu(fixture)]).toEqual([
        '1 of 2 running',
        [['Start', false]],
        [
          ['Stop', false, ''],
          ['Pause', false, ''],
          ['Restart', false, ''],
        ],
      ]);
      expect(
        header(fixture)
          .querySelector('[data-cy="integration-state"].flow-editor-header__state .flow-editor-header__state-dot')!
          .getAttribute('data-tone'),
      ).toBe('default');
    });

    it('says Stopped and offers only Start while its own Flows are stopped, whatever a Flow of another Integration does', () => {
      const fixture = openTest(runFlows, { status: id => of(id === 3 ? 'started' : 'stopped') });

      expect([state(fixture), buttons(fixture), menu(fixture)]).toEqual(['Stopped', [['Start', false]], []]);
      expect(tester(fixture).querySelector('.table-fx-overflow')!.classList).toContain('d-none');
    });

    it('offers Stop beside it, and Pause and Restart in its menu, for a running Integration', () => {
      const fixture = openTest(runFlows, { status: () => of('started') });

      expect([state(fixture), buttons(fixture), menu(fixture)]).toEqual([
        'Running',
        [['Stop', false]],
        [
          ['Pause', false, ''],
          ['Restart', false, ''],
        ],
      ]);
      expect(tester(fixture).querySelector('.table-fx-overflow')!.classList).not.toContain('d-none');
    });

    it('runs the action on its own Flows as saved, shows its progress, then says what it did and reads the Flow statuses again', () => {
      const fixture = openTest(runFlows);
      const progress = new Subject<IntegrationRun>();
      const run = spyOnRun().mockReturnValue(progress);

      press(fixture, 'Start');
      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.calls[0][0]).toBe('start');
      expect(run.mock.calls[0][1].map((own: IntegrationFlowState) => [own.design, own.status, own.draft])).toEqual([
        [runFlows[0], 'active', false],
        [runFlows[1], 'inactive', false],
      ]);

      progress.next({ done: 0, total: 1 });
      fixture.detectChanges();
      expect([state(fixture), shown(tester(fixture), 'tester-progress'), buttons(fixture)]).toEqual([
        'Starting… 0 of 1',
        'Starting… 0 of 1',
        [['Start', true]],
      ]);

      getFlowStatus.mockClear();
      getFlowStatus.mockImplementation(() => of(new HttpResponse({ body: 'started' })));
      const store = run.mock.calls[0][1][1];
      progress.next({ done: 1, total: 1, outcome: { done: [store], failed: [], skipped: [] } });
      progress.complete();
      fixture.detectChanges();
      const message = fixture.nativeElement.querySelector('[data-cy="integration-message"]');
      expect([message.textContent.trim(), message.classList.contains('alert-success'), message.getAttribute('role')]).toEqual([
        'Order process: started 1 Flow.',
        true,
        'status',
      ]);
      expect(getFlowStatus).toHaveBeenCalledTimes(runFlows.length);
      expect([state(fixture), buttons(fixture)]).toEqual(['Running', [['Stop', false]]]);
    });

    it('shows a failed outcome as failed, with why each Flow failed and a link to its editor that leads back here', () => {
      const decrypt = "Could not decrypt the 'password' of connection 'Gateway broker'. Enter the value again and reinstall the flow.";
      const fixture = openTest(runFlows);
      const run = spyOnRun();
      run.mockImplementation((_action, flows: IntegrationFlowState[]) =>
        of({ done: 1, total: 1, outcome: { done: [], failed: [{ ...flows[1], reason: decrypt }], skipped: [] } }),
      );

      press(fixture, 'Start');

      const message = fixture.nativeElement.querySelector('[data-cy="integration-message"]');
      expect([
        message.querySelector('[data-cy="integration-message-text"]').textContent,
        message.classList.contains('alert-danger'),
        message.getAttribute('role'),
      ]).toEqual(['Order process: started 0 Flows. 1 did not start: Order store.', true, 'alert']);
      const failed: HTMLElement[] = all(message, '[data-cy="integration-message-flows"] li');
      expect(failed.map(item => item.textContent!.trim().replace(/\s+/g, ' '))).toEqual([`Order store: ${decrypt}`]);
      const href = failed[0].querySelector('a')!.getAttribute('href')!;
      expect(href).toContain('/flow/editor/2?');
      expect(decodeURIComponent(href)).toContain('returnTo=/integrations/1');
    });

    it("starts the whole Integration on the Tester's Run while a Flow is stopped, and sends the message once none failed", () => {
      const fixture = openTest(runFlows);
      const progress = new Subject<IntegrationRun>();
      const run = spyOnRun().mockReturnValue(progress);

      tester(fixture).querySelector<HTMLButtonElement>('[data-cy="tester-run"]')!.click();
      fixture.detectChanges();
      expect([run.mock.calls.map(([action]) => action), testRun.mock.calls]).toEqual([['start'], []]);

      progress.next({ done: 0, total: 1 });
      fixture.detectChanges();
      expect(shown(tester(fixture), 'tester-progress')).toBe('Starting… 0 of 1');
      expect(testRun).not.toHaveBeenCalled();

      progress.next({ done: 1, total: 1, outcome: { done: [run.mock.calls[0][1][1]], failed: [], skipped: [] } });
      progress.complete();
      fixture.detectChanges();
      expect(testRun).toHaveBeenCalledWith(1, { entryStepId: '11', body: '', headers: {} });
      expect(calls).toEqual([]);
    });

    it("sends no message on the Tester's Run when a Flow did not start", () => {
      const fixture = openTest(runFlows);
      spyOnRun().mockImplementation((_action, flows: IntegrationFlowState[]) =>
        of({ done: 1, total: 1, outcome: { done: [], failed: [{ ...flows[1], reason: 'No route to host' }], skipped: [] } }),
      );

      tester(fixture).querySelector<HTMLButtonElement>('[data-cy="tester-run"]')!.click();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-cy="integration-message-text"]').textContent).toBe(
        'Order process: started 0 Flows. 1 did not start: Order store.',
      );
      expect(testRun).not.toHaveBeenCalled();
    });

    it('blocks a second action, and the actions on a Flow in the Tester, while one runs', () => {
      const fixture = openTest(runFlows, { status: () => of('started') });
      const run = spyOnRun().mockReturnValue(new Subject<IntegrationRun>().pipe(startWith({ done: 0, total: 2 })));

      press(fixture, 'Pause');
      expect([state(fixture), buttons(fixture), menu(fixture)]).toEqual([
        'Pausing… 0 of 2',
        [['Stop', true]],
        [
          ['Pause', true, ''],
          ['Restart', true, ''],
        ],
      ]);
      fixture.componentInstance.runIntegration('restart');
      nodeNamed(fixture, 'Order intake').click();
      fixture.detectChanges();
      expect(
        all(tester(fixture), 'jhi-flow-test-panel jhi-status-controls button').map(button => (button as HTMLButtonElement).disabled),
      ).toEqual([true, true, true]);
      fixture.componentInstance.act(1, 'stop');

      expect(run).toHaveBeenCalledTimes(1);
      expect(calls).toEqual([]);
    });

    it('is disabled with "Save first" while the canvas has unsaved changes, and runs nothing', () => {
      const fixture = openTest(runFlows, { status: () => of('started') });
      const run = spyOnRun();
      (fixture.componentInstance as any).moves.set(new Map([[1, { x: 0, y: 0 }]]));
      fixture.detectChanges();

      expect([buttons(fixture), menu(fixture)]).toEqual([
        [['Stop', true]],
        [
          ['Pause', true, 'Save first'],
          ['Restart', true, 'Save first'],
        ],
      ]);
      expect([tooltip(fixture).ngbTooltip, tooltip(fixture).disableTooltip]).toEqual(['Save first', false]);
      expect(tester(fixture).querySelector('[data-cy="integration-actions"]')!.getAttribute('tabindex')).toBe('0');
      fixture.componentInstance.runIntegration('stop');
      expect(run).not.toHaveBeenCalled();
    });

    it('says an Integration without Flows has none yet, and offers no actions', () => {
      const fixture = openTest([]);

      expect([state(fixture), shown(tester(fixture), 'tester-no-flows')]).toEqual(['No Flows yet', 'This Integration has no Flows yet.']);
      expect(tester(fixture).querySelector('[data-cy="integration-actions"]')).toBeNull();
    });
  });

  describe("a Flow's Alerts on its card", () => {
    let drawer: jest.SpyInstance;
    const badge = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLButtonElement | null =>
      nodeNamed(fixture, name).querySelector('[data-cy="node-alerts"] button');

    beforeEach(() => {
      drawer = jest.spyOn(FlowAlertsDrawerComponent, 'open').mockImplementation(() => undefined);
    });

    afterEach(() => drawer.mockRestore());

    it('shows the number of Alerts of a Flow of this Integration, and none on a Flow of another Integration', () => {
      const fixture = open(orderFlows, { alerts: id => of(id === 2 || id === 4 ? 3 : 0) });

      expect(badge(fixture, 'Order check')!.textContent!.trim()).toBe('Alerts · 3');
      expect(badge(fixture, 'Order intake')).toBeNull();
      expect(badge(fixture, 'Order lookup')).toBeNull();
      expect(getFlowAlertsPage).toHaveBeenCalledWith(2, 0, 0);
      expect(getFlowAlertsPage.mock.calls.map(([id]) => id).sort()).toEqual([1, 2, 3, 5, 6, 7]);
    });

    it('reads the Alerts again with the Flow statuses, a failed read counting as none', () => {
      jest.useFakeTimers();
      try {
        const fixture = open(orderFlows, { alerts: id => of(id === 2 ? 3 : 0) });

        getFlowAlertsPage.mockImplementation((id: number) =>
          id === 2 ? throwError(() => new HttpErrorResponse({ status: 500 })) : of(new HttpResponse({ body: { total: 1, messages: [] } })),
        );
        jest.advanceTimersByTime(10000);
        fixture.detectChanges();

        expect([badge(fixture, 'Order check'), badge(fixture, 'Order intake')!.textContent!.trim()]).toEqual([null, 'Alerts · 1']);
      } finally {
        jest.useRealTimers();
      }
    });

    it('shows Error on the card of a Flow that failed to start, and reads its Alerts again', () => {
      const fixture = open(orderFlows);
      answers['configure 7'] = () => throwError(() => new HttpErrorResponse({ status: 500, error: 'The runtime is not reachable.' }));
      getFlowAlertsPage.mockImplementation((id: number) => of(new HttpResponse({ body: { total: id === 7 ? 1 : 0, messages: [] } })));

      fixture.componentInstance.act(7, 'start');
      fixture.detectChanges();

      expect(badge(fixture, 'Order queue')!.textContent!.trim()).toBe('Error · 1');
      expect(badge(fixture, 'Order queue')!.classList).toContain('bg-danger');
    });

    it("opens the Flow's Alerts drawer on a click or a key, and neither selects, drags nor opens its card", () => {
      const fixture = open(orderFlows, { alerts: id => of(id === 7 ? 2 : 0) });
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate');
      const button = badge(fixture, 'Order queue')!;

      button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      button.click();
      button.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      pressOn(fixture, button, 'Enter');
      pressOn(fixture, button, ' ');

      expect(drawer).toHaveBeenCalledTimes(1);
      expect(drawer.mock.calls[0][1]).toEqual({ id: 7, name: 'Order queue', editorType: undefined });
      expect(button.closest('.f-drag-blocker')).not.toBeNull();
      expect(button.tagName).toBe('BUTTON');
      expect(fixture.componentInstance.selectedId()).toBeUndefined();
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('takes the count away and turns Error into Stopped once the Alerts are cleared', () => {
      const fixture = open(orderFlows, { status: id => of(id === 7 ? 'error' : 'stopped'), alerts: id => of(id === 7 ? 2 : 0) });
      expect([shown(nodeNamed(fixture, 'Order queue'), 'node-status'), badge(fixture, 'Order queue')!.textContent!.trim()]).toEqual([
        'Error',
        'Error · 2',
      ]);

      badge(fixture, 'Order queue')!.click();
      drawer.mock.calls[0][2]();
      fixture.detectChanges();

      expect([shown(nodeNamed(fixture, 'Order queue'), 'node-status'), badge(fixture, 'Order queue')]).toEqual(['Stopped', null]);
    });

    it('hands the number of Alerts of its own Flows to an action on the whole Integration', () => {
      const fixture = open(orderFlows, { alerts: id => of(id === 2 ? 3 : 0) });
      const run = jest.spyOn(TestBed.inject(IntegrationFlowsService), 'run').mockReturnValue(NEVER);

      fixture.componentInstance.runIntegration('start');

      expect(run.mock.calls[0][1].map((own: IntegrationFlowState) => [own.id, own.alerts])).toEqual([
        [1, 0],
        [2, 3],
        [3, 0],
        [5, 0],
        [6, 0],
        [7, 0],
      ]);
    });
  });

  describe('Flow roles', () => {
    const SUGGESTED = 'Suggested from its Channels; pick a role to keep it';
    const badge = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement =>
      nodeNamed(fixture, name).querySelector('[data-cy="node-role"]')!;
    const roleShown = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): [string, string | null, string] => {
      const shownBadge = badge(fixture, name);
      return [shownBadge.textContent!.trim(), shownBadge.getAttribute('data-suggested'), shownBadge.title];
    };
    const openPanel = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement => {
      nodeNamed(fixture, name).click();
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('[data-cy="flow-panel"]');
    };
    const roleButtons = (panel: HTMLElement): HTMLButtonElement[] => all(panel, 'button[data-cy^="panel-role-"]') as HTMLButtonElement[];
    const saveState = (fixture: ComponentFixture<IntegrationCanvasComponent>): string =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').textContent.trim();

    it('shows the role of each Flow on its card, with the accent of the role, and marks a suggested one', () => {
      const fixture = open(orderFlows.map(shownFlow => (shownFlow.id === 2 ? { ...shownFlow, type: 'sink' as const } : shownFlow)));

      expect(roleShown(fixture, 'Order intake')).toEqual(['Source', 'true', SUGGESTED]);
      expect(roleShown(fixture, 'Order check')).toEqual(['Sink', null, 'Sink Flow']);
      expect(roleShown(fixture, 'Order store')).toEqual(['Sink', 'true', SUGGESTED]);
      expect(roleShown(fixture, 'Create order')).toEqual(['Source', 'true', SUGGESTED]);
      expect(roleShown(fixture, 'Order lookup')).toEqual(['Sink', 'true', SUGGESTED]);
      const check = nodeNamed(fixture, 'Order check');
      expect([check.getAttribute('data-role'), check.getAttribute('data-suggested')]).toEqual(['sink', null]);
      expect(nodeNamed(fixture, 'Order intake').getAttribute('data-suggested')).toBe('true');
    });

    it('offers the three roles in the panel with the current one pressed and a suggested one marked, but not for a Flow of another Integration', () => {
      const fixture = open(orderFlows);
      const panel = openPanel(fixture, 'Order check');

      expect(roleButtons(panel).map(button => [button.textContent!.trim(), button.getAttribute('aria-pressed'), button.disabled])).toEqual([
        ['Source', 'false', false],
        ['Action', 'true', false],
        ['Sink', 'false', false],
      ]);
      expect(panel.querySelector('[data-cy="panel-role-action"]')!.getAttribute('data-suggested')).toBe('true');
      expect(shown(panel, 'panel-role-suggested')).toBe(`${SUGGESTED}.`);

      expect(roleButtons(openPanel(fixture, 'Order lookup')).every(button => button.disabled)).toBe(true);
    });

    it('marks a chosen role unsaved without moving a card, keeps it over a Refresh, and Save sends it as a role only', () => {
      const fixture = open(orderFlows, inDefault);
      const before = fixture.componentInstance.nodes().map(node => node.position);

      (openPanel(fixture, 'Order store').querySelector('[data-cy="panel-role-action"]') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(roleShown(fixture, 'Order store')).toEqual(['Action', null, 'Action Flow']);
      expect(saveState(fixture)).toBe('Unsaved changes');
      expect(fixture.componentInstance.nodes().map(node => node.position)).toEqual(before);

      fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
      fixture.detectChanges();
      expect(flowQuery).toHaveBeenCalledTimes(2);
      expect([roleShown(fixture, 'Order store')[0], saveState(fixture)]).toEqual(['Action', 'Unsaved changes']);

      fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
      fixture.detectChanges();

      expect(saveCanvas.mock.calls[0][2]).toEqual([]);
      expect(saveCanvas.mock.calls[0][4]).toEqual([{ id: 3, type: 'action' }]);
      expect(saveState(fixture)).toBe('');
      expect(roleShown(fixture, 'Order store')).toEqual(['Action', null, 'Action Flow']);
      expect(flowQuery).toHaveBeenCalledTimes(2);
    });

    it('keeps a suggested role once it is picked, and leaves nothing unsaved when the stored role is picked again', () => {
      const fixture = open(orderFlows.map(shownFlow => (shownFlow.id === 2 ? { ...shownFlow, type: 'sink' as const } : shownFlow)));
      const choose = (name: string, role: string): void => {
        (openPanel(fixture, name).querySelector(`[data-cy="panel-role-${role}"]`) as HTMLButtonElement).click();
        fixture.detectChanges();
      };

      choose('Order check', 'action');
      choose('Order check', 'sink');
      expect(saveState(fixture)).toBe('');

      choose('Order intake', 'source');
      expect(roleShown(fixture, 'Order intake')).toEqual(['Source', null, 'Source Flow']);
      expect(saveState(fixture)).toBe('Unsaved changes');
    });
  });

  describe('moving Flows and saving where they stand', () => {
    /** Where the automatic layout puts each Flow of this Integration in orderFlows; the Sink Flows 3, 5 and 7 in the last column. */
    const grid = [
      { id: 1, x: 0, y: 0 },
      { id: 2, x: 400, y: 0 },
      { id: 3, x: 800, y: 0 },
      { id: 5, x: 800, y: 160 },
      { id: 6, x: 0, y: 160 },
      { id: 7, x: 800, y: 320 },
    ];
    const fNode = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: number): FNodeDirective =>
      fixture.debugElement
        .queryAll(By.directive(FNodeDirective))
        .map(element => element.injector.get(FNodeDirective))
        .find(node => node.fId() === `flow-${id}`)!;
    /** Drops a Flow as Foblex reports it, at a position in canvas pixels. */
    const drop = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: number, x: number, y: number): void => {
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: `flow-${id}`, position: { x, y } }]));
      fixture.detectChanges();
    };
    const saveButton = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save"]');
    const saveState = (fixture: ComponentFixture<IntegrationCanvasComponent>): string =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').textContent.trim();
    const saveError = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save-error"]');
    const save = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
      saveButton(fixture).click();
      fixture.detectChanges();
    };
    const refresh = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
      fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
      fixture.detectChanges();
    };

    it('lets the user drag the Flows of this Integration, and a drag on a Flow of another Integration pans', () => {
      const fixture = open(orderFlows);

      for (const { id } of grid) {
        expect([id, fNode(fixture, id).fDraggingDisabled()]).toEqual([id, false]);
      }
      expect(fNode(fixture, 4).fDraggingDisabled()).toBe(true);
      expect(nodeNamed(fixture, 'Order intake').classList).toContain('f-drag-handle');
    });

    it('shows a dropped Flow where it was dropped, in whole pixels, marks the change and offers Save', () => {
      const fixture = open(orderFlows);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['', false]);
      expect(saveButton(fixture).classList).toContain('btn-fx-secondary');

      drop(fixture, 1, 40.4, 300.6);

      expect(fNode(fixture, 1).position()).toEqual({ x: 40, y: 301 });
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['Unsaved changes', false]);
      expect(saveButton(fixture).classList).toContain('btn-fx-primary');
      expect(fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').getAttribute('role')).toBe('status');
    });

    it('ignores a drop where the Flow already stands', () => {
      const fixture = open(orderFlows);

      drop(fixture, 2, 400.2, -0.3);

      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['', false]);
    });

    it('draws the Channels again from where the Flows are shown', () => {
      const fixture = open(orderFlows);
      const intakeToCheck = (): number => fixture.componentInstance.channels()[0].waypoints.length;
      expect(intakeToCheck()).toBe(0);

      drop(fixture, 2, -400, 0);

      expect(intakeToCheck()).toBe(2);
    });

    it('does not open the side panel when a Flow is dragged, and still does on a click', () => {
      const fixture = open(orderFlows);
      const node = nodeNamed(fixture, 'Order check');
      const panel = (): HTMLElement | null => fixture.nativeElement.querySelector('[data-cy="flow-panel"]');

      node.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100 }));
      drop(fixture, 2, 480, 40);
      node.dispatchEvent(new MouseEvent('click', { clientX: 180, clientY: 140 }));
      fixture.detectChanges();
      expect(panel()).toBeNull();

      node.dispatchEvent(new MouseEvent('pointerdown', { clientX: 300, clientY: 100 }));
      node.dispatchEvent(new MouseEvent('click', { clientX: 300, clientY: 100 }));
      fixture.detectChanges();
      expect(panel()).not.toBeNull();
    });

    it('saves where every Flow of this Integration is shown, none of another Integration, and keeps the picture', () => {
      const fixture = open(orderFlows, inDefault);
      drop(fixture, 1, 40.4, 300.6);

      save(fixture);

      expect(saveCanvas).toHaveBeenCalledWith(1, [{ id: 1, x: 40, y: 301 }, ...grid.slice(1)], [], undefined, [], []);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['', false]);
      expect(grid.map(({ id }) => fNode(fixture, id).position())).toEqual(
        [{ id: 1, x: 40, y: 301 }, ...grid.slice(1)].map(({ x, y }) => ({ x, y })),
      );
      // Saved without reading the Flows again.
      expect(flowQuery).toHaveBeenCalledTimes(1);
    });

    it('keeps a Flow where it was saved after a change that held every card in place', () => {
      const fixture = open(orderFlows, inDefault);
      nodeNamed(fixture, 'Order store').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-cy="panel-role-action"]').click();
      fixture.detectChanges();
      drop(fixture, 1, 40, 300);

      save(fixture);

      expect(saveState(fixture)).toBe('');
      expect(fNode(fixture, 1).position()).toEqual({ x: 40, y: 300 });
    });

    it('says so while saving, and no Flow can be dragged meanwhile', () => {
      const fixture = open(orderFlows, inDefault);
      const answer = new Subject<void>();
      saveCanvas.mockReturnValue(answer);
      drop(fixture, 1, 40, 300);

      save(fixture);

      expect([saveState(fixture), saveButton(fixture).disabled, fNode(fixture, 1).fDraggingDisabled()]).toEqual(['Saving…', true, true]);
      answer.next();
      answer.complete();
      fixture.detectChanges();
      expect([saveState(fixture), fNode(fixture, 1).fDraggingDisabled()]).toEqual(['', false]);
    });

    it('ignores a drop while saving, which would be lost once the save is done', () => {
      const fixture = open(orderFlows, inDefault);
      saveCanvas.mockReturnValue(new Subject<void>());
      drop(fixture, 1, 40, 300);
      save(fixture);

      drop(fixture, 2, 480, 40);

      expect([fNode(fixture, 1), fNode(fixture, 2)].map(node => node.position())).toEqual([
        { x: 40, y: 300 },
        { x: 400, y: 0 },
      ]);
    });

    it('keeps the changes when saving fails, says why, and drops the message once a save succeeds', () => {
      const fixture = open(orderFlows, inDefault);
      drop(fixture, 1, 40, 300);
      saveCanvas.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Flow 12 is not in this Integration.' } })),
      );

      save(fixture);

      expect(saveError(fixture)!.getAttribute('role')).toBe('alert');
      expect(saveError(fixture)!.textContent!.trim()).toBe('The changes could not be saved. Flow 12 is not in this Integration.');
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['Unsaved changes', false]);
      expect(fNode(fixture, 1).position()).toEqual({ x: 40, y: 300 });

      saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
      save(fixture);
      expect(saveError(fixture)!.textContent!.trim()).toBe('The changes could not be saved.');

      save(fixture);
      expect(saveError(fixture)).toBeNull();
    });

    it('refuses the Save of an Integration that is not one whole, sending nothing and naming its Flows not joined', async () => {
      const fixture = open(orderFlows);
      drop(fixture, 1, 40, 300);

      save(fixture);

      const reason =
        'Not saved: Create order and Order queue are not connected to the other Flows of this Integration. Draw a Channel to them, or move them to the Default Integration.';
      expect(saveCanvas).not.toHaveBeenCalled();
      expect(saveError(fixture)!.textContent!.trim()).toBe(reason);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['Unsaved changes', false]);
      // Saving before opening an editor is refused alike, so the canvas stays with its changes.
      expect(await fixture.componentInstance.canDeactivate('/flow/editor/3?mode=edit')).toBe(false);
      expect(saveCanvas).not.toHaveBeenCalled();
    });

    it('keeps the moves on Refresh, except of a Flow that is no longer a Flow of this Integration', () => {
      const fixture = open(orderFlows);
      drop(fixture, 1, 40, 300);

      refresh(fixture);
      expect(fNode(fixture, 1).position()).toEqual({ x: 40, y: 300 });
      expect(saveState(fixture)).toBe('Unsaved changes');

      flowQuery.mockReturnValue(
        of(new HttpResponse({ body: orderFlows.map(other => (other.id === 1 ? { ...other, integrationId: 2 } : other)) })),
      );
      refresh(fixture);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['', false]);
    });

    describe('leaving', () => {
      let answer: string | undefined;
      let ask: jest.SpyInstance;

      function openToLeave(options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
        const fixture = open(orderFlows, options);
        answer = undefined;
        ask = jest
          .spyOn(fixture.debugElement.injector.get(NgbModal), 'open')
          .mockImplementation(
            () =>
              ({ componentInstance: {}, result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')) }) as NgbModalRef,
          );
        return fixture;
      }

      it('leaves at once without changes', async () => {
        const fixture = openToLeave();

        expect(await fixture.componentInstance.canDeactivate()).toBe(true);
        expect(ask).not.toHaveBeenCalled();
      });

      it('asks with changes, and stays or leaves without saving as chosen', async () => {
        const fixture = openToLeave();
        drop(fixture, 1, 40, 300);

        answer = 'stay';
        expect(await fixture.componentInstance.canDeactivate()).toBe(false);
        expect(ask.mock.results[0].value.componentInstance).toEqual({
          title: 'Unsaved changes',
          message: 'This Integration has changes that are not saved yet.',
          choices: [
            { value: 'stay', label: 'Keep editing', style: 'secondary' },
            { value: 'leave', label: 'Leave without saving', style: 'danger' },
            { value: 'save', label: 'Save and leave', style: 'primary', icon: 'save' },
          ],
        });

        answer = 'leave';
        expect(await fixture.componentInstance.canDeactivate()).toBe(true);
        expect(saveCanvas).not.toHaveBeenCalled();
      });

      it('saves and leaves, and stays when the save fails', async () => {
        const fixture = openToLeave(inDefault);
        drop(fixture, 1, 40, 300);
        answer = 'save';

        saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Not now.' } })));
        expect(await fixture.componentInstance.canDeactivate()).toBe(false);
        fixture.detectChanges();
        expect(saveError(fixture)!.textContent!.trim()).toBe('The changes could not be saved. Not now.');

        expect(await fixture.componentInstance.canDeactivate()).toBe(true);
        expect(saveCanvas).toHaveBeenLastCalledWith(1, [{ id: 1, x: 40, y: 300 }, ...grid.slice(1)], [], undefined, [], []);
        expect(fixture.componentInstance.unsaved()).toBe(false);
      });

      it('opens an editor without changes at once, saving nothing', async () => {
        const fixture = openToLeave();

        expect(await fixture.componentInstance.canDeactivate('/flow/editor/3?mode=edit')).toBe(true);
        expect([ask.mock.calls.length, saveCanvas.mock.calls.length]).toEqual([0, 0]);
      });

      it('saves without asking before opening an editor, and stays with the reason when that save fails', async () => {
        const fixture = openToLeave(inDefault);
        drop(fixture, 1, 40, 300);

        saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Not now.' } })));
        expect(await fixture.componentInstance.canDeactivate('/rest-apis/7?operationId=8')).toBe(false);
        fixture.detectChanges();
        expect([saveError(fixture)!.textContent!.trim(), saveState(fixture)]).toEqual([
          'The changes could not be saved. Not now.',
          'Unsaved changes',
        ]);

        expect(await fixture.componentInstance.canDeactivate('/flow/editor/3?mode=edit')).toBe(true);
        expect(saveCanvas).toHaveBeenLastCalledWith(1, [{ id: 1, x: 40, y: 300 }, ...grid.slice(1)], [], undefined, [], []);
        expect([fixture.componentInstance.unsaved(), ask.mock.calls.length]).toEqual([false, 0]);
      });

      it('still asks when leaving for anything but an editor', async () => {
        const fixture = openToLeave();
        drop(fixture, 1, 40, 300);

        answer = 'stay';
        expect(await fixture.componentInstance.canDeactivate('/integrations')).toBe(false);
        expect(await fixture.componentInstance.canDeactivate('/rest-apis/import')).toBe(false);
        expect(ask.mock.results.map(asked => (asked.value.componentInstance as { message: string }).message)).toEqual([
          'This Integration has changes that are not saved yet.',
          'This Integration has changes that are not saved yet.',
        ]);
        expect(saveCanvas).not.toHaveBeenCalled();
      });

      it('disables opening an editor while saving, and says to wait when one is opened meanwhile', async () => {
        const fixture = openToLeave(inDefault);
        saveCanvas.mockReturnValue(new Subject<void>());
        drop(fixture, 1, 40, 300);
        nodeNamed(fixture, 'Order intake').click();
        fixture.detectChanges();

        fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
        fixture.detectChanges();

        const link = fixture.nativeElement.querySelector('[data-cy="panel-open-editor"]');
        expect([link.classList.contains('disabled'), link.getAttribute('aria-disabled')]).toEqual([true, 'true']);
        expect(await fixture.componentInstance.canDeactivate('/mappers/5')).toBe(false);
        fixture.detectChanges();
        expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('The changes are still being saved. Try again once they are.');
        expect([saveCanvas.mock.calls.length, ask.mock.calls.length]).toEqual([1, 0]);
      });

      it('lets the browser ask before a reload with unsaved changes', () => {
        const fixture = open(orderFlows);
        const unchanged = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unchanged);
        expect(unchanged.defaultPrevented).toBe(false);

        drop(fixture, 1, 40, 300);
        const changed = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(changed);
        expect(changed.defaultPrevented).toBe(true);
      });
    });
  });

  describe('drawing and changing Channels', () => {
    /** A Sync receiver, a Flow that sends nothing yet (a Draft), one whose Source takes no messages from Flows, and a Handler Flow. */
    const drawFlows: IFlow[] = [
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
      flow(3, 'Order check', chain(3, [timer(30)])),
      flow(4, 'Order audit', chain(4, [timer(40), fileSink(41)])),
      flow(6, 'Create order', chain(6, [step(60, 'SOURCE', 'rest'), fileSink(61)])),
    ];
    /** Order check as the server returns it once the Channel to Order store is saved. */
    const savedCheck = flow(3, 'Order check', chain(3, [timer(30), callFlow(31, 'SINK', 2)]));
    /** What a Refresh asks while Channel changes are unsaved. */
    const refreshQuestion = {
      title: 'Discard the unsaved Channel changes?',
      message:
        'Refresh reads every Flow again, so the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to and the roles you chose are kept.',
      choices: [
        { value: 'stay', label: 'Keep editing', style: 'secondary' },
        { value: 'discard', label: 'Discard the changes', style: 'danger' },
      ],
    };

    /** What each dialog closes with: a choice's value, or the id of the Connection picked. */
    let answers: (string | number | undefined)[];
    let asked: Record<string, unknown>[];

    function openToDraw(flows = drawFlows, options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
      const fixture = open(flows, options);
      answers = [];
      asked = [];
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => {
        const instance = {};
        asked.push(instance);
        const answer = answers.shift();
        return {
          componentInstance: instance,
          result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')),
        } as NgbModalRef;
      });
      return fixture;
    }

    /** Drops a line dragged from a connector as Foblex reports it: on the connector of a Flow, which it also picks for a drop on the card, or on nothing. */
    const drop = (fixture: ComponentFixture<IntegrationCanvasComponent>, sourceId: string, targetId?: string): void => {
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fCreateConnection.emit(new FCreateConnectionEvent(sourceId, targetId, { x: 0, y: 0 }));
      fixture.detectChanges();
    };
    const settle = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
      for (let i = 0; i < 5; i++) {
        await Promise.resolve();
      }
      fixture.detectChanges();
    };
    /** Each Channel by the Flow it leaves, the Flow it reaches and its kind. */
    const channelsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.channels().map(channel => {
        const sender = all(fixture.nativeElement, '[data-cy="integration-node"]').find(node =>
          node.querySelector(`[data-f-connector-id="${channel.from}"]`),
        )!;
        return `${shown(sender, 'node-name')} → ${channel.to}: ${channel.label}`;
      });
    const saveState = (fixture: ComponentFixture<IntegrationCanvasComponent>): string =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').textContent.trim();
    const saveButton = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement =>
      fixture.nativeElement.querySelector('[data-cy="canvas-save"]');
    const refusal = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="canvas-refusal"]');
    const click = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): void => {
      fixture.nativeElement.querySelector(`[data-cy="${cy}"]`).click();
      fixture.detectChanges();
    };
    const fNodePositions = (fixture: ComponentFixture<IntegrationCanvasComponent>): unknown[] =>
      fixture.debugElement.queryAll(By.directive(FNodeDirective)).map(element => element.injector.get(FNodeDirective).position());
    /** Draws the Channel from Order check to Order store. */
    const drawCheckToStore = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => drop(fixture, 'way-30', 'in-2');

    it('draws a Channel dropped on a Flow, with its kind, marks the change and lets the sender lose its Draft badge', () => {
      const fixture = openToDraw();
      const positions = fNodePositions(fixture);
      expect(shown(nodeNamed(fixture, 'Order check'), 'node-draft')).toBe('Draft');

      drawCheckToStore(fixture);

      expect(channelsShown(fixture)).toEqual(['Order check → in-2: Sync']);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['Unsaved changes', false]);
      expect(shown(nodeNamed(fixture, 'Order check'), 'node-draft')).toBeUndefined();
      // Drawing selects no Flow and moves none.
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
      expect(fNodePositions(fixture)).toEqual(positions);
      expect(saveCanvas).not.toHaveBeenCalled();
    });

    it('draws nothing on a drop beside every Flow', () => {
      const fixture = openToDraw();

      drop(fixture, 'way-30');

      expect([channelsShown(fixture), saveState(fixture), refusal(fixture)]).toEqual([[], '', null]);
    });

    it('asks before replacing a Source, and draws only after a yes', async () => {
      const fixture = openToDraw();

      answers = ['cancel'];
      drop(fixture, 'way-30', 'in-4');
      await settle(fixture);
      expect(asked).toEqual([
        {
          title: 'Draw this Channel?',
          message:
            'Order audit receives from timer. Drawing this Channel replaces its Source by one that receives from Flows, and what that Source was set to is lost.',
          choices: [
            { value: 'cancel', label: 'Cancel', style: 'secondary' },
            { value: 'draw', label: 'Draw the Channel', style: 'danger' },
          ],
        },
      ]);
      expect([channelsShown(fixture), saveState(fixture)]).toEqual([[], '']);

      answers = ['draw'];
      drop(fixture, 'way-30', 'in-4');
      await settle(fixture);
      expect([channelsShown(fixture), saveState(fixture)]).toEqual([['Order check → in-4: Sync'], 'Unsaved changes']);
    });

    it('shows why a Channel cannot be drawn until it is closed, and changes nothing', () => {
      const fixture = openToDraw();

      drop(fixture, 'way-30', 'in-6');

      expect(refusal(fixture)!.getAttribute('role')).toBe('alert');
      expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
        'Create order is the Handler Flow of POST /orders: it receives from its Operation, not from Flows.',
      );
      expect([channelsShown(fixture), saveState(fixture), saveButton(fixture).disabled]).toEqual([[], '', false]);

      click(fixture, 'canvas-refusal-close');
      expect(refusal(fixture)).toBeNull();
    });

    it('drops the reason with the next edit and with a Refresh', async () => {
      const fixture = openToDraw();
      drop(fixture, 'way-30', 'in-6');

      drawCheckToStore(fixture);
      expect(refusal(fixture)).toBeNull();

      drop(fixture, 'way-41', 'in-6');
      expect(refusal(fixture)).not.toBeNull();
      answers = ['discard'];
      click(fixture, 'refresh');
      await settle(fixture);
      expect(refusal(fixture)).toBeNull();
    });

    it('refuses a Channel between two Flows of other Integrations, which this canvas would not show', () => {
      const fixture = openToDraw([
        flow(2, 'Order store', chain(2, [callFlowSource(20), callFlow(21, 'SINK', 9)])),
        flow(8, 'Invoice intake', chain(8, [timer(80), callFlow(81, 'SINK', 2)]), { integrationId: 2 }),
        flow(9, 'Invoice store', chain(9, [callFlowSource(90), fileSink(91)]), { integrationId: 2 }),
      ]);

      drop(fixture, 'way-81', 'in-9');

      expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
        'Both Flows belong to other Integrations, so this canvas would not show the Channel. Draw it on the canvas of an Integration either Flow belongs to.',
      );
      expect(fixture.componentInstance.flowsChanged()).toBe(false);
    });

    it('saves where the Flows stand and the changed Flows in one request, then reads everything again with nothing left unsaved', () => {
      const fixture = openToDraw(drawFlows, inDefault);
      drawCheckToStore(fixture);
      const reread = new Subject<HttpResponse<IFlow[]>>();
      flowQuery.mockReturnValue(reread);

      click(fixture, 'canvas-save');

      expect(saveCanvas).toHaveBeenCalledTimes(1);
      const [id, places, changedFlows] = saveCanvas.mock.calls[0];
      expect([id, places.map((place: { id: number }) => place.id)]).toEqual([1, [2, 3, 4, 6]]);
      expect(changedFlows.map((changed: ChangedFlow) => [changed.id, changed.draft])).toEqual([[3, false]]);
      expect(changedFlows[0].steps.map(({ step: saved }: KeyedStep) => [saved.id, saved.componentType])).toEqual([
        [30, 'timer'],
        [undefined, 'flowlink'],
      ]);
      // Still saving while everything is read again; the drawn Channel stays and nothing shows as unsaved.
      expect([saveState(fixture), fixture.componentInstance.unsaved()]).toEqual(['Saving…', false]);
      expect(channelsShown(fixture)).toEqual(['Order check → in-2: Sync']);

      reread.next(new HttpResponse({ body: drawFlows.map(other => (other.id === 3 ? savedCheck : other)) }));
      reread.complete();
      fixture.detectChanges();

      expect(flowQuery).toHaveBeenCalledTimes(2);
      expect([saveState(fixture), saveButton(fixture).disabled]).toEqual(['', false]);
      expect(fixture.componentInstance.channels().map(channel => channel.from)).toEqual(['way-31']);
    });

    it('keeps a drawn Channel unsaved when a Flow is renamed, and saves it with the next Save', () => {
      const fixture = openToDraw(drawFlows, inDefault);
      drawCheckToStore(fixture);
      const input = renameField(fixture, 'Order check');

      typeName(fixture, input, 'Order validation');
      pressOn(fixture, input, 'Enter');

      expect(channelsShown(fixture)).toEqual(['Order validation → in-2: Sync']);
      expect([fixture.componentInstance.unsaved(), saveState(fixture)]).toEqual([true, 'Unsaved changes']);
      click(fixture, 'canvas-save');
      const [, , changedFlows] = saveCanvas.mock.calls[0];
      expect(changedFlows.map((changed: ChangedFlow) => changed.id)).toEqual([3]);
    });

    it('neither saves nor refreshes while a new name is being stored, as that stores the whole Flow', () => {
      const fixture = openToDraw(drawFlows, inDefault);
      drawCheckToStore(fixture);
      const stored = new Subject<HttpResponse<IFlow>>();
      flowUpdate.mockReturnValueOnce(stored);
      const input = renameField(fixture, 'Order check');
      typeName(fixture, input, 'Order validation');
      pressOn(fixture, input, 'Enter');
      const refreshButton: HTMLButtonElement = fixture.nativeElement.querySelector('[data-cy="refresh"]');

      expect([saveButton(fixture).disabled, refreshButton.disabled]).toEqual([true, true]);
      fixture.componentInstance.save();
      void fixture.componentInstance.refresh();
      expect([saveCanvas.mock.calls.length, flowQuery.mock.calls.length]).toEqual([0, 1]);

      stored.next(new HttpResponse({ body: { ...savedCheck, name: 'Order validation' } }));
      stored.complete();
      fixture.detectChanges();
      expect([saveButton(fixture).disabled, refreshButton.disabled]).toEqual([false, false]);
      click(fixture, 'canvas-save');
      expect(saveCanvas).toHaveBeenCalledTimes(1);
    });

    it('keeps the drawn Channel when saving fails, and says why', () => {
      const fixture = openToDraw(drawFlows, inDefault);
      drawCheckToStore(fixture);
      saveCanvas.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 400, error: { detail: 'Step 31 is gone.' } })));

      click(fixture, 'canvas-save');

      expect(fixture.nativeElement.querySelector('[data-cy="canvas-save-error"]').textContent.trim()).toBe(
        'The changes could not be saved. Step 31 is gone.',
      );
      expect([channelsShown(fixture), saveState(fixture), saveButton(fixture).disabled]).toEqual([
        ['Order check → in-2: Sync'],
        'Unsaved changes',
        false,
      ]);
      expect(flowQuery).toHaveBeenCalledTimes(1);
    });

    it('draws nothing while a save runs', () => {
      const fixture = openToDraw(drawFlows, inDefault);
      fixture.debugElement
        .query(By.directive(FDraggableDirective))
        .injector.get(FDraggableDirective)
        .fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-2', position: { x: 40, y: 300 } }]));
      fixture.detectChanges();
      saveCanvas.mockReturnValue(new Subject<void>());
      click(fixture, 'canvas-save');

      drawCheckToStore(fixture);

      expect(channelsShown(fixture)).toEqual([]);
      expect(nodeNamed(fixture, 'Order check').querySelector('[data-cy="way-out-connector"]')!.classList).toContain('f-connector-disabled');
    });

    it('asks before a Refresh drops drawn Channels, and reads again only after a yes, keeping moved Flows', async () => {
      const fixture = openToDraw();
      drawCheckToStore(fixture);

      answers = ['stay'];
      click(fixture, 'refresh');
      await settle(fixture);
      expect(asked).toEqual([refreshQuestion]);
      expect([flowQuery.mock.calls.length, channelsShown(fixture)]).toEqual([1, ['Order check → in-2: Sync']]);

      fixture.debugElement
        .query(By.directive(FDraggableDirective))
        .injector.get(FDraggableDirective)
        .fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-2', position: { x: 40, y: 300 } }]));
      answers = ['discard'];
      click(fixture, 'refresh');
      await settle(fixture);
      expect([flowQuery.mock.calls.length, channelsShown(fixture), saveState(fixture)]).toEqual([2, [], 'Unsaved changes']);
      expect(fixture.componentInstance.flowsChanged()).toBe(false);
    });

    it('asks before leaving with a drawn Channel, and saves it when asked to', async () => {
      const fixture = openToDraw(drawFlows, inDefault);
      drawCheckToStore(fixture);
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);

      answers = ['save'];
      expect(await fixture.componentInstance.canDeactivate()).toBe(true);

      expect((asked[0] as { title: string }).title).toBe('Unsaved changes');
      expect(saveCanvas.mock.calls[0][2].map((changed: ChangedFlow) => changed.id)).toEqual([3]);
    });

    it('does not offer to move a Flow here while drawn Channels are unsaved, and says why', () => {
      const fixture = openToDraw();
      const moveHere = (): HTMLButtonElement => fixture.nativeElement.querySelector('[data-cy="canvas-move-flow-here"]');
      expect([moveHere().disabled, moveHere().title]).toEqual([false, '']);

      drawCheckToStore(fixture);

      expect([moveHere().disabled, moveHere().title]).toEqual([
        true,
        'Save or discard the Channel and System changes first: moving a Flow here reads every Flow again.',
      ]);
    });

    /**
     * Order intake waits for the answer of Order store, Order check hands over to it, and Flows that receive in every
     * other way: Async, as a Handler Flow, by Queue, by Topic, and a Flow the Flow designer can't edit.
     */
    const editFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10), callFlow(11, 'ACTION', 2), fileSink(12)])),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
      flow(3, 'Order check', chain(3, [timer(30), callFlow(31, 'SINK', 2)])),
      flow(5, 'Order mail', chain(5, [callFlowSource(50, 'async'), fileSink(51)])),
      flow(6, 'Create order', chain(6, [callFlowSource(60), fileSink(61)])),
      flow(7, 'Order queue', chain(7, [step(70, 'SOURCE', 'queue'), fileSink(71)])),
      flow(8, 'Order audit', chain(8, [step(80, 'SOURCE', 'activemq', { uri: 'topic:orders' }), fileSink(81)])),
      // An old Script Flow is designed on the canvas too; this one's Links were never saved, so it is changed in the Flow editor first.
      flow(9, 'Script lookup', [callFlowSource(90), step(91, 'SCRIPT', 'groovy', { uri: 'body' })], { editorType: 'script' }),
    ];
    const channelPanel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="channel-panel"]');
    const flowPanel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="flow-panel"]');
    /** Clicks the label of the Channel from one Flow to another. */
    const selectChannel = (fixture: ComponentFixture<IntegrationCanvasComponent>, from: string, to: string): void => {
      all(fixture.nativeElement, '[data-cy="channel-label"]')
        .find(label => label.getAttribute('aria-label')!.endsWith(` from ${from} to ${to}`))!
        .click();
      fixture.detectChanges();
    };
    const selectFlow = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement => {
      nodeNamed(fixture, name).click();
      fixture.detectChanges();
      return flowPanel(fixture)!;
    };
    const selectedChannels = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      all(fixture.nativeElement, 'f-connection.integration-channel-selected').map(c => c.getAttribute('id')!);
    const pressKey = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string, target: EventTarget = document): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };

    describe("a Channel's side panel", () => {
      it('opens on a click on its label with From, To and Kind, and marks the Channel', () => {
        const fixture = openToDraw(editFlows);
        expect(channelPanel(fixture)).toBeNull();

        selectChannel(fixture, 'Order check', 'Order store');

        const panel = channelPanel(fixture)!;
        expect(['channel-from', 'channel-to', 'channel-kind-fact'].map(cy => shown(panel, cy))).toEqual([
          'Order check',
          'Order store',
          'Sync',
        ]);
        expect(shown(panel, 'channel-kind-meaning')).toBe('The sending Flow waits until the receiving Flow has handled the message.');
        expect([shown(panel, 'channel-waits'), shown(panel, 'channel-problem')]).toEqual([undefined, undefined]);
        expect(shown(panel, 'channel-kind-hint')).toBe('The kind is set on the receiving Flow: select Order store to change it.');
        expect(selectedChannels(fixture)).toEqual(['channel-31-2']);
      });

      it('says when the sender waits for the answer, names the way out, and shows a problem', () => {
        const fixture = openToDraw([
          ...editFlows,
          routing(4, 'Order split', 'if', [[callFlow(42, 'SINK', 5), { rule: 'if', language: 'simple', expression: 'x' }], [fileSink(43)]]),
        ]);

        selectChannel(fixture, 'Order intake', 'Order store');
        expect(shown(channelPanel(fixture)!, 'channel-waits')).toBe('The sending Flow waits for the answer and carries on with it.');

        selectChannel(fixture, 'Order split', 'Order mail');
        expect([shown(channelPanel(fixture)!, 'channel-from'), shown(channelPanel(fixture)!, 'channel-problem')]).toEqual([
          'Order split, way out if',
          'Order split sends Sync messages, but Order mail receives Async messages.',
        ]);
      });

      it('opens on a click on its line, and only for one Channel at a time', () => {
        const fixture = openToDraw(editFlows);
        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        const emit = (connectionIds: string[]): void => {
          draggable.fSelectionChange.emit(new FSelectionChangeEvent([], [], connectionIds));
          fixture.detectChanges();
        };

        emit(['channel-11-2', 'channel-31-2']);
        expect(channelPanel(fixture)).toBeNull();

        emit(['channel-31-2']);
        expect(shown(channelPanel(fixture)!, 'channel-from')).toBe('Order check');

        // A click beside every Channel leaves the panel open, as it leaves a Flow's.
        emit([]);
        expect(selectedChannels(fixture)).toEqual(['channel-31-2']);
      });

      it("replaces a Flow's side panel, and the other way round", () => {
        const fixture = openToDraw(editFlows);
        selectFlow(fixture, 'Order mail');

        selectChannel(fixture, 'Order check', 'Order store');
        expect([flowPanel(fixture), channelPanel(fixture)]).toEqual([null, expect.anything()]);

        selectFlow(fixture, 'Order mail');
        expect([channelPanel(fixture), selectedChannels(fixture)]).toEqual([null, []]);
        expect(shown(flowPanel(fixture)!, 'panel-name')).toBe('Order mail');
      });

      it('closes with its close button and with Escape', () => {
        const fixture = openToDraw(editFlows);
        selectChannel(fixture, 'Order check', 'Order store');
        click(fixture, 'channel-panel-close');
        expect(channelPanel(fixture)).toBeNull();

        selectChannel(fixture, 'Order check', 'Order store');
        pressKey(fixture, 'Escape');
        expect([channelPanel(fixture), selectedChannels(fixture)]).toEqual([null, []]);
      });

      it('deletes the Channel, marks the change, makes the sender a Draft, and Save sends it without the hand-over', () => {
        const fixture = openToDraw(editFlows, inDefault);
        const positions = fNodePositions(fixture);
        selectChannel(fixture, 'Order check', 'Order store');

        click(fixture, 'channel-delete');

        expect(channelsShown(fixture)).toEqual(['Order intake → in-2: Sync']);
        expect([channelPanel(fixture), saveState(fixture), refusal(fixture)]).toEqual([null, 'Unsaved changes', null]);
        expect(shown(nodeNamed(fixture, 'Order check'), 'node-draft')).toBe('Draft');
        expect(fNodePositions(fixture)).toEqual(positions);

        click(fixture, 'canvas-save');
        const changedFlows: ChangedFlow[] = saveCanvas.mock.calls[0][2];
        expect(changedFlows.map(({ id, draft, deletedStepIds }) => [id, draft, deletedStepIds])).toEqual([[3, true, [31]]]);
      });

      it('deletes a Channel from a Call Flow Step that waits for the answer by taking that Step out', () => {
        const fixture = openToDraw(editFlows, inDefault);
        selectChannel(fixture, 'Order intake', 'Order store');

        click(fixture, 'channel-delete');

        expect(channelsShown(fixture)).toEqual(['Order check → in-2: Sync']);
        expect([saveState(fixture), refusal(fixture)]).toEqual(['Unsaved changes', null]);
        click(fixture, 'canvas-save');
        const [changed]: ChangedFlow[] = saveCanvas.mock.calls[0][2];
        expect([changed.id, changed.draft, changed.deletedStepIds, changed.steps.map(({ step: saved }) => saved.id)]).toEqual([
          1,
          false,
          [11],
          [10, 12],
        ]);
      });

      it('shows why a Channel the model keeps cannot be deleted, and keeps it', () => {
        const fixture = openToDraw([...editFlows, flow(4, 'Order ask', chain(4, [timer(40), callFlow(41, 'ACTION', 2)]))]);
        selectChannel(fixture, 'Order ask', 'Order store');

        click(fixture, 'channel-delete');

        expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
          'Order ask waits for the answer of Order store and goes on with it, so that Step is deleted in the Flow editor.',
        );
        expect([channelsShown(fixture).length, saveState(fixture), selectedChannels(fixture)]).toEqual([3, '', ['channel-41-2']]);
      });

      it('asks before deleting a Channel to a Topic another Flow listens to, keeps it on Cancel and deletes it after a yes', async () => {
        const fixture = openToDraw([
          ...editFlows,
          flow(4, 'Order publisher', chain(4, [timer(40), step(41, 'SINK', 'activemq', { uri: 'topic:orders', connectionId: 1 })])),
          flow(10, 'Order report', chain(10, [step(100, 'SOURCE', 'activemq', { uri: 'topic:orders', connectionId: 1 }), fileSink(101)])),
        ]);
        selectChannel(fixture, 'Order publisher', 'Order audit');

        answers = ['cancel'];
        click(fixture, 'channel-delete');
        await settle(fixture);
        expect(asked).toEqual([
          {
            title: 'Delete this Channel?',
            message:
              'Deleting this Channel takes away the Step of Order publisher that sends to Topic orders, so Order report, which listens to it too, stops receiving those messages as well.',
            choices: [
              { value: 'cancel', label: 'Cancel', style: 'secondary' },
              { value: 'delete', label: 'Delete the Channel', style: 'danger' },
            ],
          },
        ]);
        expect([channelsShown(fixture).length, saveState(fixture), selectedChannels(fixture)]).toEqual([4, '', ['channel-41-8']]);

        answers = ['delete'];
        click(fixture, 'channel-delete');
        await settle(fixture);
        expect(channelsShown(fixture)).toEqual(['Order intake → in-2: Sync', 'Order check → in-2: Sync']);
        expect([channelPanel(fixture), saveState(fixture), refusal(fixture)]).toEqual([null, 'Unsaved changes', null]);
      });

      it('deletes with the Delete key, but not while typing', () => {
        const fixture = openToDraw(editFlows);
        const input = document.body.appendChild(document.createElement('input'));
        try {
          pressKey(fixture, 'Delete');
          expect(channelsShown(fixture).length).toBe(2);

          selectChannel(fixture, 'Order check', 'Order store');
          pressKey(fixture, 'Delete', input);
          expect(channelsShown(fixture).length).toBe(2);

          pressKey(fixture, 'Delete');
          expect(channelsShown(fixture)).toEqual(['Order intake → in-2: Sync']);
        } finally {
          input.remove();
        }
      });

      it('can not delete while a save runs', () => {
        const fixture = openToDraw(editFlows, inDefault);
        fixture.componentInstance.onMoveNodes(new FMoveNodesEvent([{ id: 'flow-2', position: { x: 40, y: 300 } }]));
        fixture.detectChanges();
        saveCanvas.mockReturnValue(new Subject<void>());
        click(fixture, 'canvas-save');
        selectChannel(fixture, 'Order check', 'Order store');

        expect(channelPanel(fixture)!.querySelector<HTMLButtonElement>('[data-cy="channel-delete"]')!.disabled).toBe(true);
        pressKey(fixture, 'Delete');
        expect(channelsShown(fixture).length).toBe(2);
      });

      it('asks before a Refresh drops a deleted Channel', async () => {
        const fixture = openToDraw(editFlows);
        selectChannel(fixture, 'Order check', 'Order store');
        click(fixture, 'channel-delete');

        answers = ['stay'];
        click(fixture, 'refresh');
        await settle(fixture);

        expect(asked).toEqual([refreshQuestion]);
        expect(channelsShown(fixture).length).toBe(1);
      });
    });

    describe('the Channel kind a Flow receives', () => {
      /** The Receives fact of a Flow's side panel: each kind button with whether it is pressed; undefined without the fact. */
      const receives = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): (string | boolean)[][] | undefined => {
        const fact = selectFlow(fixture, name).querySelector<HTMLElement>('[data-cy="panel-receives"]');
        return fact
          ? all(fact, '[role="group"] button').map(button => [
              button.getAttribute('data-cy')!,
              button.getAttribute('aria-pressed') === 'true',
            ])
          : undefined;
      };
      const choose = (
        fixture: ComponentFixture<IntegrationCanvasComponent>,
        name: string,
        kind: 'sync' | 'async' | 'queue' | 'topic',
      ): void => {
        selectFlow(fixture, name);
        click(fixture, `panel-receives-${kind}`);
      };
      /** Each kind button of the selected Flow's panel as [kind, disabled, title, what a screen reader is told about it]. */
      const kindButtons = (fixture: ComponentFixture<IntegrationCanvasComponent>): (string | boolean | undefined)[][] =>
        all(flowPanel(fixture)!, '[data-cy="panel-receives"] [role="group"] button').map(button => [
          button.textContent!.trim(),
          (button as HTMLButtonElement).disabled,
          button.title || undefined,
          fixture.nativeElement.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent.trim(),
        ]);
      const broker: IConnection = { id: 9, name: 'Broker', type: 'ActiveMQ' };
      const second: IConnection = { id: 12, name: 'Second broker', type: 'activemq' };

      it('shows the kind of a Sync, Async, Queue or Topic receiver to choose, and none otherwise', () => {
        const fixture = openToDraw(editFlows);

        expect(receives(fixture, 'Order store')).toEqual([
          ['panel-receives-sync', true],
          ['panel-receives-async', false],
          ['panel-receives-queue', false],
          ['panel-receives-topic', false],
        ]);
        expect(receives(fixture, 'Order mail')).toEqual([
          ['panel-receives-sync', false],
          ['panel-receives-async', true],
          ['panel-receives-queue', false],
          ['panel-receives-topic', false],
        ]);
        expect(receives(fixture, 'Order queue')).toEqual([
          ['panel-receives-sync', false],
          ['panel-receives-async', false],
          ['panel-receives-queue', true],
          ['panel-receives-topic', false],
        ]);
        expect(receives(fixture, 'Order audit')).toEqual([
          ['panel-receives-sync', false],
          ['panel-receives-async', false],
          ['panel-receives-queue', false],
          ['panel-receives-topic', true],
        ]);
        // A Flow whose Source takes no messages from Flows, and a Handler Flow, which receives from its Operation.
        expect([receives(fixture, 'Order check'), receives(fixture, 'Create order')]).toEqual([undefined, undefined]);
      });

      it('disables Queue and Topic with their reason while no Connection is to a Broker', () => {
        const fixture = openToDraw(editFlows, { connections: [{ id: 13, name: 'Orders database', type: 'JDBC' }] });
        selectFlow(fixture, 'Order store');

        const noBroker = 'Queue and Topic need a Connection to a Broker. Add one under Connections.';
        expect(kindButtons(fixture)).toEqual([
          ['Sync', false, CHANNEL_KIND_HINTS.Sync, undefined],
          ['Async', false, CHANNEL_KIND_HINTS.Async, undefined],
          ['Queue', true, noBroker, noBroker],
          ['Topic', true, noBroker, noBroker],
        ]);
      });

      it.each([
        ['an ActiveMQ', broker],
        ['an Artemis', { id: 14, name: 'Artemis broker', type: 'Artemis' }],
      ])('offers Queue and Topic once %s Connection exists', (_kind, connection) => {
        const fixture = openToDraw(editFlows, { connections: [connection] });
        selectFlow(fixture, 'Order store');

        expect(kindButtons(fixture).slice(2)).toEqual([
          ['Queue', false, CHANNEL_KIND_HINTS.Queue, undefined],
          ['Topic', false, CHANNEL_KIND_HINTS.Topic, undefined],
        ]);
      });

      it('says under the buttons what the kind received means, and on each button what its kind means', async () => {
        const fixture = openToDraw(editFlows, { connections: [broker] });
        const hint = (name: string): string | undefined => shown(selectFlow(fixture, name), 'panel-receives-hint');

        expect([hint('Order store'), hint('Order mail'), hint('Order queue'), hint('Order audit')]).toEqual([
          'The sending Flow waits until the receiving Flow has handled the message.',
          "The message waits in the Gateway's memory until the receiving Flow takes it, so the sending Flow can go on at once.",
          'The message waits in a queue on the Broker until the receiving Flow takes it.',
          'The message is published on a Topic on the Broker; every running Flow that listens to it gets a copy.',
        ]);
        expect(kindButtons(fixture).map(([kind, , title]) => [kind, title])).toEqual([
          ['Sync', CHANNEL_KIND_HINTS.Sync],
          ['Async', CHANNEL_KIND_HINTS.Async],
          ['Queue', CHANNEL_KIND_HINTS.Queue],
          ['Topic', CHANNEL_KIND_HINTS.Topic],
        ]);

        answers = ['change'];
        choose(fixture, 'Order store', 'async');
        await settle(fixture);
        expect(hint('Order store')).toBe(CHANNEL_KIND_HINTS.Async);
      });

      it('asks before changing the kind while other Flows send to it, naming them, and changes nothing on Cancel', async () => {
        const fixture = openToDraw(editFlows);

        answers = ['cancel'];
        choose(fixture, 'Order store', 'async');
        await settle(fixture);

        expect(asked).toEqual([
          {
            title: 'Change the Channel kind?',
            message:
              'Every Channel into Order store has the same kind. Making it Async also changes how Order intake and Order check send to it.',
            choices: [
              { value: 'cancel', label: 'Cancel', style: 'secondary' },
              { value: 'change', label: 'Change to Async', style: 'primary' },
            ],
          },
        ]);
        expect([channelsShown(fixture), saveState(fixture)]).toEqual([['Order intake → in-2: Sync', 'Order check → in-2: Sync'], '']);
        expect(receives(fixture, 'Order store')).toEqual([
          ['panel-receives-sync', true],
          ['panel-receives-async', false],
          ['panel-receives-queue', false],
          ['panel-receives-topic', false],
        ]);
      });

      it('changes every Channel into the Flow after a yes, keeping the cards where they stand', async () => {
        const fixture = openToDraw(editFlows);
        const positions = fNodePositions(fixture);

        answers = ['change'];
        choose(fixture, 'Order store', 'async');
        await settle(fixture);

        expect([channelsShown(fixture), saveState(fixture)]).toEqual([
          ['Order intake → in-2: Async', 'Order check → in-2: Async'],
          'Unsaved changes',
        ]);
        expect(fNodePositions(fixture)).toEqual(positions);
        expect(shown(flowPanel(fixture)!, 'panel-receives')).toBeDefined();
        expect(flowPanel(fixture)!.querySelector('[data-cy="panel-receives-async"]')!.getAttribute('aria-pressed')).toBe('true');
      });

      it('changes the kind of a Flow nothing sends to without asking, and does nothing for the kind it already has', () => {
        const fixture = openToDraw(editFlows);

        choose(fixture, 'Order mail', 'async');
        expect([asked, saveState(fixture)]).toEqual([[], '']);

        choose(fixture, 'Order mail', 'sync');
        expect([asked, saveState(fixture)]).toEqual([[], 'Unsaved changes']);
        expect(flowPanel(fixture)!.querySelector('[data-cy="panel-receives-sync"]')!.getAttribute('aria-pressed')).toBe('true');
      });

      it('shows why the kind cannot be changed, and changes nothing', () => {
        const fixture = openToDraw(editFlows);

        choose(fixture, 'Script lookup', 'async');

        expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
          "The Channel kind of Script lookup can't be changed: the Links of Script lookup don't form a complete Flow. Open it in the Flow editor and save it first.",
        );
        expect(saveState(fixture)).toBe('');
      });

      describe('Queue', () => {
        /** Order check sends to Order store, and so does Order remote, of another Integration; nothing waits for an answer. */
        const queueFlows: IFlow[] = [
          flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
          flow(3, 'Order check', chain(3, [timer(30), callFlow(31, 'SINK', 2)])),
          flow(4, 'Order remote', chain(4, [timer(40), callFlow(41, 'SINK', 2)]), { integrationId: 2 }),
        ];
        const savedSteps = (fixture: ComponentFixture<IntegrationCanvasComponent>) => {
          click(fixture, 'canvas-save');
          return (saveCanvas.mock.calls[0][2] as ChangedFlow[]).map(changed => [
            changed.id,
            changed.steps.map(({ step: saved }) => [saved.id, saved.componentType, saved.connectionId]),
          ]);
        };

        it('asks with the Connections to a Broker to pick from, naming every sender, and saves the Flows on the one picked', async () => {
          const fixture = openToDraw(queueFlows, { connections: [broker, second, { id: 13, name: 'Orders database', type: 'JDBC' }] });

          answers = [12];
          choose(fixture, 'Order store', 'queue');
          await settle(fixture);

          expect(asked).toEqual([
            {
              message:
                'Every Channel into Order store has the same kind. Making it Queue also changes how Order check and Order remote send to it. Choose the Connection to the Broker its queue is on.',
              kind: 'Queue',
              connections: [broker, second],
              connectionId: undefined,
            },
          ]);
          expect([channelsShown(fixture), saveState(fixture)]).toEqual([
            ['Order check → in-2: Queue', 'Order remote → in-2: Queue'],
            'Unsaved changes',
          ]);
          expect(savedSteps(fixture)).toEqual([
            [
              2,
              [
                [20, 'queue', 12],
                [21, 'file', undefined],
              ],
            ],
            [
              3,
              [
                [30, 'timer', undefined],
                [31, 'queue', 12],
              ],
            ],
            [
              4,
              [
                [40, 'timer', undefined],
                [41, 'queue', 12],
              ],
            ],
          ]);
        });

        it('changes nothing when the Connection dialog is closed', async () => {
          const fixture = openToDraw(queueFlows, { connections: [broker, second] });

          choose(fixture, 'Order store', 'queue');
          await settle(fixture);

          expect(asked.length).toBe(1);
          expect([channelsShown(fixture), saveState(fixture)]).toEqual([['Order check → in-2: Sync', 'Order remote → in-2: Sync'], '']);
        });

        it('uses the one Connection to a Broker without asking when nothing sends to the Flow, and goes back to Sync', () => {
          const fixture = openToDraw(editFlows, { connections: [broker] });

          choose(fixture, 'Order mail', 'queue');
          expect([asked, saveState(fixture)]).toEqual([[], 'Unsaved changes']);
          expect(flowPanel(fixture)!.querySelector('[data-cy="panel-receives-queue"]')!.getAttribute('aria-pressed')).toBe('true');

          choose(fixture, 'Order mail', 'sync');
          expect(asked).toEqual([]);
          expect(flowPanel(fixture)!.querySelector('[data-cy="panel-receives-sync"]')!.getAttribute('aria-pressed')).toBe('true');
        });

        it('shows why a Flow can not receive Queue messages while a sender waits for its answer', () => {
          const fixture = openToDraw(editFlows, { connections: [broker] });

          choose(fixture, 'Order store', 'queue');

          expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
            "Order store can't receive Queue messages while Order intake waits for its answer: on the canvas a Flow waits for an answer over Sync or Async only.",
          );
          expect([asked, saveState(fixture)]).toEqual([[], '']);
        });
      });

      describe('Topic', () => {
        /**
         * Order check sends to Order store, and so does Order remote, of another Integration; Order audit listens to
         * Topic orders, which Order publisher sends to.
         */
        const topicFlows: IFlow[] = [
          flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
          flow(3, 'Order check', chain(3, [timer(30), callFlow(31, 'SINK', 2)])),
          flow(4, 'Order remote', chain(4, [timer(40), callFlow(41, 'SINK', 2)]), { integrationId: 2 }),
          flow(
            5,
            'Order publisher',
            chain(5, [
              timer(50),
              step(51, 'SINK', 'activemq', { uri: 'topic:orders', options: 'exchangePattern=InOnly', connectionId: 9 }),
            ]),
          ),
          flow(8, 'Order audit', chain(8, [step(80, 'SOURCE', 'activemq', { uri: 'topic:orders', connectionId: 9 }), fileSink(81)])),
        ];
        const nameAsked = (title: string, name = ''): Record<string, unknown> => ({ title, name, suggestions: ['orders'] });
        const confirmAsked = (title: string, message: string, label: string): Record<string, unknown> => ({
          title,
          message,
          choices: [
            { value: 'cancel', label: 'Cancel', style: 'secondary' },
            { value: 'change', label, style: 'primary' },
          ],
        });
        const savedSteps = (fixture: ComponentFixture<IntegrationCanvasComponent>) => {
          click(fixture, 'canvas-save');
          return (saveCanvas.mock.calls[0][2] as ChangedFlow[]).map(changed => [
            changed.id,
            changed.steps.map(({ step: saved }) => [saved.id, saved.componentType, saved.uri, saved.options, saved.connectionId]),
          ]);
        };
        const pressed = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
          flowPanel(fixture)!.querySelector('[data-cy="panel-receives"] [aria-pressed="true"]')?.textContent?.trim();

        it('shows the Topic a receiver listens to, with Rename', () => {
          const fixture = openToDraw(topicFlows, { connections: [broker] });
          const panel = selectFlow(fixture, 'Order audit');

          expect([shown(panel, 'panel-topic'), panel.querySelector('[data-cy="panel-topic"] code')?.textContent]).toEqual([
            'Topic orders',
            'orders',
          ]);
          expect(shown(panel, 'panel-topic-rename')).toBe('Rename Topic');
          expect(shown(selectFlow(fixture, 'Order store'), 'panel-topic-rename')).toBeUndefined();
        });

        it('asks for the Topic name, then before changing how every sender sends, and saves the Flows on that Topic', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker], ...inDefault });

          answers = ['invoices', 'change'];
          choose(fixture, 'Order store', 'topic');
          await settle(fixture);

          expect(asked).toEqual([
            nameAsked('Listen to a Topic'),
            confirmAsked(
              'Change the Channel kind?',
              'Every Channel into Order store has the same kind. Making it Topic also changes how Order check and Order remote send to it.',
              'Change to Topic',
            ),
          ]);
          expect(channelsShown(fixture).filter(channel => channel.includes('in-2'))).toEqual([
            'Order check → in-2: Topic: invoices',
            'Order remote → in-2: Topic: invoices',
          ]);
          expect([pressed(fixture), shown(flowPanel(fixture)!, 'panel-topic')]).toEqual(['Topic', 'Topic invoices']);
          expect(savedSteps(fixture)).toEqual([
            [
              2,
              [
                [20, 'activemq', 'topic:invoices', undefined, 9],
                [21, 'file', 'out', undefined, undefined],
              ],
            ],
            [
              3,
              [
                [30, 'timer', 'tick', undefined, undefined],
                [31, 'activemq', 'topic:invoices', 'exchangePattern=InOnly', 9],
              ],
            ],
            [
              4,
              [
                [40, 'timer', 'tick', undefined, undefined],
                [41, 'activemq', 'topic:invoices', 'exchangePattern=InOnly', 9],
              ],
            ],
          ]);
        });

        it('asks which Connection to a Broker the Topic is on when there are several', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker, second], ...inDefault });

          answers = ['invoices', 12];
          choose(fixture, 'Order store', 'topic');
          await settle(fixture);

          expect(asked[1]).toEqual({
            message:
              'Every Channel into Order store has the same kind. Making it Topic also changes how Order check and Order remote send to it. Choose the Connection to the Broker its Topic is on.',
            kind: 'Topic',
            connections: [broker, second],
            connectionId: undefined,
          });
          expect(savedSteps(fixture)[0]).toEqual([
            2,
            [
              [20, 'activemq', 'topic:invoices', undefined, 12],
              [21, 'file', 'out', undefined, undefined],
            ],
          ]);
        });

        it('names the Flows that listen or send to a Topic the receiver joins', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker] });

          answers = ['orders', 'change'];
          choose(fixture, 'Order store', 'topic');
          await settle(fixture);

          expect(asked[1]).toEqual(
            confirmAsked(
              'Change the Channel kind?',
              'Every Channel into Order store has the same kind. Making it Topic also changes how Order check and Order remote send to it. Order audit listens to Topic orders too, so it also receives every message Order check and Order remote send there. Order publisher already sends to Topic orders, so Order store receives its messages too.',
              'Change to Topic',
            ),
          );
          expect(channelsShown(fixture).filter(channel => channel.includes('in-2'))).toEqual([
            'Order check → in-2: Topic: orders',
            'Order publisher → in-2: Topic: orders',
            'Order remote → in-2: Topic: orders',
          ]);
        });

        it('renames the Topic, with its senders after a yes', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker] });
          selectFlow(fixture, 'Order audit');

          answers = ['invoices', 'change'];
          click(fixture, 'panel-topic-rename');
          await settle(fixture);

          expect(asked).toEqual([
            nameAsked('Rename the Topic', 'orders'),
            confirmAsked(
              'Rename the Topic?',
              'Order audit is the only Flow that listens to Topic orders, so Order publisher moves to Topic invoices with it.',
              'Rename',
            ),
          ]);
          expect(channelsShown(fixture).filter(channel => channel.includes('in-8'))).toEqual(['Order publisher → in-8: Topic: invoices']);
          expect([pressed(fixture), shown(flowPanel(fixture)!, 'panel-topic')]).toEqual(['Topic', 'Topic invoices']);
        });

        it('switches a Topic receiver to Sync after a yes, naming its senders', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker] });

          answers = ['change'];
          choose(fixture, 'Order audit', 'sync');
          await settle(fixture);

          expect(asked).toEqual([
            confirmAsked(
              'Change the Channel kind?',
              'Every Channel into Order audit has the same kind. Making it Sync also changes how Order publisher sends to it.',
              'Change to Sync',
            ),
          ]);
          expect(channelsShown(fixture).filter(channel => channel.includes('in-8'))).toEqual(['Order publisher → in-8: Sync']);
          expect([pressed(fixture), shown(flowPanel(fixture)!, 'panel-topic')]).toEqual(['Sync', undefined]);
        });

        it('changes nothing when the Topic name dialog is closed', async () => {
          const fixture = openToDraw(topicFlows, { connections: [broker] });

          choose(fixture, 'Order store', 'topic');
          await settle(fixture);

          expect(asked).toEqual([nameAsked('Listen to a Topic')]);
          expect([saveState(fixture), pressed(fixture)]).toEqual(['', 'Sync']);
        });
      });
    });

    describe('Restart to apply', () => {
      /** Order intake, Order store and Order check run; every other Flow is stopped. */
      const running = (id: number): Observable<string> => of([1, 2, 3].includes(id) ? 'started' : 'stopped');
      const marked = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
        all(fixture.nativeElement, '[data-cy="node-restart"]').map(badge =>
          shown(badge.closest('[data-cy="integration-node"]')!, 'node-name')!,
        );
      /** Deletes the Channel from Order check to Order store, moves Order store and saves both. */
      const deleteMoveAndSave = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
        selectChannel(fixture, 'Order check', 'Order store');
        click(fixture, 'channel-delete');
        fixture.componentInstance.onMoveNodes(new FMoveNodesEvent([{ id: 'flow-2', position: { x: 40, y: 300 } }]));
        click(fixture, 'canvas-save');
      };

      it('marks a running Flow the save changed, on its card and in its side panel, and not a running Flow that only moved', () => {
        const fixture = openToDraw(editFlows, { status: running, ...inDefault });

        deleteMoveAndSave(fixture);

        expect(marked(fixture)).toEqual(['Order check']);
        const badge = nodeNamed(fixture, 'Order check').querySelector<HTMLElement>('[data-cy="node-restart"]')!;
        expect([badge.textContent!.trim(), badge.title]).toEqual([
          'Restart to apply',
          'This Flow changed while it was running. Stop and start it to apply the change.',
        ]);
        expect(shown(selectFlow(fixture, 'Order check'), 'panel-restart')).toBe('Restart to apply');
        expect(shown(selectFlow(fixture, 'Order store'), 'panel-restart')).toBeUndefined();
      });

      it('marks no changed Flow that is stopped', () => {
        const fixture = openToDraw(editFlows, inDefault);

        deleteMoveAndSave(fixture);

        expect(saveCanvas).toHaveBeenCalledTimes(1);
        expect(marked(fixture)).toEqual([]);
      });

      it.each(['Stop', 'Restart'])('stays on Refresh, and goes once the Flow is acted on with %s in Test', label => {
        const fixture = openToDraw(editFlows, { status: running, ...inDefault });
        deleteMoveAndSave(fixture);

        click(fixture, 'refresh');
        expect(marked(fixture)).toEqual(['Order check']);

        fixture.componentRef.setInput('view', 'test');
        fixture.detectChanges();
        nodeNamed(fixture, 'Order check').click();
        fixture.detectChanges();
        fixture.nativeElement.querySelector(`jhi-flow-test-panel jhi-status-controls button[aria-label="${label}"]`).click();
        fixture.detectChanges();
        expect(marked(fixture)).toEqual([]);
      });

      it('goes once the Flow status read every 10 seconds says it stopped', () => {
        jest.useFakeTimers();
        try {
          const fixture = openToDraw(editFlows, { status: running });
          deleteMoveAndSave(fixture);

          getFlowStatus.mockImplementation((id: number) => of(new HttpResponse({ body: id === 3 ? 'stopped' : 'started' })));
          jest.advanceTimersByTime(10000);
          fixture.detectChanges();

          expect(marked(fixture)).toEqual([]);
        } finally {
          jest.useRealTimers();
        }
      });
    });

    describe('Camel route Flows', () => {
      /**
       * Order route receives Sync messages and sends Sync ones to Order store and Order mail, which receives Async ones;
       * Queue route receives on its queue without a Connection, Timer route receives nothing, and Order forward sends to
       * Order route.
       */
      const routeFlows: IFlow[] = [
        flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
        flow(3, 'Order check', chain(3, [timer(30)])),
        flow(5, 'Order mail', chain(5, [callFlowSource(50, 'async'), fileSink(51)])),
        flow(6, 'Order forward', chain(6, [timer(60), callFlow(61, 'SINK', 8)])),
        flow(8, 'Order route', [step(80, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' }),
        flow(9, 'Queue route', [step(90, 'ROUTE', '', { routeId: 101 })], { editorType: 'route' }),
        flow(10, 'Timer route', [step(100, 'ROUTE', '', { routeId: 102 })], { editorType: 'route' }),
      ];
      const routes: IRoute[] = [
        { id: 100, name: 'Route1', type: 'xml', content: '<route><from uri="sync:8"/><to uri="sync:2"/><to uri="sync:5"/></route>' },
        { id: 101, name: 'Route2', type: 'xml', content: '<route><from uri="activemq:9"/></route>' },
        { id: 102, name: 'Route3', type: 'xml', content: '<route><from uri="timer:tick"/></route>' },
      ];
      const openRoutes = (options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> =>
        openToDraw(routeFlows, { routes: of(routes), ...options });
      let writeText: jest.Mock;

      beforeEach(() => {
        writeText = jest.fn(() => Promise.resolve());
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      });

      afterEach(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      });

      it('flags a Channel the route does not match with the Endpoint to use and a Copy button, in the warnings and the Channel panel', async () => {
        const fixture = openRoutes();
        const warning = fixture.nativeElement.querySelector('[data-cy="warning-problem"]') as HTMLElement;

        expect([shown(warning, 'warning-text'), shown(warning, 'endpoint'), shown(warning, 'endpoint-copy')]).toEqual([
          'Order route sends Sync messages, but Order mail receives Async messages.',
          '<to uri="async:5?size=10000"/>',
          'Copy',
        ]);

        warning.querySelector<HTMLElement>('[data-cy="endpoint-copy"]')!.click();
        await settle(fixture);
        expect(writeText).toHaveBeenCalledWith('<to uri="async:5?size=10000"/>');
        expect(shown(warning, 'endpoint-copy')).toBe('Copied');

        selectChannel(fixture, 'Order route', 'Order mail');
        const endpoint = channelPanel(fixture)!.querySelector('[data-cy="channel-endpoint"]') as HTMLElement;
        expect([shown(endpoint, 'endpoint'), endpoint.querySelector('[data-cy="endpoint-copy"]')!.getAttribute('aria-label')]).toEqual([
          '<to uri="async:5?size=10000"/>',
          'Copy <to uri="async:5?size=10000"/>',
        ]);
        expect(shown(channelPanel(fixture)!, 'channel-problem')).toBe(
          'Order route sends Sync messages, but Order mail receives Async messages.',
        );
      });

      it('opens with a route that sends to one Flow from several branches, each kind a Channel of its own to select and remove', () => {
        const content =
          '<route><from uri="sync:8"/><choice><when><to uri="sync:2"/></when><when><to uri="sync:2"/></when><otherwise><to uri="async:2"/></otherwise></choice></route>';
        const fixture = openRoutes({ routes: of([{ ...routes[0], content }, ...routes.slice(1)]) });
        const sent = all(fixture.nativeElement, 'f-connection')
          .map(connection => connection.getAttribute('id')!)
          .filter(id => id.startsWith('channel-80-'));
        const removes = (id: string): string | null => {
          fixture.componentInstance.selectChannel(id.slice('channel-'.length));
          fixture.detectChanges();
          expect(selectedChannels(fixture)).toEqual([id]);
          return channelPanel(fixture)!.querySelector('[data-cy="channel-delete"]')!.getAttribute('title');
        };

        expect(sent.length).toBe(2);
        expect(sent.map(removes)).toEqual([
          'Remove <to uri="sync:2"/> from Order route in its editor.',
          'Remove <to uri="async:2"/> from Order route in its editor.',
        ]);
      });

      it('refuses a Channel drawn from a route with the <to> to add, which can be copied', async () => {
        const fixture = openRoutes();

        drop(fixture, 'way-80', 'in-5');

        expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe(
          'Order route is a Camel route Flow, so where it sends to is changed in its editor. To send to Order mail, add this <to> to it:',
        );
        expect(shown(refusal(fixture)!, 'endpoint')).toBe('<to uri="async:5?size=10000"/>');
        refusal(fixture)!.querySelector<HTMLElement>('[data-cy="endpoint-copy"]')!.click();
        await settle(fixture);
        expect(writeText).toHaveBeenCalledWith('<to uri="async:5?size=10000"/>');
        expect(fixture.componentInstance.flowsChanged()).toBe(false);
      });

      it('draws from a Visual Flow into a route in the kind the route receives', () => {
        const fixture = openRoutes(inDefault);

        drop(fixture, 'way-30', 'in-8');

        expect(channelsShown(fixture)).toContain('Order check → in-8: Sync');
        expect(fixture.componentInstance.warnings().map(warning => warning.text)).toEqual([
          'Order route sends Sync messages, but Order mail receives Async messages.',
        ]);
      });

      it('asks which Connection to a Broker a route receives on when its Route Step names none, and draws over the one picked', async () => {
        const fixture = openRoutes({
          connections: [
            { id: 9, name: 'Broker', type: 'ActiveMQ' },
            { id: 12, name: 'Second broker', type: 'activemq' },
          ],
          ...inDefault,
        });

        answers = [12];
        drop(fixture, 'way-30', 'in-9');
        await settle(fixture);

        expect(asked).toEqual([
          expect.objectContaining({
            title: 'Draw this Channel?',
            confirmLabel: 'Draw the Channel',
            message:
              'Queue route is a Camel route Flow that receives Queue messages, and its Route Step names no Connection to a Broker. Choose the Connection to the Broker its queue is on.',
          }),
        ]);
        expect(channelsShown(fixture)).toContain('Order check → in-9: Queue');
        click(fixture, 'canvas-save');
        const saved = (saveCanvas.mock.calls[0][2] as ChangedFlow[]).find(changed => changed.id === 3)!;
        expect(saved.steps.map(({ step: held }) => [held.componentType, held.connectionId])).toEqual([
          ['timer', undefined],
          ['queue', 12],
        ]);
      });

      it('refuses a Channel into a route that receives nothing with the <from> to add', () => {
        const fixture = openRoutes();

        drop(fixture, 'way-30', 'in-10');

        expect([shown(refusal(fixture)!, 'canvas-refusal-reason'), shown(refusal(fixture)!, 'endpoint')]).toEqual([
          'Timer route receives nothing from other Flows. Add this <from> to it in its editor first, then draw the Channel again.',
          '<from uri="sync:10"/>',
        ]);
      });

      it('disables Delete for a Channel a route sends, saying what to remove from the route', () => {
        const fixture = openRoutes();

        selectChannel(fixture, 'Order route', 'Order store');

        const button = channelPanel(fixture)!.querySelector<HTMLButtonElement>('[data-cy="channel-delete"]')!;
        expect([button.disabled, button.title]).toEqual([true, 'Remove <to uri="sync:2"/> from Order route in its editor.']);
        expect(shown(channelPanel(fixture)!, 'channel-kind-hint')).toBe(
          'The kind is set on the receiving Flow: select Order store to change it.',
        );

        pressKey(fixture, 'Delete');
        expect(shown(refusal(fixture)!, 'canvas-refusal-reason')).toBe('Remove <to uri="sync:2"/> from Order route in its editor.');
        expect(fixture.componentInstance.flowsChanged()).toBe(false);
      });

      it('says a route sets the kind of a Channel into it in its own editor, and deletes the Channel as any other', () => {
        const fixture = openRoutes();

        selectChannel(fixture, 'Order forward', 'Order route');

        expect(shown(channelPanel(fixture)!, 'channel-kind-hint')).toBe(
          'The kind is set on the receiving Flow: Order route is a Camel route, which sets it in its own editor.',
        );
        expect(channelPanel(fixture)!.querySelector<HTMLButtonElement>('[data-cy="channel-delete"]')!.title).toBe('');
        click(fixture, 'channel-delete');
        expect(channelsShown(fixture)).not.toContain('Order forward → in-8: Sync');
        expect(saveState(fixture)).toBe('Unsaved changes');
      });

      it('shows what a route receives, read-only, in its Flow panel', () => {
        const fixture = openRoutes();
        const receivesOf = (name: string): (string | undefined)[] => {
          const panel = selectFlow(fixture, name);
          return [
            shown(panel, 'panel-route-kind'),
            shown(panel, 'panel-route-from'),
            shown(panel, 'panel-route-hint'),
            String(panel.querySelectorAll('[data-cy="panel-receives"]').length),
          ];
        };
        const hint = 'A Camel route sets the kind it receives by its <from>, in its own editor.';

        expect([receivesOf('Order route'), receivesOf('Queue route'), receivesOf('Timer route')]).toEqual([
          ['Sync', 'sync:8', hint, '0'],
          ['Queue', 'activemq:9', hint, '0'],
          ['Nothing from another Flow', undefined, hint, '0'],
        ]);
      });

      it('names the routes that send to a Flow whose kind changes, and flags their Channels with the new Endpoint afterwards', async () => {
        const fixture = openRoutes(inDefault);

        answers = ['change'];
        selectFlow(fixture, 'Order store');
        click(fixture, 'panel-receives-async');
        await settle(fixture);

        expect(asked).toEqual([
          expect.objectContaining({
            title: 'Change the Channel kind?',
            message:
              "Order route is a Camel route Flow, which the canvas doesn't change: change its <to> in its editor afterwards. Until then its Channel is flagged with the Endpoint to use.",
          }),
        ]);
        expect(fixture.componentInstance.warnings()).toEqual([
          {
            kind: 'problem',
            text: 'Order route sends Sync messages, but Order store receives Async messages.',
            endpoint: '<to uri="async:2?size=10000"/>',
          },
          {
            kind: 'problem',
            text: 'Order route sends Sync messages, but Order mail receives Async messages.',
            endpoint: '<to uri="async:5?size=10000"/>',
          },
        ]);
      });
    });
  });

  it('asks for the Flow statuses again every 10 seconds, and no longer once the page is left', () => {
    jest.useFakeTimers();
    try {
      const fixture = open(orderFlows);
      expect(getFlowStatus).toHaveBeenCalledTimes(orderFlows.length);

      jest.advanceTimersByTime(10000);
      expect(getFlowStatus).toHaveBeenCalledTimes(2 * orderFlows.length);

      fixture.destroy();
      jest.advanceTimersByTime(30000);
      expect(getFlowStatus).toHaveBeenCalledTimes(2 * orderFlows.length);
    } finally {
      jest.useRealTimers();
    }
  });

  describe('Systems', () => {
    const placements: ISystemPlacement[] = [
      { id: 10, systemId: 1, name: 'Webshop', description: 'Takes the orders', lines: [{ id: 5, flowId: 1, direction: 'TO_FLOW' }] },
      {
        id: 20,
        systemId: 2,
        name: 'SAP',
        x: 1200,
        y: 0,
        lines: [
          { id: 6, flowId: 3, direction: 'FROM_FLOW' },
          // Not drawn: no such Flow on this canvas.
          { id: 7, flowId: 99, direction: 'TO_FLOW' },
        ],
      },
    ];
    const systemNamed = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement =>
      all(fixture.nativeElement, '[data-cy="system-node"]').find(node => shown(node, 'system-name') === name)!;
    const systemPanel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
      fixture.nativeElement.querySelector('[data-cy="system-panel"]');
    const clickSystem = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement | null => {
      systemNamed(fixture, name).click();
      fixture.detectChanges();
      return systemPanel(fixture);
    };

    it('reads the Systems with the Flows and draws each as a node, apart from the Flows', () => {
      const fixture = open(orderFlows, { systems: of(placements) });

      expect(findSystems).toHaveBeenCalledWith(1);
      const nodes = all(fixture.nativeElement, '[data-cy="system-node"]');
      expect(nodes.map(node => [shown(node, 'system-name'), node.getAttribute('aria-label')])).toEqual([
        ['Webshop', 'System Webshop'],
        ['SAP', 'System SAP'],
      ]);
      expect(nodes.every(node => !node.matches('[data-cy="integration-node"]'))).toBe(true);
      expect(all(fixture.nativeElement, '[data-cy="integration-node"]').length).toBe(orderFlows.length);
    });

    it('draws a line in the direction messages go, named after who sends to whom, and none to a Flow not drawn', () => {
      const fixture = open(orderFlows, { systems: of(placements) });

      expect(all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label'))).toEqual([
        'Webshop sends to Order intake',
        'Order store sends to SAP',
      ]);
      expect(fixture.componentInstance.systemLines().map(line => [line.from, line.to])).toEqual([
        ['system-lines-1', 'flow-lines-1'],
        ['flow-lines-3', 'system-lines-2'],
      ]);
      // The lines are no Channels.
      expect(all(fixture.nativeElement, '[data-cy="channel-label"]').length).toBe(5);
    });

    it('keeps the canvas working without Systems when they cannot be read', () => {
      const fixture = open(orderFlows, { systems: throwError(() => new HttpErrorResponse({ status: 500 })) });

      expect(all(fixture.nativeElement, '[data-cy="integration-node"]').length).toBe(orderFlows.length);
      expect(all(fixture.nativeElement, '[data-cy="system-node"]')).toEqual([]);
      expect(text(fixture)).not.toContain('could not be loaded');
    });

    it("opens a side panel on a click with the System's name and description, in place of a Flow's", () => {
      const fixture = open(orderFlows, { systems: of(placements) });
      nodeNamed(fixture, 'Order intake').click();
      fixture.detectChanges();

      const panel = clickSystem(fixture, 'Webshop')!;

      expect([shown(panel, 'system-panel-name'), shown(panel, 'system-panel-description')]).toEqual(['Webshop', 'Takes the orders']);
      expect(systemNamed(fixture, 'Webshop').classList).toContain('integration-system-selected');
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
      expect(shown(clickSystem(fixture, 'SAP')!, 'system-panel-description')).toBeUndefined();
    });

    it('marks every System as illustration only', () => {
      const fixture = open(orderFlows, { systems: of(placements) });

      expect(all(fixture.nativeElement, '[data-cy="system-node"]').map(node => shown(node, 'system-illustrative'))).toEqual([
        'Illustration only',
        'Illustration only',
      ]);
    });

    describe('website', () => {
      /** Webshop has a website; SAP a url the canvas never opens. */
      const withWebsites: ISystemPlacement[] = [
        { ...placements[0], url: 'https://shop.example.com/orders' },
        { ...placements[1], url: 'javascript:alert(1)' },
      ];
      let windowOpen: jest.SpyInstance;
      const clickOnce = (target: HTMLElement): boolean => target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      const doubleClick = (target: HTMLElement): void => {
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
        target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      };

      beforeEach(() => {
        windowOpen = jest.spyOn(window, 'open').mockReturnValue(null);
      });

      afterEach(() => windowOpen.mockRestore());

      it('links to it from the panel in a new tab, only for an http or https url', () => {
        const fixture = open(orderFlows, { systems: of(withWebsites) });

        const link = clickSystem(fixture, 'Webshop')!.querySelector<HTMLAnchorElement>('[data-cy="system-panel-url"]')!;
        expect([link.getAttribute('href'), link.target, link.rel, link.textContent!.trim()]).toEqual([
          'https://shop.example.com/orders',
          '_blank',
          'noopener noreferrer',
          'Open website',
        ]);
        expect(clickSystem(fixture, 'SAP')!.querySelector('[data-cy="system-panel-url"]')).toBeNull();
      });

      it('shows no link on a System without a url', () => {
        const fixture = open(orderFlows, { systems: of(placements) });

        expect(clickSystem(fixture, 'Webshop')!.querySelector('[data-cy="system-panel-url"]')).toBeNull();
        expect(systemNamed(fixture, 'Webshop').querySelector('[data-cy="system-name"]')!.getAttribute('title')).toBe('Webshop');
      });

      it('opens it in a new tab on a double click, also when the second click lands on the panel', () => {
        const fixture = open(orderFlows, { systems: of(withWebsites) });
        const webshop = systemNamed(fixture, 'Webshop');
        expect(webshop.querySelector('[data-cy="system-name"]')!.getAttribute('title')).toBe('Webshop · Double-click to open its website');

        clickOnce(webshop);
        doubleClick(webshop);
        expect(windowOpen).toHaveBeenCalledWith('https://shop.example.com/orders', '_blank', 'noopener,noreferrer');

        clickOnce(webshop);
        fixture.detectChanges();
        doubleClick(systemPanel(fixture)!.querySelector('[data-cy="system-panel-name"]')!);
        expect(windowOpen).toHaveBeenCalledTimes(2);
      });

      it('opens nothing on a double click on a System with a url that is not http or https', () => {
        const fixture = open(orderFlows, { systems: of(withWebsites) });
        const sap = systemNamed(fixture, 'SAP');

        clickOnce(sap);
        doubleClick(sap);

        expect(windowOpen).not.toHaveBeenCalled();
      });

      it('opens nothing on a double click on a System without a url', () => {
        const fixture = open(orderFlows, { systems: of(placements) });
        const webshop = systemNamed(fixture, 'Webshop');

        clickOnce(webshop);
        doubleClick(webshop);

        expect(windowOpen).not.toHaveBeenCalled();
      });

      it("still opens a Flow's editor on a double click on the Flow after a System was clicked", () => {
        const fixture = open(orderFlows, { systems: of(withWebsites) });
        const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        clickOnce(systemNamed(fixture, 'Webshop'));
        fixture.detectChanges();
        const node = nodeNamed(fixture, 'Order check');

        clickOnce(node);
        doubleClick(node);

        expect(navigate).toHaveBeenCalledWith(['/flow/editor', 2], expect.anything());
        expect(windowOpen).not.toHaveBeenCalled();
      });
    });

    it('closes its panel with the close button and with Escape, and when a Flow is selected', () => {
      const fixture = open(orderFlows, { systems: of(placements) });
      clickSystem(fixture, 'SAP')!.querySelector<HTMLButtonElement>('[data-cy="system-panel-close"]')!.click();
      fixture.detectChanges();
      expect(systemPanel(fixture)).toBeNull();

      clickSystem(fixture, 'SAP');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(systemPanel(fixture)).toBeNull();

      clickSystem(fixture, 'SAP');
      nodeNamed(fixture, 'Order intake').click();
      fixture.detectChanges();
      expect(systemPanel(fixture)).toBeNull();
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).not.toBeNull();
    });

    describe('editing', () => {
      /** What each dialog closes with, in turn; undefined is Cancel. */
      let answers: unknown[];
      let opened: { component: unknown; instance: Record<string, unknown> }[];
      const sap: ISystem = {
        id: 2,
        name: 'SAP',
        integrations: [
          { id: 1, name: 'Order process' },
          { id: 3, name: 'Invoice process' },
        ],
      };
      const crm: ISystem = { id: 3, name: 'CRM', description: 'Customers', integrations: [] };

      function openToEdit(
        flows = orderFlows,
        systems = placements,
        options: Parameters<typeof open>[1] = {},
      ): ComponentFixture<IntegrationCanvasComponent> {
        const fixture = open(flows, { systems: of(systems), allSystems: [sap, crm], ...options });
        answers = [];
        opened = [];
        jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(component => {
          const instance = {};
          opened.push({ component, instance });
          const answer = answers.shift();
          return {
            componentInstance: instance,
            result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')),
          } as NgbModalRef;
        });
        return fixture;
      }

      const settle = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
        for (let i = 0; i < 5; i++) {
          await Promise.resolve();
        }
        fixture.detectChanges();
      };
      const menu = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): void => {
        fixture.nativeElement.querySelector('[data-cy="canvas-add"]').click();
        fixture.detectChanges();
        fixture.nativeElement.querySelector(`[data-cy="${cy}"]`).click();
      };
      const saveState = (fixture: ComponentFixture<IntegrationCanvasComponent>): string =>
        fixture.nativeElement.querySelector('[data-cy="canvas-save-state"]').textContent.trim();
      const save = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
        fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
        fixture.detectChanges();
      };
      const names = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
        all(fixture.nativeElement, '[data-cy="system-node"]').map(node => shown(node, 'system-name')!);
      const fNode = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: string): FNodeDirective =>
        fixture.debugElement
          .queryAll(By.directive(FNodeDirective))
          .map(element => element.injector.get(FNodeDirective))
          .find(node => node.fId() === id)!;
      const dropSystem = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: number, x: number, y: number): void => {
        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: `system-${id}`, position: { x, y } }]));
        fixture.detectChanges();
      };
      /** The saved state of the two placements as the canvas read them: Webshop where the layout put it, SAP where it was placed. */
      const webshopSaved = { id: 10, systemId: 1, x: 1200, y: 0, lines: [{ flowId: 1, direction: 'TO_FLOW' }] };
      const sapSaved = {
        id: 20,
        systemId: 2,
        x: 1200,
        y: 0,
        lines: [
          { flowId: 3, direction: 'FROM_FLOW' },
          { flowId: 99, direction: 'TO_FLOW' },
        ],
      };

      it('creates a New System at once and places it as an unsaved change, in a free spot right of the Flows', async () => {
        const fixture = openToEdit(orderFlows, placements, inDefault);
        answers = [{ id: 4, name: 'Billing', integrations: [] }];

        menu(fixture, 'canvas-new-system');
        await settle(fixture);

        expect(opened.map(({ component, instance }) => [component, instance])).toEqual([
          [SystemDialogComponent, { system: undefined, name: '', description: '', url: '' }],
        ]);
        expect(names(fixture)).toEqual(['Webshop', 'SAP', 'Billing']);
        expect(saveState(fixture)).toBe('Unsaved changes');
        const billing = fNode(fixture, 'system-4').position();
        expect(billing.x).toBe(1200);
        expect([fNode(fixture, 'system-1').position(), fNode(fixture, 'system-2').position()]).not.toContainEqual(billing);

        save(fixture);

        expect(saveCanvas.mock.calls[0][3]).toEqual([
          { ...webshopSaved, ...fNode(fixture, 'system-1').position() },
          sapSaved,
          { id: undefined, systemId: 4, ...billing, lines: [] },
        ]);
        // Read again, so the new placement gets its id.
        expect(findSystems).toHaveBeenCalledTimes(2);
      });

      it('places nothing when the New System dialog is cancelled', async () => {
        const fixture = openToEdit();

        menu(fixture, 'canvas-new-system');
        await settle(fixture);

        expect([names(fixture), saveState(fixture)]).toEqual([['Webshop', 'SAP'], '']);
      });

      it('lets the user pick a System that is not on the canvas yet, and places it', async () => {
        const fixture = openToEdit();
        answers = [crm];

        menu(fixture, 'canvas-place-system');
        await settle(fixture);

        expect(opened.map(({ component, instance }) => [component, instance])).toEqual([
          [PlaceSystemDialogComponent, { placedIds: [1, 2] }],
        ]);
        expect(names(fixture)).toEqual(['Webshop', 'SAP', 'CRM']);
        expect(saveState(fixture)).toBe('Unsaved changes');
      });

      it('opens New System from the Place a System dialog', async () => {
        const fixture = openToEdit();
        answers = ['new', { id: 4, name: 'Billing' }];

        menu(fixture, 'canvas-place-system');
        await settle(fixture);

        expect(opened.map(({ component }) => component)).toEqual([PlaceSystemDialogComponent, SystemDialogComponent]);
        expect(names(fixture)).toEqual(['Webshop', 'SAP', 'Billing']);
      });

      it('lets the user drag a System, marks the change and saves where it was dropped', () => {
        const fixture = openToEdit(orderFlows, placements, inDefault);
        expect(fNode(fixture, 'system-2').fDraggingDisabled()).toBe(false);
        expect(systemNamed(fixture, 'SAP').classList).toContain('f-drag-handle');

        dropSystem(fixture, 2, 900.4, 400.6);

        expect(fNode(fixture, 'system-2').position()).toEqual({ x: 900, y: 401 });
        expect(saveState(fixture)).toBe('Unsaved changes');
        save(fixture);
        expect(saveCanvas.mock.calls[0][3][1]).toEqual({ ...sapSaved, x: 900, y: 401 });
        expect(saveState(fixture)).toBe('');
      });

      it('ignores a System dropped where it stands, and sends no Systems when only Flows moved', () => {
        const fixture = openToEdit(orderFlows, placements, inDefault);

        dropSystem(fixture, 2, 1200, 0);
        expect(saveState(fixture)).toBe('');

        const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
        draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-1', position: { x: 40, y: 300 } }]));
        fixture.detectChanges();
        save(fixture);
        expect(saveCanvas.mock.calls[0][3]).toBeUndefined();
      });

      it('takes a System off the canvas with its lines, as an unsaved change, and saves the canvas without it', () => {
        const fixture = openToEdit(orderFlows, placements, inDefault);
        clickSystem(fixture, 'SAP')!.querySelector<HTMLButtonElement>('[data-cy="system-remove"]')!.click();
        fixture.detectChanges();

        expect(names(fixture)).toEqual(['Webshop']);
        expect(systemPanel(fixture)).toBeNull();
        expect(all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label'))).toEqual([
          'Webshop sends to Order intake',
        ]);
        expect(saveState(fixture)).toBe('Unsaved changes');

        save(fixture);
        expect(saveCanvas.mock.calls[0][3]).toEqual([{ ...webshopSaved, ...fNode(fixture, 'system-1').position() }]);
      });

      it('takes no System off the canvas while saving', () => {
        const fixture = openToEdit(orderFlows, placements, inDefault);
        saveCanvas.mockReturnValue(new Subject<void>());
        dropSystem(fixture, 2, 900, 400);
        save(fixture);

        fixture.componentInstance.removeSystem(2);
        fixture.detectChanges();

        expect(names(fixture)).toEqual(['Webshop', 'SAP']);
      });

      it('asks before a Refresh drops System changes, and before leaving with them', async () => {
        const fixture = openToEdit();
        dropSystem(fixture, 2, 900, 400);

        fixture.nativeElement.querySelector('[data-cy="refresh"]').click();
        await settle(fixture);
        expect(opened[0].instance['title']).toBe('Discard the unsaved changes?');
        expect(findSystems).toHaveBeenCalledTimes(1);
        expect(fixture.nativeElement.querySelector('[data-cy="canvas-move-flow-here"]').disabled).toBe(true);

        expect(await fixture.componentInstance.canDeactivate()).toBe(false);
        expect(opened[1].instance['title']).toBe('Unsaved changes');
      });

      it('edits the name and description at once, without an unsaved change', async () => {
        const fixture = openToEdit();
        answers = [{ id: 2, name: 'SAP S/4', description: 'The ERP' }];

        clickSystem(fixture, 'SAP')!.querySelector<HTMLButtonElement>('[data-cy="system-edit"]')!.click();
        await settle(fixture);

        expect(opened.map(({ component, instance }) => [component, instance])).toEqual([
          [SystemDialogComponent, { system: { id: 2, name: 'SAP', description: undefined }, name: 'SAP', description: '', url: '' }],
        ]);
        expect(names(fixture)).toEqual(['Webshop', 'SAP S/4']);
        expect([shown(systemPanel(fixture)!, 'system-panel-name'), shown(systemPanel(fixture)!, 'system-panel-description')]).toEqual([
          'SAP S/4',
          'The ERP',
        ]);
        expect(saveState(fixture)).toBe('');
      });

      it('edits the website at once, and the panel then links to it', async () => {
        const fixture = openToEdit();
        answers = [{ id: 2, name: 'SAP', url: 'https://sap.example.com' }];

        clickSystem(fixture, 'SAP')!.querySelector<HTMLButtonElement>('[data-cy="system-edit"]')!.click();
        await settle(fixture);

        expect(systemPanel(fixture)!.querySelector('[data-cy="system-panel-url"]')!.getAttribute('href')).toBe('https://sap.example.com');
        expect(saveState(fixture)).toBe('');

        answers = [{ id: 2, name: 'SAP', url: null }];
        systemPanel(fixture)!.querySelector<HTMLButtonElement>('[data-cy="system-edit"]')!.click();
        await settle(fixture);

        expect(opened[1].instance['url']).toBe('https://sap.example.com');
        expect(systemPanel(fixture)!.querySelector('[data-cy="system-panel-url"]')).toBeNull();
      });

      it('lists the other Integrations a System is on, each linking to its canvas', () => {
        const fixture = openToEdit();

        const links = all(clickSystem(fixture, 'SAP')!, '[data-cy="system-panel-also-on-link"]');

        expect(links.map(link => [link.textContent!.trim(), link.getAttribute('href')])).toEqual([['Invoice process', '/integrations/3']]);
        expect(clickSystem(fixture, 'Webshop')!.querySelector('[data-cy="system-panel-also-on"]')).toBeNull();
      });

      it('reads the other canvas anew when an Also on link opens it', () => {
        const fixture = openToEdit();
        clickSystem(fixture, 'SAP');

        fixture.componentRef.setInput('id', '3');
        fixture.detectChanges();

        expect(find).toHaveBeenLastCalledWith(3);
        expect(findSystems).toHaveBeenLastCalledWith(3);
        expect(systemPanel(fixture)).toBeNull();
      });

      it('shows the Systems of an Integration without Flows, with the + to add one', () => {
        const fixture = openToEdit([flow(9, 'Invoice intake', [timer(90)], { integrationId: 2 })], [placements[1]]);

        expect(fixture.nativeElement.querySelector('[data-cy="canvas-add-first"]')).not.toBeNull();
        expect(names(fixture)).toEqual(['SAP']);
        expect(all(fixture.nativeElement, '[data-cy="integration-node"]')).toEqual([]);
      });

      describe('lines', () => {
        /** Drops a line dragged from a connector as Foblex reports it: on the connector of a Flow or System, which it also picks for a drop on the node, or on nothing. */
        const drop = (fixture: ComponentFixture<IntegrationCanvasComponent>, sourceId: string, targetId?: string): void => {
          const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
          draggable.fCreateConnection.emit(new FCreateConnectionEvent(sourceId, targetId, { x: 0, y: 0 }));
          fixture.detectChanges();
        };
        const lines = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
          all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label')!);
        const lineNamed = (fixture: ComponentFixture<IntegrationCanvasComponent>, label: string): HTMLElement =>
          all(fixture.nativeElement, '[data-cy="system-line"]').find(line => line.getAttribute('aria-label') === label)!;
        const linePanel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement | null =>
          fixture.nativeElement.querySelector('[data-cy="system-line-panel"]');
        const refusal = (fixture: ComponentFixture<IntegrationCanvasComponent>): string | undefined =>
          shown(fixture.nativeElement, 'canvas-refusal-reason');
        /** Clicks a line as Foblex reports it. */
        const selectLine = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string): void => {
          const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
          draggable.fSelectionChange.emit(new FSelectionChangeEvent([], [], [`system-line-${key}`]));
          fixture.detectChanges();
        };
        const click = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): void => {
          fixture.nativeElement.querySelector(`[data-cy="${cy}"]`).click();
          fixture.detectChanges();
        };
        const pressKey = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string, target: EventTarget = document): void => {
          target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          fixture.detectChanges();
        };

        it('gives each System a dot to drag from and a connector to drop on, and each node the connectors lines end on', () => {
          const fixture = openToEdit();
          const sapNode = systemNamed(fixture, 'SAP');

          expect(sapNode.querySelector('[data-cy="system-connector"]')!.getAttribute('data-f-connector-id')).toBe('system-out-2');
          expect(sapNode.querySelector('[data-f-connector-id="system-in-2"]')!.getAttribute('data-f-connector-type')).toBe('target');
          expect(
            all(nodeNamed(fixture, 'Order store'), '.integration-connector-lines').map(c => c.getAttribute('data-f-connector-id')),
          ).toEqual(['flow-lines-3', 'flow-lines-3-top', 'flow-lines-3-bottom']);
        });

        it('draws a line from a System dropped on a Flow as an unsaved change, and Save sends it', () => {
          const fixture = openToEdit(orderFlows, placements, inDefault);
          const positions = [fNode(fixture, 'system-1').position(), fNode(fixture, 'system-2').position()];

          drop(fixture, 'system-out-2', 'in-5');

          expect(lines(fixture)).toEqual(['Webshop sends to Order intake', 'Order store sends to SAP', 'SAP sends to Order audit']);
          expect([saveState(fixture), refusal(fixture)]).toEqual(['Unsaved changes', undefined]);
          expect(all(fixture.nativeElement, '[data-cy="channel-label"]').length).toBe(5);
          // Webshop was never placed: without being kept where it is shown, a new line could have the layout move it.
          expect([fNode(fixture, 'system-1').position(), fNode(fixture, 'system-2').position()]).toEqual(positions);

          save(fixture);
          expect(saveCanvas.mock.calls[0][2]).toEqual([]);
          expect(saveCanvas.mock.calls[0][3][1]).toEqual({ ...sapSaved, lines: [...sapSaved.lines, { flowId: 5, direction: 'TO_FLOW' }] });
        });

        it("draws a line, not a Channel, from a Flow's way out dropped on a System", () => {
          const fixture = openToEdit();

          drop(fixture, 'way-51', 'system-in-1');

          expect(lines(fixture)).toContain('Order audit sends to Webshop');
          expect([fixture.componentInstance.flowsChanged(), fixture.componentInstance.channels().length]).toEqual([false, 5]);
          expect(saveState(fixture)).toBe('Unsaved changes');
        });

        it('draws nothing for a System dropped on a System or on nothing, and refuses a line that is there already', () => {
          const fixture = openToEdit();

          drop(fixture, 'system-out-1', 'system-in-2');
          drop(fixture, 'system-out-1');
          expect([lines(fixture).length, saveState(fixture), refusal(fixture)]).toEqual([2, '', undefined]);

          drop(fixture, 'system-out-1', 'in-1');
          expect([lines(fixture).length, saveState(fixture), refusal(fixture)]).toEqual([2, '', 'Webshop already sends to Order intake.']);
        });

        it('draws a line each way between a System and a Flow on the halves of both nodes, so they do not overlap', () => {
          const fixture = openToEdit();

          drop(fixture, 'system-out-2', 'in-3');

          expect(fixture.componentInstance.systemLines().map(line => [line.label, line.from, line.to])).toEqual([
            ['Webshop sends to Order intake', 'system-lines-1', 'flow-lines-1'],
            ['Order store sends to SAP', 'flow-lines-3-bottom', 'system-lines-2-bottom'],
            ['SAP sends to Order store', 'system-lines-2-top', 'flow-lines-3-top'],
          ]);
        });

        it('opens a panel on a click on a line, or Enter on it, saying who sends to whom, and marks the line', () => {
          const fixture = openToEdit();
          const line = lineNamed(fixture, 'Order store sends to SAP');
          expect([line.getAttribute('tabindex'), line.getAttribute('role')]).toEqual(['0', 'button']);

          selectLine(fixture, '2-3-FROM_FLOW');

          expect(shown(linePanel(fixture)!, 'system-line-label')).toBe('Order store sends to SAP');
          expect(line.classList).toContain('integration-system-line-selected');
          expect(fixture.nativeElement.querySelector('[data-cy="system-line-reverse"]').disabled).toBe(false);

          pressKey(fixture, 'Escape');
          expect(linePanel(fixture)).toBeNull();
          pressKey(fixture, 'Enter', lineNamed(fixture, 'Webshop sends to Order intake'));
          expect(shown(linePanel(fixture)!, 'system-line-label')).toBe('Webshop sends to Order intake');
          expect(systemPanel(fixture)).toBeNull();
        });

        it('reverses the selected line as an unsaved change, and keeps its panel open on it', () => {
          const fixture = openToEdit(orderFlows, placements, inDefault);
          selectLine(fixture, '2-3-FROM_FLOW');

          click(fixture, 'system-line-reverse');

          expect(lines(fixture)).toEqual(['Webshop sends to Order intake', 'SAP sends to Order store']);
          expect(shown(linePanel(fixture)!, 'system-line-label')).toBe('SAP sends to Order store');
          expect(saveState(fixture)).toBe('Unsaved changes');
          save(fixture);
          expect(saveCanvas.mock.calls[0][3][1].lines).toEqual([
            { flowId: 3, direction: 'TO_FLOW' },
            { flowId: 99, direction: 'TO_FLOW' },
          ]);
        });

        it('does not reverse a line whose reverse is there already, and says why', () => {
          const fixture = openToEdit();
          drop(fixture, 'system-out-2', 'in-3');

          selectLine(fixture, '2-3-FROM_FLOW');

          const reverse: HTMLButtonElement = fixture.nativeElement.querySelector('[data-cy="system-line-reverse"]');
          expect([reverse.disabled, reverse.title]).toEqual([true, 'SAP already sends to Order store.']);
        });

        it('deletes the selected line with its button, the Delete key or Backspace, unless the user is typing', () => {
          const fixture = openToEdit();
          drop(fixture, 'system-out-2', 'in-5');

          selectLine(fixture, '2-3-FROM_FLOW');
          click(fixture, 'system-line-delete');
          expect([lines(fixture), linePanel(fixture), saveState(fixture)]).toEqual([
            ['Webshop sends to Order intake', 'SAP sends to Order audit'],
            null,
            'Unsaved changes',
          ]);

          selectLine(fixture, '2-5-TO_FLOW');
          const input = document.createElement('input');
          fixture.nativeElement.appendChild(input);
          pressKey(fixture, 'Delete', input);
          expect(lines(fixture).length).toBe(2);
          pressKey(fixture, 'Delete');
          expect(lines(fixture)).toEqual(['Webshop sends to Order intake']);

          selectLine(fixture, '1-1-TO_FLOW');
          pressKey(fixture, 'Backspace');
          expect(lines(fixture)).toEqual([]);
        });

        it('places a System taken off before Save again as it was saved, with its id and its lines to the Flows still drawn', async () => {
          const fixture = openToEdit(orderFlows, placements, inDefault);
          clickSystem(fixture, 'SAP')!.querySelector<HTMLButtonElement>('[data-cy="system-remove"]')!.click();
          fixture.detectChanges();
          answers = [sap];

          menu(fixture, 'canvas-place-system');
          await settle(fixture);

          expect(lines(fixture)).toEqual(['Webshop sends to Order intake', 'Order store sends to SAP']);
          expect(fNode(fixture, 'system-2').position()).toEqual({ x: 1200, y: 0 });
          save(fixture);
          // The line to a Flow this canvas does not draw stays off.
          expect(saveCanvas.mock.calls[0][3][1]).toEqual({ ...sapSaved, lines: [{ flowId: 3, direction: 'FROM_FLOW' }] });
        });
      });

      describe("attaching a System by the Flow's role", () => {
        const lines = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
          all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label')!);
        const lineNamed = (fixture: ComponentFixture<IntegrationCanvasComponent>, label: string): HTMLElement =>
          all(fixture.nativeElement, '[data-cy="system-line"]').find(line => line.getAttribute('aria-label') === label)!;
        const flowPanel = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLElement => {
          nodeNamed(fixture, name).click();
          fixture.detectChanges();
          return fixture.nativeElement.querySelector('[data-cy="flow-panel"]');
        };
        const cardButton = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): HTMLButtonElement | null =>
          nodeNamed(fixture, name).querySelector('[data-cy="node-add-system"]');
        const flowAt = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: number): { x: number; y: number } =>
          fNode(fixture, `flow-${id}`).position();

        it('offers a source System to a Source Flow, an enrich System to an Action Flow and a destination System to a Sink Flow', () => {
          const fixture = openToEdit();

          expect(
            ['Order intake', 'Order check', 'Order store'].map(name => [
              shown(flowPanel(fixture, name), 'panel-add-system'),
              cardButton(fixture, name)!.getAttribute('aria-label'),
            ]),
          ).toEqual([
            ['Add a source System', 'Add a source System to Order intake'],
            ['Add an enrich System', 'Add an enrich System to Order check'],
            ['Add a destination System', 'Add a destination System to Order store'],
          ]);
          // Like the + buttons, it does not start a drag of the card.
          expect(cardButton(fixture, 'Order store')!.hasAttribute('fDragBlocker')).toBe(true);
        });

        it('offers no System to a Flow of another Integration', () => {
          const fixture = openToEdit();

          expect(cardButton(fixture, 'Order lookup')).toBeNull();
          expect(flowPanel(fixture, 'Order lookup').querySelector('[data-cy="panel-add-system"]')).toBeNull();
        });

        it('places a System picked for an Action Flow below it, draws a line that enriches it, and Save sends both', async () => {
          const fixture = openToEdit(orderFlows, placements, inDefault);
          answers = [crm];

          cardButton(fixture, 'Order check')!.click();
          await settle(fixture);

          expect(opened.map(({ component, instance }) => [component, instance])).toEqual([
            [PlaceSystemDialogComponent, { placedIds: [1, 2], attach: { title: 'Add an enrich System to Order check', action: 'Add' } }],
          ]);
          // The click neither selects the card nor opens its panel.
          expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
          const check = flowAt(fixture, 2);
          const spot = fNode(fixture, 'system-3').position();
          expect(spot).toEqual({ x: check.x + 20, y: check.y + 136 });
          expect(lines(fixture)).toContain('CRM enriches Order check');
          expect(fixture.componentInstance.systemLines().find(line => line.label === 'CRM enriches Order check')).toMatchObject({
            from: 'flow-lines-2',
            to: 'system-lines-3',
            sourceSide: 'bottom',
            targetSide: 'top',
          });
          expect(lineNamed(fixture, 'CRM enriches Order check').querySelector('[data-cy="system-line-start-marker"]')).not.toBeNull();
          expect(lineNamed(fixture, 'Webshop sends to Order intake').querySelector('[data-cy="system-line-start-marker"]')).toBeNull();
          expect(saveState(fixture)).toBe('Unsaved changes');

          save(fixture);
          expect(saveCanvas.mock.calls[0][3][2]).toEqual({
            id: undefined,
            systemId: 3,
            ...spot,
            lines: [{ flowId: 2, direction: 'ENRICH' }],
          });
        });

        it('places a System created for a Sink Flow right of it, with a line from the Flow', async () => {
          const fixture = openToEdit();
          answers = ['new', { id: 4, name: 'Billing' }];

          flowPanel(fixture, 'Order audit').querySelector<HTMLButtonElement>('[data-cy="panel-add-system"]')!.click();
          await settle(fixture);

          expect(opened.map(({ component }) => component)).toEqual([PlaceSystemDialogComponent, SystemDialogComponent]);
          const audit = flowAt(fixture, 5);
          expect(fNode(fixture, 'system-4').position()).toEqual({ x: audit.x + 300, y: audit.y + 20 });
          expect(lines(fixture)).toContain('Order audit sends to Billing');
        });

        it('brings a System it places out of sight into view, and leaves one in full view where it is', async () => {
          const fixture = openToEdit();
          const canvas = fixture.debugElement.query(By.directive(FCanvasComponent)).injector.get(FCanvasComponent);
          const center = jest.spyOn(canvas, 'centerGroupOrNode').mockImplementation(() => undefined);
          const box = (left: number, width: number) => ({ left, right: left + width, top: 40, bottom: 136, width, height: 96 }) as DOMRect;
          const area = fixture.nativeElement.querySelector('.integration-canvas-area');
          const measure = jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (this === area) {
              return box(0, 455);
            }
            // Billing lands right of the panel's edge; SAP stands in full view.
            return this.getAttribute('data-f-node-id') === 'system-4' ? box(500, 180) : box(40, 180);
          });

          answers = ['new', { id: 4, name: 'Billing' }];
          flowPanel(fixture, 'Order audit').querySelector<HTMLButtonElement>('[data-cy="panel-add-system"]')!.click();
          await settle(fixture);
          expect(center).toHaveBeenCalledWith('system-4', false, false);

          center.mockClear();
          answers = [sap];
          flowPanel(fixture, 'Create order').querySelector<HTMLButtonElement>('[data-cy="panel-add-system"]')!.click();
          await settle(fixture);
          expect(lines(fixture)).toContain('SAP sends to Create order');
          expect(center).not.toHaveBeenCalledWith('system-2', expect.anything());
          measure.mockRestore();
        });

        it('only draws the line to a System that is on the canvas already, from the System for a Source Flow', async () => {
          const fixture = openToEdit(orderFlows, placements, inDefault);
          answers = [sap];

          flowPanel(fixture, 'Create order').querySelector<HTMLButtonElement>('[data-cy="panel-add-system"]')!.click();
          await settle(fixture);

          expect(names(fixture)).toEqual(['Webshop', 'SAP']);
          expect(fNode(fixture, 'system-2').position()).toEqual({ x: 1200, y: 0 });
          expect(lines(fixture)).toEqual(['Webshop sends to Order intake', 'Order store sends to SAP', 'SAP sends to Create order']);
          save(fixture);
          expect(saveCanvas.mock.calls[0][3][1]).toEqual({ ...sapSaved, lines: [...sapSaved.lines, { flowId: 6, direction: 'TO_FLOW' }] });
        });

        it('says why when the line is there already, and changes nothing on Cancel', async () => {
          const fixture = openToEdit();
          answers = [{ id: 1, name: 'Webshop' }];

          cardButton(fixture, 'Order intake')!.click();
          await settle(fixture);
          expect([shown(fixture.nativeElement, 'canvas-refusal-reason'), saveState(fixture)]).toEqual([
            'Webshop already sends to Order intake.',
            '',
          ]);

          cardButton(fixture, 'Order store')!.click();
          await settle(fixture);
          expect([names(fixture), lines(fixture).length, saveState(fixture)]).toEqual([['Webshop', 'SAP'], 2, '']);
        });

        it('shows a line that enriches without Reverse, saying the Flow asks the System', async () => {
          const fixture = openToEdit();
          answers = [sap];
          cardButton(fixture, 'Order check')!.click();
          await settle(fixture);

          const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
          draggable.fSelectionChange.emit(new FSelectionChangeEvent([], [], ['system-line-2-2-ENRICH']));
          fixture.detectChanges();

          const panel = fixture.nativeElement.querySelector('[data-cy="system-line-panel"]');
          expect(shown(panel, 'system-line-label')).toBe('SAP enriches Order check');
          expect(shown(panel, 'system-line-hint')).toContain('The Flow asks the System and carries on with its answer.');
          expect(panel.querySelector('[data-cy="system-line-reverse"]')).toBeNull();
          expect(panel.querySelector('[data-cy="system-line-delete"]')).not.toBeNull();
        });

        it('shows no System button while saving', () => {
          const fixture = openToEdit();
          fixture.componentInstance.saving.set(true);
          fixture.detectChanges();

          expect(cardButton(fixture, 'Order intake')).toBeNull();
          expect(flowPanel(fixture, 'Order intake').querySelector<HTMLButtonElement>('[data-cy="panel-add-system"]')!.disabled).toBe(true);
        });
      });
    });

    it('draws no Channel to a System', () => {
      const fixture = open(orderFlows, { systems: of(placements) });
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fCreateConnection.emit(new FCreateConnectionEvent('way-30', 'system-lines-2', { x: 0, y: 0 }));
      fixture.detectChanges();

      expect(fixture.componentInstance.unsaved()).toBe(false);
      expect(fixture.nativeElement.querySelector('[data-cy="canvas-refusal"]')).toBeNull();
    });
  });

  describe('undo and redo', () => {
    /** A Source that sends nothing yet, a Sync receiver and a Flow without a role, beside a System without lines. */
    const undoFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10)]), { type: 'source' }),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      flow(3, 'Order check', chain(3, [timer(30)])),
    ];
    const webshop: ISystem = { id: 1, name: 'Webshop', integrations: [{ id: 1, name: 'Order process' }] };
    const crm: ISystem = { id: 3, name: 'CRM', integrations: [] };
    const webshopPlaced: ISystemPlacement = { id: 10, systemId: 1, name: 'Webshop', x: 1200, y: 0, lines: [] };

    /** What each dialog closes with, in turn; none closes it without one. */
    let answers: unknown[];

    function openToUndo(options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
      const fixture = open(undoFlows, { systems: of([webshopPlaced]), allSystems: [webshop, crm], ...options });
      answers = [];
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => {
        const answer = answers.shift();
        return {
          componentInstance: {},
          result: answer ? Promise.resolve(answer) : Promise.reject(new Error('closed')),
        } as NgbModalRef;
      });
      return fixture;
    }

    const settle = async (fixture: ComponentFixture<IntegrationCanvasComponent>): Promise<void> => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      fixture.detectChanges();
    };
    /** Presses Ctrl and the key; whether the browser was kept from handling it. */
    const press = (
      fixture: ComponentFixture<IntegrationCanvasComponent>,
      key: string,
      init: KeyboardEventInit = {},
      target: EventTarget = document,
    ): boolean => {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event.defaultPrevented;
    };
    const emit = (fixture: ComponentFixture<IntegrationCanvasComponent>): FDraggableDirective =>
      fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
    const drop = (fixture: ComponentFixture<IntegrationCanvasComponent>, sourceId: string, targetId: string): void => {
      emit(fixture).fCreateConnection.emit(new FCreateConnectionEvent(sourceId, targetId, { x: 0, y: 0 }));
      fixture.detectChanges();
    };
    const move = (fixture: ComponentFixture<IntegrationCanvasComponent>, id: string, x: number, y: number): void => {
      emit(fixture).fMoveNodes.emit(new FMoveNodesEvent([{ id, position: { x, y } }]));
      fixture.detectChanges();
    };
    const button = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
    /** Whether Ctrl+Z and Ctrl+Y would undo and redo now. */
    const buttonsEnabled = (fixture: ComponentFixture<IntegrationCanvasComponent>): boolean[] => [
      fixture.componentInstance.canUndo(),
      fixture.componentInstance.canRedo(),
    ];
    const channelsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.channels().map(channel => `${channel.fromName} → ${channel.toName}`);
    const linesShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label')!);
    const systemsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.systems().map(system => `${system.name} ${system.position.x},${system.position.y}`);
    const at = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): { x: number; y: number } =>
      fixture.componentInstance.nodes().find(node => node.name === name)!.position;
    const role = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): string | undefined =>
      shown(nodeNamed(fixture, name), 'node-role');
    const nodeView = (
      fixture: ComponentFixture<IntegrationCanvasComponent>,
      name: string,
    ): ReturnType<IntegrationCanvasComponent['nodes']>[number] => fixture.componentInstance.nodes().find(node => node.name === name)!;
    const drawIntakeToStore = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => drop(fixture, 'way-10', 'in-2');

    it('undoes a drawn Channel with Ctrl+Z and redoes it with Ctrl+Y or Ctrl+Shift+Z, keeping every card where it is', () => {
      const fixture = openToUndo();
      const positions = fixture.componentInstance.nodes().map(node => node.position);
      expect(buttonsEnabled(fixture)).toEqual([false, false]);
      expect([button(fixture, 'canvas-undo'), button(fixture, 'canvas-redo')]).toEqual([null, null]);

      drawIntakeToStore(fixture);
      expect([channelsShown(fixture), buttonsEnabled(fixture)]).toEqual([['Order intake → Order store'], [true, false]]);

      expect(press(fixture, 'z')).toBe(true);
      expect([channelsShown(fixture), buttonsEnabled(fixture), fixture.componentInstance.unsaved()]).toEqual([[], [false, true], false]);
      expect(fixture.componentInstance.nodes().map(node => node.position)).toEqual(positions);

      expect(press(fixture, 'y')).toBe(true);
      expect([channelsShown(fixture), buttonsEnabled(fixture)]).toEqual([['Order intake → Order store'], [true, false]]);

      press(fixture, 'z');
      expect(channelsShown(fixture)).toEqual([]);
      press(fixture, 'Z', { shiftKey: true });
      expect(channelsShown(fixture)).toEqual(['Order intake → Order store']);
      press(fixture, 'z', { ctrlKey: false, metaKey: true });
      expect(channelsShown(fixture)).toEqual([]);
      press(fixture, 'y', { ctrlKey: false, metaKey: true });
      expect(channelsShown(fixture)).toEqual(['Order intake → Order store']);
    });

    it('undoes a move, a role, a placed System, a moved System and a line to a System, one step each, the last first', async () => {
      const fixture = openToUndo();
      const check = at(fixture, 'Order check');
      const systems = systemsShown(fixture);

      move(fixture, 'flow-3', 40, 300);
      fixture.componentInstance.chooseRole(nodeView(fixture, 'Order check'), 'action');
      fixture.detectChanges();
      answers = [crm];
      fixture.nativeElement.querySelector('[data-cy="canvas-add"]').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-cy="canvas-place-system"]').click();
      await settle(fixture);
      const placed = systemsShown(fixture);
      move(fixture, 'system-1', 1300, 40);
      drop(fixture, 'system-out-1', 'in-3');
      expect(linesShown(fixture)).toEqual(['Webshop sends to Order check']);
      expect(systemsShown(fixture)).toEqual([`Webshop 1300,40`, placed[1]]);

      press(fixture, 'z');
      expect(linesShown(fixture)).toEqual([]);
      press(fixture, 'z');
      expect(systemsShown(fixture)).toEqual(placed);
      press(fixture, 'z');
      expect(systemsShown(fixture)).toEqual(systems);
      expect(role(fixture, 'Order check')).toBe('Action');
      press(fixture, 'z');
      expect([role(fixture, 'Order check'), at(fixture, 'Order check')]).toEqual(['Source', { x: 40, y: 300 }]);
      press(fixture, 'z');
      expect([at(fixture, 'Order check'), fixture.componentInstance.unsaved(), buttonsEnabled(fixture)]).toEqual([
        check,
        false,
        [false, true],
      ]);
    });

    it('records nothing for a drop where a card already stands, nor for a refused edit', () => {
      const fixture = openToUndo();
      const check = at(fixture, 'Order check');

      move(fixture, 'flow-3', check.x, check.y);
      drop(fixture, 'system-out-1', 'in-3');
      drop(fixture, 'system-out-1', 'in-3');
      press(fixture, 'z');

      expect([linesShown(fixture), buttonsEnabled(fixture)]).toEqual([[], [false, true]]);
    });

    it('undoes a System attached to a Flow, placed and lined, in one step', async () => {
      const fixture = openToUndo();
      answers = [crm];

      nodeNamed(fixture, 'Order store').querySelector<HTMLButtonElement>('[data-cy="node-add-system"]')!.click();
      await settle(fixture);
      expect(linesShown(fixture)).toEqual(['Order store sends to CRM']);

      press(fixture, 'z');
      expect([linesShown(fixture), fixture.componentInstance.systems().map(system => system.name), buttonsEnabled(fixture)]).toEqual([
        [],
        ['Webshop'],
        [false, true],
      ]);
      press(fixture, 'y');
      expect(linesShown(fixture)).toEqual(['Order store sends to CRM']);
    });

    it('keeps a new name, stored at once, when the Channel drawn before it is undone', () => {
      const fixture = openToUndo();
      drawIntakeToStore(fixture);
      const field = renameField(fixture, 'Order intake');
      typeName(fixture, field, 'Order entry');
      pressOn(fixture, field, 'Enter');

      press(fixture, 'z');

      expect([channelsShown(fixture), shown(nodeNamed(fixture, 'Order entry'), 'node-name')]).toEqual([[], 'Order entry']);
      expect(fixture.componentInstance.unsaved()).toBe(false);
      press(fixture, 'y');
      expect(channelsShown(fixture)).toEqual(['Order entry → Order store']);
    });

    it('undoes a Flow added from a + with the Channel to it in one step, and redoes both', async () => {
      const fixture = openToUndo();
      const check = at(fixture, 'Order check');
      move(fixture, 'flow-3', 40, 300);
      answers = [{ role: 'sink', name: 'Order mail', editorType: 'visual', channel: { kind: 'Async' } }];
      const names = (): string[] => fixture.componentInstance.nodes().map(node => node.name);

      nodeNamed(fixture, 'Order intake').querySelector<HTMLElement>('[data-cy="node-add-after"]')!.click();
      await settle(fixture);
      expect(channelsShown(fixture)).toEqual(['Order intake → Order mail']);

      press(fixture, 'z');
      expect([names(), channelsShown(fixture), at(fixture, 'Order check')]).toEqual([
        ['Order intake', 'Order store', 'Order check'],
        [],
        { x: 40, y: 300 },
      ]);
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();

      press(fixture, 'y');
      expect([names(), channelsShown(fixture)]).toEqual([
        ['Order intake', 'Order store', 'Order check', 'Order mail'],
        ['Order intake → Order mail'],
      ]);

      press(fixture, 'z');
      press(fixture, 'z');
      // The Flow is stored, so with the add undone Save would delete it.
      expect([at(fixture, 'Order check'), names(), fixture.componentInstance.unsaved(), buttonsEnabled(fixture)]).toEqual([
        check,
        ['Order intake', 'Order store', 'Order check'],
        true,
        [false, true],
      ]);
    });

    it('leaves the keys to a field being typed in, and keeps them from the browser while a dialog is open without undoing', () => {
      const fixture = openToUndo();
      drawIntakeToStore(fixture);
      const field = document.createElement('input');
      fixture.nativeElement.appendChild(field);

      expect(press(fixture, 'z', {}, field)).toBe(false);
      expect(channelsShown(fixture)).toEqual(['Order intake → Order store']);

      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'hasOpenModals').mockReturnValue(true);
      expect(press(fixture, 'z')).toBe(true);
      expect(channelsShown(fixture)).toEqual(['Order intake → Order store']);
    });

    it('neither undoes nor redoes while saving', () => {
      const fixture = openToUndo();
      drawIntakeToStore(fixture);

      fixture.componentInstance.saving.set(true);
      fixture.detectChanges();
      press(fixture, 'z');

      expect([channelsShown(fixture), buttonsEnabled(fixture)]).toEqual([['Order intake → Order store'], [false, false]]);
    });

    it('forgets every step on Save and on Refresh', async () => {
      const fixture = openToUndo(inDefault);
      drawIntakeToStore(fixture);

      button(fixture, 'canvas-save').click();
      fixture.detectChanges();
      expect([saveCanvas.mock.calls.length, buttonsEnabled(fixture)]).toEqual([1, [false, false]]);

      move(fixture, 'flow-3', 40, 300);
      expect(buttonsEnabled(fixture)).toEqual([true, false]);
      await fixture.componentInstance.refresh();
      fixture.detectChanges();
      expect([buttonsEnabled(fixture), at(fixture, 'Order check')]).toEqual([[false, false], { x: 40, y: 300 }]);
    });
  });

  describe('opening another Integration', () => {
    const flows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10)]), { type: 'source' }),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)]), { type: 'sink' }),
      flow(9, 'Invoice intake', [timer(90)], { integrationId: 2 }),
    ];
    const webshop: ISystemPlacement = { id: 10, systemId: 1, name: 'Webshop', x: 1200, y: 0, lines: [] };
    type Canvas = ComponentFixture<IntegrationCanvasComponent>;
    const failure = new HttpErrorResponse({ status: 500 });
    const emit = (fixture: Canvas): FDraggableDirective =>
      fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
    const drawIntakeToStore = (fixture: Canvas): void => {
      emit(fixture).fCreateConnection.emit(new FCreateConnectionEvent('way-10', 'in-2', { x: 0, y: 0 }));
      fixture.detectChanges();
    };
    const openOther = (fixture: Canvas, id = '2'): void => {
      fixture.componentRef.setInput('id', id);
      fixture.detectChanges();
    };
    const names = (fixture: Canvas): string[] => fixture.componentInstance.nodes().map(node => node.name);
    /** What the header and the banners say, and whether Save stands out as having something to save. */
    const said = (fixture: Canvas): unknown[] => [
      shown(fixture.nativeElement, 'canvas-save-state'),
      shown(fixture.nativeElement, 'canvas-save-error'),
      fixture.componentInstance.refusal()?.reason,
      fixture.nativeElement.querySelector('[data-cy="canvas-save"]').classList.contains('btn-fx-primary'),
    ];
    const clean = ['', undefined, undefined, false];
    const settle = async (fixture: Canvas): Promise<void> => {
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      fixture.detectChanges();
    };

    it('has nothing to save while the first one loads or when that fails', () => {
      const answer = new Subject<IIntegration>();
      const fixture = open(flows, { integration: answer });
      expect(said(fixture)).toEqual(clean);

      answer.error(failure);
      fixture.detectChanges();

      expect(said(fixture)).toEqual(clean);
    });

    it('starts clean after leaving without saving, also when it can not be loaded', () => {
      const fixture = open(flows, { systems: of([webshop]) });
      const answer = new Subject<HttpResponse<IIntegration>>();
      drawIntakeToStore(fixture);
      emit(fixture).fMoveNodes.emit(new FMoveNodesEvent([{ id: 'system-1', position: { x: 900, y: 400 } }]));
      saveCanvas.mockReturnValueOnce(throwError(() => failure));
      fixture.componentInstance.save();
      fixture.componentInstance.refusal.set({ reason: 'Not possible.' });
      fixture.detectChanges();
      expect(said(fixture)).toEqual(['Unsaved changes', 'The changes could not be saved.', 'Not possible.', true]);
      find.mockReturnValueOnce(answer);

      openOther(fixture);
      expect(said(fixture)).toEqual(clean);

      answer.error(failure);
      fixture.detectChanges();
      expect(said(fixture)).toEqual(clean);
    });

    it('says nothing of a save of the one left that fails afterwards', () => {
      const fixture = open(flows);
      const answer = new Subject<void>();
      saveCanvas.mockReturnValueOnce(answer);
      drawIntakeToStore(fixture);
      fixture.componentInstance.save();

      openOther(fixture);
      answer.error(failure);
      fixture.detectChanges();

      expect([names(fixture), ...said(fixture)]).toEqual([['Invoice intake'], ...clean]);
    });

    it('is not replaced by the one left when that is read again after its save', () => {
      const fixture = open(flows);
      const answer = new Subject<HttpResponse<IIntegration>>();
      drawIntakeToStore(fixture);
      find.mockReturnValueOnce(answer);
      fixture.componentInstance.save();

      openOther(fixture);
      answer.next(new HttpResponse({ body: integrations[0] }));
      answer.complete();
      fixture.detectChanges();

      expect(names(fixture)).toEqual(['Invoice intake']);
    });

    it.each(['created', 'refused'])('draws and says nothing for a Flow of the one left that is %s afterwards', async outcome => {
      const fixture = open(flows);
      const answer = new Subject<IFlow>();
      createFlow.mockReturnValueOnce(answer);
      const choice = { role: 'sink', name: 'Order mail', editorType: 'visual', channel: { kind: 'Async' } };
      const dialog = { componentInstance: {}, result: Promise.resolve(choice) } as NgbModalRef;
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockReturnValue(dialog);
      nodeNamed(fixture, 'Order intake').querySelector<HTMLElement>('[data-cy="node-add-after"]')!.click();
      await settle(fixture);

      openOther(fixture);
      if (outcome === 'created') {
        answer.next(createdFlow(99, createFlow.mock.calls[0][1]));
        answer.complete();
      } else {
        answer.error(failure);
      }
      await settle(fixture);

      expect([names(fixture), ...said(fixture)]).toEqual([['Invoice intake'], ...clean]);
    });

    it('says nothing of a new name or notes of the one left that can not be stored afterwards', () => {
      const fixture = open(flows);
      const component = fixture.componentInstance;
      const answer = new Subject<HttpResponse<IFlow>>();
      flowUpdate.mockReturnValueOnce(answer);
      component.renaming.set({ id: 1, name: 'Order entry' });
      component.renameFlow();
      openOther(fixture);
      answer.error(failure);
      expect(component.refusal()).toBeUndefined();

      const stored = new Subject<HttpResponse<IFlow>>();
      flowUpdate.mockReturnValueOnce(stored);
      component.editingNotes.set({ id: 9, notes: 'Reads invoices' });
      component.storeNotes();
      openOther(fixture, '1');
      stored.error(failure);
      expect(component.refusal()).toBeUndefined();
    });
  });

  describe('deleting a Flow', () => {
    /** A running sender, the stopped Sync receiver it sends to, which has a line to a System, a Flow on its own and a Handler Flow. */
    const deleteFlows: IFlow[] = [
      flow(1, 'Order intake', chain(1, [timer(10), callFlow(11, 'SINK', 2)])),
      flow(2, 'Order store', chain(2, [callFlowSource(20), fileSink(21)])),
      flow(3, 'Order check', chain(3, [timer(30)])),
      flow(6, 'Create order', chain(6, [step(60, 'SOURCE', 'rest'), fileSink(61)])),
    ];
    const webshopPlaced: ISystemPlacement = {
      id: 10,
      systemId: 1,
      name: 'Webshop',
      x: 1200,
      y: 0,
      lines: [{ flowId: 2, direction: 'FROM_FLOW' }],
    };

    let asked: Record<string, unknown>[];

    function openToDelete(options: Parameters<typeof open>[1] = {}): ComponentFixture<IntegrationCanvasComponent> {
      const fixture = open(deleteFlows, { systems: of([webshopPlaced]), ...options });
      asked = [];
      jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open').mockImplementation(() => {
        const instance = {};
        asked.push(instance);
        return { componentInstance: instance, result: Promise.reject(new Error('closed')) } as NgbModalRef;
      });
      return fixture;
    }

    const select = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): void => {
      nodeNamed(fixture, name).click();
      fixture.detectChanges();
    };
    const pressKey = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };
    const pressCtrl = (fixture: ComponentFixture<IntegrationCanvasComponent>, key: string): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };
    const names = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.nodes().map(node => node.name);
    const channelsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      fixture.componentInstance.channels().map(channel => `${channel.fromName} → ${channel.toName}`);
    const linesShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      all(fixture.nativeElement, '[data-cy="system-line"]').map(line => line.getAttribute('aria-label')!);
    const positions = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] => [
      ...fixture.componentInstance.nodes().map(node => `${node.name} ${node.position.x},${node.position.y}`),
      ...fixture.componentInstance.systems().map(system => `${system.name} ${system.position.x},${system.position.y}`),
    ];
    const deleteButton = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLButtonElement =>
      fixture.nativeElement.querySelector('[data-cy="panel-delete"]');
    const save = (fixture: ComponentFixture<IntegrationCanvasComponent>): void => {
      fixture.nativeElement.querySelector('[data-cy="canvas-save"]').click();
      fixture.detectChanges();
    };

    it('deletes the selected stopped Flow with the Delete key, with the Channel into it and its line, keeping every other card and System where it is', () => {
      const fixture = openToDelete();
      const before = positions(fixture).filter(shownAt => !shownAt.startsWith('Order store'));
      expect([channelsShown(fixture), linesShown(fixture)]).toEqual([['Order intake → Order store'], ['Order store sends to Webshop']]);

      select(fixture, 'Order store');
      pressKey(fixture, 'Delete');

      expect(names(fixture)).toEqual(['Order intake', 'Order check', 'Create order']);
      expect([channelsShown(fixture), linesShown(fixture), positions(fixture)]).toEqual([[], [], before]);
      expect([fixture.componentInstance.selected(), fixture.componentInstance.unsaved()]).toEqual([undefined, true]);
      expect(fixture.nativeElement.querySelector('[data-cy="canvas-refusal"]')).toBeNull();
    });

    it('also deletes with Backspace, and is refused in the banner for a running Flow', () => {
      const fixture = openToDelete();
      select(fixture, 'Order intake');
      pressKey(fixture, 'Backspace');

      expect(shown(fixture.nativeElement, 'canvas-refusal-reason')).toBe('Order intake is running. Stop it first, then delete it.');
      expect(names(fixture)).toContain('Order intake');

      select(fixture, 'Order check');
      pressKey(fixture, 'Backspace');
      expect(names(fixture)).not.toContain('Order check');
    });

    it('is refused in the banner for a Flow whose status is not known yet', () => {
      const unknown = openToDelete({ status: id => (id === 3 ? NEVER : of('stopped')) });
      select(unknown, 'Order check');
      pressKey(unknown, 'Delete');
      expect(shown(unknown.nativeElement, 'canvas-refusal-reason')).toBe(
        "The status of Order check is not known yet, so it can't be deleted. Try again in a moment.",
      );
      expect([names(unknown), unknown.componentInstance.unsaved()]).toEqual([
        ['Order intake', 'Order store', 'Order check', 'Create order'],
        false,
      ]);
    });

    it("has a Delete Flow item in the panel's menu, disabled with the reason as its title when the Flow can't be deleted", () => {
      const fixture = openToDelete();
      select(fixture, 'Create order');
      expect([deleteButton(fixture).disabled, deleteButton(fixture).title]).toEqual([
        true,
        'Create order handles POST /orders of the API Orders, so it goes when that Operation is deleted in the API Designer.',
      ]);

      select(fixture, 'Order check');
      expect([deleteButton(fixture).disabled, deleteButton(fixture).title]).toEqual([
        false,
        'Deletes the Flow with the Channels into it and its lines to Systems once you save.',
      ]);
      deleteButton(fixture).click();
      fixture.detectChanges();

      expect([names(fixture), fixture.componentInstance.selected()]).toEqual([['Order intake', 'Order store', 'Create order'], undefined]);
    });

    it('brings the Flow back with its Channel and its line on Ctrl+Z, and deletes it again on Ctrl+Y', () => {
      const fixture = openToDelete();
      const before = positions(fixture);
      select(fixture, 'Order store');
      pressKey(fixture, 'Delete');

      pressCtrl(fixture, 'z');
      expect([names(fixture), channelsShown(fixture), linesShown(fixture), positions(fixture)]).toEqual([
        ['Order intake', 'Order store', 'Order check', 'Create order'],
        ['Order intake → Order store'],
        ['Order store sends to Webshop'],
        before,
      ]);
      expect(fixture.componentInstance.unsaved()).toBe(false);

      pressCtrl(fixture, 'y');
      expect([names(fixture), channelsShown(fixture), linesShown(fixture)]).toEqual([
        ['Order intake', 'Order check', 'Create order'],
        [],
        [],
      ]);
    });

    it('saves the deleted Flow with the sender that lost its hand-over and the System without the line, after reading its status again', () => {
      const fixture = openToDelete(inDefault);
      select(fixture, 'Order store');
      pressKey(fixture, 'Delete');
      getFlowStatus.mockClear();

      save(fixture);

      expect(saveCanvas).toHaveBeenCalledTimes(1);
      const [id, places, changedFlows, systems, roles, deletedFlows] = saveCanvas.mock.calls[0];
      expect([id, places.map((place: { id: number }) => place.id), roles, deletedFlows]).toEqual([1, [1, 3, 6], [], [2]]);
      expect([(changedFlows as ChangedFlow[]).map(changed => changed.id), systems]).toEqual([
        [1],
        [{ id: 10, systemId: 1, x: 1200, y: 0, lines: [] }],
      ]);
      expect(getFlowStatus.mock.calls[0]).toEqual([2]);
      expect(getFlowStatus.mock.invocationCallOrder[0]).toBeLessThan(saveCanvas.mock.invocationCallOrder[0]);
      // Read again, as after every saved Flow change.
      expect(flowQuery).toHaveBeenCalledTimes(2);
    });

    it('refuses the Save, sending nothing, when the deleted Flow was started since', () => {
      let storeStatus = 'stopped';
      const fixture = openToDelete({ status: id => of(id === 2 ? storeStatus : 'stopped'), ...inDefault });
      select(fixture, 'Order store');
      pressKey(fixture, 'Delete');
      storeStatus = 'started';

      save(fixture);

      expect(saveCanvas).not.toHaveBeenCalled();
      expect(shown(fixture.nativeElement, 'canvas-save-error')).toBe('Flow Order store is running. Stop it or undo the delete.');
      expect([names(fixture), fixture.componentInstance.unsaved(), fixture.componentInstance.saving()]).toEqual([
        ['Order intake', 'Order check', 'Create order'],
        true,
        false,
      ]);
    });

    it('names the deleted Flows when a Refresh asks before dropping the changes', async () => {
      const fixture = openToDelete();
      select(fixture, 'Order check');
      pressKey(fixture, 'Delete');

      await fixture.componentInstance.refresh();

      expect([asked[0]['title'], asked[0]['message']]).toEqual([
        'Discard the unsaved changes?',
        'Refresh reads every Flow again, so the Flows you deleted, the Channels you drew or deleted and the kinds you changed since the last save are lost. Where you moved Flows to and the roles you chose are kept.',
      ]);
    });
  });

  describe('Test and its Stats tab', () => {
    const button = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
    /** Sets the query parameters as the router does. */
    const showView = (fixture: ComponentFixture<IntegrationCanvasComponent>, view: string | undefined, tab?: string): void => {
      fixture.componentRef.setInput('view', view);
      fixture.componentRef.setInput('tab', tab);
      fixture.detectChanges();
    };
    const statsTab = { view: 'test', tab: 'stats' };
    const fNodes = (fixture: ComponentFixture<IntegrationCanvasComponent>): FNodeDirective[] =>
      fixture.debugElement.queryAll(By.directive(FNodeDirective)).map(element => element.injector.get(FNodeDirective));
    /** Which of Add, Save and Refresh are hidden (Save never is: the name can change in Test too), how many + buttons show, and whether every node is fixed and every dot disabled. */
    const designControls = (fixture: ComponentFixture<IntegrationCanvasComponent>): unknown[] => [
      ['canvas-add', 'canvas-save', 'refresh'].map(cy => button(fixture, cy).closest('[hidden], .d-none') !== null),
      all(fixture.nativeElement, '[data-cy="node-add-before"], [data-cy="node-add-after"], [data-cy="node-add-system"]').length > 0,
      fNodes(fixture).every(node => node.fDraggingDisabled()),
      all(fixture.nativeElement, '[data-cy="way-out-connector"]').every(dot => dot.classList.contains('f-connector-disabled')),
    ];
    const rows = (fixture: ComponentFixture<IntegrationCanvasComponent>): (string | undefined)[][] =>
      all(fixture.nativeElement, '[data-cy="stats-row"]').map(row => [
        shown(row, 'stats-name'),
        shown(row, 'stats-status'),
        shown(row, 'stats-counts') ?? shown(row, 'stats-note'),
      ]);
    const testQuery = (id: number): Record<string, unknown> => ({
      mode: 'edit',
      editor: 'flow',
      id,
      view: 'test',
      returnTo: '/integrations/1?view=test&tab=stats',
    });

    it('is the same canvas, read-only, with the stats of every Flow by name on the Stats tab, also at the old Stats address', () => {
      const fixture = open(orderFlows, { view: 'stats' });

      expect(designControls(fixture)).toEqual([[true, false, false], false, true, true]);
      expect([
        button(fixture, 'mode-toggle').getAttribute('aria-checked'),
        button(fixture, 'test-view-stats').getAttribute('aria-selected'),
      ]).toEqual(['true', 'true']);
      expect(rows(fixture)).toEqual([
        ['Create order', 'Stopped', 'Not running'],
        ['Order audit', 'Stopped', 'Not running'],
        ['Order check', 'Stopped', 'Not running'],
        ['Order intake', 'Running', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order queue', 'Stopped', 'Not running'],
        ['Order store', 'Stopped', 'Not running'],
      ]);
      expect(fixture.nativeElement.querySelector('[data-cy="stats-loading"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('[data-cy="stats-empty"]')).toBeNull();

      showView(fixture, 'test');
      expect([designControls(fixture), button(fixture, 'test-view-tester').getAttribute('aria-selected')]).toEqual([
        [[true, false, false], false, true, true],
        'true',
      ]);
      expect(fixture.nativeElement.querySelector('[data-cy="stats-panel"]')).toBeNull();

      showView(fixture, undefined);
      expect([designControls(fixture), button(fixture, 'mode-toggle').getAttribute('aria-checked')]).toEqual([
        [[false, false, false], true, false, false],
        'false',
      ]);
      expect(fixture.nativeElement.querySelector('[data-cy="integration-test-panel"]')).toBeNull();
    });

    it('says there are no statistics yet when the Integration has no Flows', () => {
      const fixture = open([], statsTab);

      expect([rows(fixture), shown(fixture.nativeElement, 'stats-empty')]).toEqual([[], 'No statistics available yet.']);
    });

    it('shows the last completed and failed time only when there is one', () => {
      const completedAt = new Date(2026, 11, 15, 9, 30, 5).getTime();
      const fixture = open(orderFlows, { ...statsTab, stats: () => of(flowStats('started', { lastCompleted: completedAt })) });
      const row = all(fixture.nativeElement, '[data-cy="stats-row"]')[0];

      expect([shown(row, 'stats-last-completed'), shown(row, 'stats-last-failed')]).toEqual([
        'Last completed 2026-12-15 09:30:05',
        undefined,
      ]);
    });

    it('switches to Test by the query parameter only, saving the changes first, and back to Design without asking', async () => {
      const fixture = open(orderFlows, inDefault);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const modal = jest.spyOn(fixture.debugElement.injector.get(NgbModal), 'open');
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-3', position: { x: 40, y: 300 } }]));
      nodeNamed(fixture, 'Order check').click();
      fixture.detectChanges();

      button(fixture, 'mode-toggle').click();
      await Promise.resolve();
      expect(saveCanvas).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenLastCalledWith([], { queryParams: { view: 'test', tab: null }, queryParamsHandling: 'merge' });
      showView(fixture, 'test');
      expect([fixture.componentInstance.unsaved(), fixture.nativeElement.querySelector('[data-cy="flow-panel"]')]).toEqual([false, null]);

      button(fixture, 'test-view-stats').click();
      expect(navigate).toHaveBeenLastCalledWith([], { queryParams: { view: 'test', tab: 'stats' }, queryParamsHandling: 'merge' });

      button(fixture, 'mode-toggle').click();
      expect(navigate).toHaveBeenLastCalledWith([], { queryParams: { view: null, tab: null }, queryParamsHandling: 'merge' });
      expect([modal.mock.calls.length, navigate.mock.calls.length, saveCanvas.mock.calls.length]).toEqual([0, 3, 1]);
    });

    it('stays in Design when the save before Test fails or is refused, and says why', async () => {
      const fixture = open(orderFlows, inDefault);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      saveCanvas.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      (fixture.componentInstance as any).moves.set(new Map([[3, { x: 40, y: 300 }]]));
      fixture.detectChanges();

      button(fixture, 'mode-toggle').click();
      await Promise.resolve();
      fixture.detectChanges();
      expect([navigate.mock.calls, fixture.componentInstance.saveError()]).toEqual([[], expect.stringContaining('could not be saved')]);

      fixture.componentInstance.nameControl.setValue(' ');
      button(fixture, 'mode-toggle').click();
      await Promise.resolve();
      expect([navigate.mock.calls, saveCanvas.mock.calls.length, fixture.componentInstance.nameSubmitted()]).toEqual([[], 1, true]);
    });

    it('switches with T, as the editors do, but not while typing', () => {
      const fixture = open(orderFlows);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      pressOn(fixture, fixture.nativeElement.querySelector('#field_integrationName'), 't');
      expect(navigate).not.toHaveBeenCalled();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
      expect(navigate).toHaveBeenLastCalledWith([], { queryParams: { view: 'test', tab: null }, queryParamsHandling: 'merge' });
    });

    it("fits the Flows into view when Test's sidebar narrows the canvas, not when leaving it", () => {
      const fixture = open(orderFlows);
      const canvas = fixture.debugElement.query(By.directive(FCanvasComponent)).injector.get(FCanvasComponent);
      const fitToScreen = jest.spyOn(canvas, 'fitToScreen').mockImplementation(() => undefined);

      showView(fixture, 'test');
      TestBed.tick();
      expect(fitToScreen).toHaveBeenCalledTimes(1);

      showView(fixture, undefined);
      TestBed.tick();
      expect(fitToScreen).toHaveBeenCalledTimes(1);
    });

    const panel = (fixture: ComponentFixture<IntegrationCanvasComponent>): HTMLElement =>
      fixture.nativeElement.querySelector('[data-cy="stats-panel"]');
    /** The titles of the stats sections shown, or the message of the stats sections when there are none. */
    const statsShown = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] => {
      const titles = all(panel(fixture), '.flow-stats-section h6').map(title => title.textContent!.trim());
      return titles.length ? titles : all(panel(fixture), '.flow-stats-empty').map(message => message.textContent!.trim());
    };
    const clickOn = (fixture: ComponentFixture<IntegrationCanvasComponent>, target: HTMLElement, init: MouseEventInit = {}): void => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ...init }));
      fixture.detectChanges();
    };
    const pathAndQuery = (link: HTMLElement): unknown[] => {
      const url = TestBed.inject(Router).parseUrl(link.getAttribute('href')!);
      return [url.root.children['primary'].segments.map(segment => segment.path), url.queryParams];
    };

    it("shows a clicked card's Flow with its status and stats as the stats popover of the Flows list does, and marks the card", () => {
      const fixture = open(orderFlows, statsTab);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      clickOn(fixture, nodeNamed(fixture, 'Order intake'));

      expect([shown(panel(fixture), 'stats-flow-name'), shown(panel(fixture), 'stats-flow-status')]).toEqual(['Order intake', 'Running']);
      expect(statsShown(fixture)).toEqual(['Runtime', 'Messages', 'Processing time']);
      expect(shown(panel(fixture), 'stats-flow')).toContain('Completed12');
      expect(pathAndQuery(panel(fixture).querySelector('[data-cy="stats-details"]')!)).toEqual([['flow', '1', 'stats'], {}]);
      expect(pathAndQuery(panel(fixture).querySelector('[data-cy="stats-open-test"]')!)).toEqual([
        ['flow', 'editor', '1'],
        { mode: 'edit', editor: 'flow', id: '1', view: 'test', returnTo: '/integrations/1?view=test&tab=stats' },
      ]);
      expect(nodeNamed(fixture, 'Order intake').classList).toContain('integration-node-selected');
      expect(all(fixture.nativeElement, '[data-cy="stats-row"]')).toEqual([]);
      expect(fixture.nativeElement.querySelector('[data-cy="flow-panel"]')).toBeNull();
      expect(navigate).not.toHaveBeenCalled();

      clickOn(fixture, nodeNamed(fixture, 'Order check'));
      expect([shown(panel(fixture), 'stats-flow-name'), statsShown(fixture)]).toEqual([
        'Order check',
        ["There are no stats while the Flow isn't running."],
      ]);
      expect(panel(fixture).querySelector('[data-cy="stats-details"]')).toBeNull();
    });

    it('says while the stats of the selected Flow are read and when they could not be, and leaves Show details out for a Camel route', () => {
      const route = flow(8, 'Order route', [step(80, 'ROUTE', '', { routeId: 100 })], { editorType: 'route' });
      const fixture = open([...orderFlows, route], {
        ...statsTab,
        stats: id => (id === 2 ? throwError(() => new HttpErrorResponse({ status: 500 })) : id === 3 ? NEVER : of(flowStats('started'))),
      });

      clickOn(fixture, nodeNamed(fixture, 'Order store'));
      expect(statsShown(fixture)).toEqual(['Loading stats…']);
      clickOn(fixture, nodeNamed(fixture, 'Order check'));
      expect(statsShown(fixture)).toEqual(['The stats could not be read.']);
      clickOn(fixture, nodeNamed(fixture, 'Order route'));
      expect([statsShown(fixture).length, panel(fixture).querySelector('[data-cy="stats-details"]')]).toEqual([3, null]);
    });

    it("updates the selected Flow's stats with the poll every 10 seconds", () => {
      jest.useFakeTimers();
      try {
        let checkStatus = 'stopped';
        const fixture = open(orderFlows, { ...statsTab, stats: id => of(flowStats(id === 2 ? checkStatus : 'stopped')) });
        clickOn(fixture, nodeNamed(fixture, 'Order check'));
        expect(statsShown(fixture)).toEqual(["There are no stats while the Flow isn't running."]);

        checkStatus = 'started';
        jest.advanceTimersByTime(10000);
        fixture.detectChanges();

        expect(statsShown(fixture)).toEqual(['Runtime', 'Messages', 'Processing time']);
      } finally {
        jest.useRealTimers();
      }
    });

    it('reads the stats of a selected Flow of another Integration, which the list leaves out', () => {
      const fixture = open(orderFlows, statsTab);
      getFlowStats.mockClear();

      clickOn(fixture, nodeNamed(fixture, 'Order lookup'));

      expect(getFlowStats.mock.calls.map(([id]) => id)).toContain(4);
      expect([shown(panel(fixture), 'stats-flow-name'), statsShown(fixture)]).toEqual([
        'Order lookup',
        ["There are no stats while the Flow isn't running."],
      ]);
    });

    it('opens a Flow in Test mode on a double click, also one of another Integration, but not after a pan', () => {
      const fixture = open(orderFlows, statsTab);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const doubleClick = (name: string): void => {
        const node = nodeNamed(fixture, name);
        clickOn(fixture, node);
        clickOn(fixture, node, { detail: 2 });
        node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      };

      doubleClick('Order check');
      doubleClick('Order lookup');
      const check = nodeNamed(fixture, 'Order check');
      check.dispatchEvent(new MouseEvent('pointerdown', { clientX: 0, clientY: 0 }));
      clickOn(fixture, check, { clientX: 50, clientY: 50 });
      check.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      pressOn(fixture, nodeNamed(fixture, 'Order store'), 'Enter');

      expect(navigate.mock.calls).toEqual([
        [['/flow/editor', 2], { queryParams: testQuery(2) }],
        [['/flow/editor', 4], { queryParams: testQuery(4) }],
      ]);
      expect(shown(panel(fixture), 'stats-flow-name')).toBe('Order store');

      showView(fixture, 'test');
      doubleClick('Order check');
      expect(navigate.mock.calls[2]).toEqual([
        ['/flow/editor', 2],
        { queryParams: { ...testQuery(2), returnTo: '/integrations/1?view=test' } },
      ]);
    });

    it("selects a row's Flow to show its stats instead of opening it", () => {
      const fixture = open(orderFlows, statsTab);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const row = all(fixture.nativeElement, '[data-cy="stats-row"]').find(shownRow => shown(shownRow, 'stats-name') === 'Order check')!;

      row.click();
      fixture.detectChanges();

      expect([
        shown(panel(fixture), 'stats-flow-name'),
        nodeNamed(fixture, 'Order check').classList.contains('integration-node-selected'),
      ]).toEqual(['Order check', true]);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('goes back to every Flow with the back button, Escape or a click on the empty canvas, not after a pan or on a Channel', () => {
      const fixture = open(orderFlows, statsTab);
      const select = (): void => clickOn(fixture, nodeNamed(fixture, 'Order check'));
      const listed = (): boolean => all(fixture.nativeElement, '[data-cy="stats-row"]').length > 0;
      const canvas: HTMLElement = fixture.nativeElement.querySelector('f-flow');

      select();
      fixture.nativeElement.querySelector('[data-cy="stats-back"]').click();
      fixture.detectChanges();
      expect(listed()).toBe(true);

      select();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(listed()).toBe(true);

      select();
      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      clickOn(fixture, canvas, { clientX: 50, clientY: 50 });
      clickOn(fixture, fixture.nativeElement.querySelector('[data-cy="channel-label"]'));
      expect([listed(), shown(panel(fixture), 'stats-flow-name')]).toEqual([false, 'Order check']);

      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      clickOn(fixture, canvas, { clientX: 1, clientY: 1 });
      expect([listed(), fixture.componentInstance.selectedId()]).toEqual([true, undefined]);
    });

    it('opens no Channel panel, deletes nothing and undoes nothing', () => {
      const fixture = open(orderFlows);
      const draggable = fixture.debugElement.query(By.directive(FDraggableDirective)).injector.get(FDraggableDirective);
      draggable.fMoveNodes.emit(new FMoveNodesEvent([{ id: 'flow-3', position: { x: 40, y: 300 } }]));
      showView(fixture, 'test');

      fixture.nativeElement.querySelector('[data-cy="channel-label"]').click();
      fixture.componentInstance.selectedId.set(3);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      const undo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(undo);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('[data-cy="channel-panel"]')).toBeNull();
      expect(nodeNamed(fixture, 'Order store')).toBeDefined();
      expect([undo.defaultPrevented, fixture.componentInstance.unsaved()]).toEqual([false, true]);
    });

    it('reads the stats on entering Test and every 10 seconds there, on the Tester and the Stats tab alike, not in Design', () => {
      jest.useFakeTimers();
      try {
        const fixture = open(orderFlows);
        jest.advanceTimersByTime(10000);
        expect(getFlowStats).not.toHaveBeenCalled();

        showView(fixture, 'test');
        expect(getFlowStats.mock.calls.map(([id]) => id)).toEqual([1, 2, 3, 5, 6, 7]);
        jest.advanceTimersByTime(10000);
        expect(getFlowStats).toHaveBeenCalledTimes(12);

        showView(fixture, 'test', 'stats');
        expect(getFlowStats).toHaveBeenCalledTimes(12);
        jest.advanceTimersByTime(10000);
        expect(getFlowStats).toHaveBeenCalledTimes(18);

        showView(fixture, undefined);
        jest.advanceTimersByTime(30000);
        expect(getFlowStats).toHaveBeenCalledTimes(18);
      } finally {
        jest.useRealTimers();
      }
    });

    it('says while the stats are read, and which could not be read', () => {
      const fixture = open(orderFlows, {
        ...statsTab,
        stats: id => (id === 2 ? throwError(() => new HttpErrorResponse({ status: 500 })) : id === 3 ? NEVER : of(flowStats('started'))),
      });

      expect(shown(fixture.nativeElement, 'stats-loading')).toBe('Loading…');
      expect(rows(fixture).map(([name, , stats]) => [name, stats])).toEqual([
        ['Create order', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order audit', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order check', 'Stats could not be read'],
        ['Order intake', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order queue', 'Completed 12 · Failed 1 · Pending 0'],
        ['Order store', undefined],
      ]);
    });
  });
  describe('for a user without the Admin role', () => {
    const user = { authorities: ['ROLE_USER'] };
    const find = (fixture: ComponentFixture<IntegrationCanvasComponent>, cy: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(`[data-cy="${cy}"]`);
    const tabs = (fixture: ComponentFixture<IntegrationCanvasComponent>): string[] =>
      all(fixture.nativeElement, '.integration-test-tabs [role="tab"]').map(tab => tab.textContent!.trim());
    const doubleClick = (fixture: ComponentFixture<IntegrationCanvasComponent>, name: string): void => {
      const node = nodeNamed(fixture, name);
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      node.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
      node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      fixture.detectChanges();
    };

    it('shows the name to read, without a name field, Save, Add or the Design and Test toggle, where an Admin has them', () => {
      const fixture = open(orderFlows, user);

      expect(shown(fixture.nativeElement, 'integration-name')).toBe('Order process');
      expect(fixture.nativeElement.querySelector('#field_integrationName')).toBeNull();
      expect([find(fixture, 'canvas-save'), find(fixture, 'mode-toggle')]).toEqual([null, null]);
      expect(find(fixture, 'canvas-add')!.closest('.d-none')).not.toBeNull();
      expect(find(fixture, 'refresh')).not.toBeNull();

      TestBed.resetTestingModule();
      const admin = open(orderFlows);
      expect(find(admin, 'integration-name')).toBeNull();
      expect(admin.nativeElement.querySelector('#field_integrationName').value).toBe('Order process');
      expect([find(admin, 'canvas-save'), find(admin, 'mode-toggle')]).not.toContain(null);
      expect(find(admin, 'canvas-add')!.closest('.d-none')).toBeNull();
    });

    it('lists the Integrations from the path, but no Flows, as they open in the Flow editor', () => {
      expect(pathMenus(open(orderFlows, user))).toEqual(['Integrations']);
    });

    it('shows the read-only canvas whatever the address says, with Flows and Stats beside it and T switching nothing', () => {
      const fixture = open(orderFlows, user);
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const fNodes = fixture.debugElement.queryAll(By.directive(FNodeDirective)).map(element => element.injector.get(FNodeDirective));

      expect(tabs(fixture)).toEqual(['Flows', 'Stats']);
      expect(fNodes.every(node => node.fDraggingDisabled())).toBe(true);
      expect(all(fixture.nativeElement, '[data-cy="node-add-before"], [data-cy="node-add-after"], [data-cy="node-add-system"]')).toEqual(
        [],
      );
      expect(all(fixture.nativeElement, '[data-cy="way-out-connector"]').every(dot => dot.classList.contains('f-connector-disabled'))).toBe(
        true,
      );

      pressOn(fixture, document.body, 't');
      expect(navigate).not.toHaveBeenCalled();
      expect(tabs(fixture)).toEqual(['Flows', 'Stats']);
    });

    it('starts the Integration and lists its Flows, without the Tester of a Flow or a message to send', () => {
      const fixture = open(orderFlows, user);
      const run = jest.spyOn(TestBed.inject(IntegrationFlowsService), 'run').mockReturnValue(NEVER);
      const panel = find(fixture, 'integration-test-panel')!;

      expect(panel.querySelector('h5')!.textContent!.trim()).toBe('Flows');
      expect([find(fixture, 'test-level-flow'), find(fixture, 'tester-message'), find(fixture, 'tester-run')]).toEqual([null, null, null]);
      expect(all(panel, '[data-cy="tester-flow-name"]').map(name => name.textContent!.trim())).toContain('Order intake');

      nodeNamed(fixture, 'Order intake').click();
      fixture.detectChanges();
      expect([find(fixture, 'flow-panel'), panel.querySelector('jhi-flow-test-panel')]).toEqual([null, null]);
      expect(panel.querySelector('h5')!.textContent!.trim()).toBe('Flows');

      panel
        .querySelector<HTMLButtonElement>('[data-cy="integration-actions"] button[aria-label]:not([aria-label="More actions"])')!
        .click();
      expect(run).toHaveBeenCalledTimes(1);
    });

    it('opens no editor: not on a double click, not from the stats of a Flow, and not from a Flow that failed to start', () => {
      const fixture = open(orderFlows, { ...user, view: 'test', tab: 'stats' });
      const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

      doubleClick(fixture, 'Order intake');
      expect(navigate).not.toHaveBeenCalled();
      expect(shown(fixture.nativeElement, 'stats-flow-name')).toBe('Order intake');
      expect([find(fixture, 'stats-open-test'), find(fixture, 'stats-details')]).toEqual([null, expect.anything()]);

      fixture.componentInstance.runMessage.set({
        text: 'Not started.',
        failed: true,
        flows: [{ id: 2, name: 'Order check', reason: 'No broker.' }],
      });
      fixture.detectChanges();
      const failed = fixture.nativeElement.querySelector('[data-cy="integration-message-flows"] li');
      expect(failed.textContent.trim()).toBe('Order check: No broker.');
      expect(fixture.nativeElement.querySelectorAll('a[href^="/flow/editor"], a[href^="/rest-apis"], a[href^="/mappers"]').length).toBe(0);
    });

    it('still opens the Alerts of a Flow from its card', () => {
      const fixture = open(orderFlows, { ...user, alerts: id => of(id === 1 ? 3 : 0) });
      const drawer = jest.spyOn(FlowAlertsDrawerComponent, 'open').mockImplementation(() => undefined);

      nodeNamed(fixture, 'Order intake').querySelector<HTMLElement>('[data-cy="node-alerts"] button')!.click();

      expect(drawer).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ id: 1, name: 'Order intake' }),
        expect.any(Function),
      );
    });
  });
});
