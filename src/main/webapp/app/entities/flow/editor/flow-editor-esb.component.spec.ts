import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { DefaultUrlSerializer, UrlTree } from '@angular/router';
import { Subject, of } from 'rxjs';

import { IScript } from 'app/entities/script/script.model';
import { Connections } from 'app/shared/camel/connections';
import { pathRule } from 'app/shared/camel/endpoint';
import { Connection } from 'app/shared/model/connection.model';
import { Flow } from 'app/shared/model/flow.model';
import { IStep, Step, StepType } from 'app/shared/model/step.model';

import { EditResult, loadFlowGraph, problems } from '../designer/flow-graph';
import { FlowGraphHistory } from '../designer/flow-graph-history';
import { StepRun } from '../test/flow-test-run';
import { SCRIPT_FLOW } from '../templates/starter-flow';
import { CODE_STEP_LANGUAGES } from './code-step';
import { FlowEditorEsbComponent } from './flow-editor-esb.component';
import { Option, optionForm, parseOptions } from './step-form';

describe('Flow editor Connection of a Step', () => {
  function stepForm(connection: number | null): FormGroup {
    return new FormGroup({
      id: new FormControl(7),
      stepType: new FormControl(StepType.ROUTE),
      componentType: new FormControl(''),
      uri: new FormControl(''),
      message: new FormControl(null),
      route: new FormControl(3),
      connection: new FormControl(connection),
    });
  }

  /** The editor with one Route Step that has a Connection, without rendering it. */
  function editor(step: Step): FlowEditorEsbComponent {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    component.steps = [step];
    component.enableConnection = [true];
    component.editFlowForm = new FormGroup({ stepsData: new FormArray([stepForm(step.connectionId)]) });
    return component;
  }

  it('saves the Step without the Connection once it is removed', () => {
    const step = new Step(7, StepType.ROUTE);
    step.connectionId = 1;
    const component = editor(step);

    component.removeConnection(step, 0);
    component.setDataFromFormOnStep(step, component.stepFormAt(0).controls, 0);

    expect(step.connectionId).toBeNull();
    expect(step.routeId).toBe(3);
  });

  it('hides the Connection field and marks the Flow as changed', () => {
    const step = new Step(7, StepType.ROUTE);
    step.connectionId = 1;
    const component = editor(step);

    component.removeConnection(step, 0);

    expect(component.enableConnection[0]).toBe(false);
    expect(component.editFlowForm.dirty).toBe(true);
  });

  describe('to choose from', () => {
    const gatewayBroker = { id: 1301, name: 'Gateway broker', type: 'Artemis' } as Connection;
    const classic = { id: 2, name: 'Classic', type: 'ActiveMQ' } as Connection;
    const jms = { id: 3, name: 'Other JMS', type: 'JMS' } as Connection;

    function choices(componentType: string): Connection[] {
      const component = editor(new Step(7, StepType.SOURCE));
      component.connectionsList = new Connections();
      component.connections = [gatewayBroker, classic, jms];
      component.filterConnection = [[]];
      component.filterConnections(componentType, 0);
      return component.filterConnection[0];
    }

    it.each(['queue', 'queue-async'])('a %s Step goes over any Broker, such as the Gateway broker', componentType => {
      expect(choices(componentType)).toEqual([gatewayBroker, classic]);
    });

    it('another Step takes the Connections of its own type', () => {
      expect(choices('jms')).toEqual([jms]);
    });
  });
});

describe('Flow editor integer Options', () => {
  /** The editor of one Action Step with a Timeout Option of this value, without rendering it. */
  function editor(timeout: string, onCanvas = true): FlowEditorEsbComponent {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    // On the canvas, unless deleted there: then it is only kept to undo the delete.
    Object.assign(component, { activeEditor: 'canvas', designer: { current: { steps: onCanvas ? [{ key: 'step-7' }] : [] } } });
    component.stepKeys = ['step-7'];
    component.steps = [new Step(7, StepType.ACTION)];
    component.componentOptions = [[{ name: 'timeout', displayName: 'Timeout', type: 'integer' }]];
    component.editFlowForm = new FormGroup({
      stepsData: new FormArray([
        new FormGroup({ options: new FormArray([new FormGroup({ key: new FormControl('timeout'), value: new FormControl(timeout) })]) }),
      ]),
    });
    return component;
  }

  it("doesn't save, so doesn't start, a Flow whose integer Option holds something else", () => {
    const component = editor('10s');

    component.checkForm();

    expect(component.savingFlowFailed).toBe(true);
    expect(component.savingFlowFailedMessage).toBe('Timeout must be an integer.');
    expect(component.editFlowForm.valid).toBe(false);
  });

  it('takes a whole number', () => {
    const component = editor('1000');

    component.checkForm();

    expect(component.savingFlowFailed).toBeFalsy();
    expect(component.editFlowForm.valid).toBe(true);
  });

  it("doesn't check a Step deleted from the canvas", () => {
    const component = editor('10s', false);

    component.checkForm();

    expect(component.savingFlowFailed).toBeFalsy();
  });
});

describe('Flow editor Option values', () => {
  it('stores an & in a value so that it stays part of that value', () => {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const step = Object.assign(new Step(7, StepType.ACTION), { options: '' });
    const rows = new FormArray([optionForm('expression', 'a=1&b=2'), optionForm('language', 'simple')]);

    component.setStepOptions([new Option(), new Option()], step, rows);

    expect(step.options).toBe('expression=a=1%26b=2&language=simple');
    expect(parseOptions(step.options).map(option => option.value)).toEqual(['a=1&b=2', 'simple']);
  });
});

describe('Flow editor Flow variables', () => {
  /** The editor of a Flow with these Variables, without rendering it. */
  function editor(variables?: Record<string, string>): FlowEditorEsbComponent {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    Object.assign(component, { destroyRef: { onDestroy: () => () => undefined }, flow: new Flow(7, 'Orders') });
    component.initializeForm(Object.assign(new Flow(7, 'Orders'), { variables }));
    return component;
  }

  it('edits them in rows sorted by key and saves them by key', () => {
    const component = editor({ outbox: '/out', inbox: '/in' });

    expect(component.flowVariableRows.value).toEqual([
      { key: 'inbox', value: '/in' },
      { key: 'outbox', value: '/out' },
    ]);
    expect(component.flowVariables).toEqual({ inbox: '/in', outbox: '/out' });

    component.addFlowVariable();
    component.flowVariableRows.at(2).patchValue({ key: 'name', value: 'x' });
    component.removeFlowVariable(0);

    expect(component.flowVariables).toEqual({ outbox: '/out', name: 'x' });
    expect(component.editFlowForm.dirty).toBe(true);

    component.setDataFromForm();
    expect(component.flow.variables).toEqual({ outbox: '/out', name: 'x' });
  });

  it('starts without rows for a Flow without Variables, and tells about a key used twice', () => {
    const component = editor();
    expect(component.flowVariableRows.length).toBe(0);

    component.addFlowVariable();
    component.addFlowVariable();
    component.flowVariableRows.at(0).patchValue({ key: 'inbox', value: '/a' });
    component.flowVariableRows.at(1).patchValue({ key: 'inbox', value: '/b' });

    expect(component.duplicateFlowVariableKeys).toEqual(['inbox']);
    expect(component.flowVariables).toEqual({ inbox: '/b' });
  });
});

describe('Flow editor modes', () => {
  const serializer = new DefaultUrlSerializer();

  /** The visual editor of a saved Flow in Design, without rendering it; its URL is kept in `url`. */
  function editor(flowId: number | null = 7): { component: FlowEditorEsbComponent; url: () => string } {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    let url = '/flow/editor/7?mode=edit&editor=flow&id=7';
    Object.assign(component, {
      eventManager: { broadcast: jest.fn() },
      viewMode: 'design',
      designTab: 'flow',
      testView: 'flow',
      tabLayout: 'panel',
      selection: { type: 'flow' },
      canvasProblems: [],
      availableScripts: [],
      stepKeys: [],
      flow: { id: flowId },
      activeEditor: 'flow',
      editFlowForm: new FormGroup({}),
      cdr: { markForCheck: jest.fn() },
      router: {
        parseUrl: (path: string) => serializer.parse(path),
        serializeUrl: (tree: UrlTree) => serializer.serialize(tree),
        createUrlTree: (commands: unknown[], extras: { queryParams: Record<string, unknown> }) =>
          serializer.parse(
            `${commands.join('/')}?${Object.entries(extras.queryParams)
              .filter(([, value]) => value !== undefined)
              .map(([key, value]) => `${key}=${value}`)
              .join('&')}`,
          ),
        navigate: jest.fn(),
      },
      location: { path: () => url, replaceState: (next: string) => (url = next) },
    });
    return { component, url: () => url };
  }

  const shows = (component: FlowEditorEsbComponent) => ({ canvas: component.canvasShown, panel: component.tabShown });

  it('tests the saved Flow on the Visual flow with the Tester beside it, and keeps the mode in the URL without loading the Flow again', () => {
    const { component, url } = editor();

    component.setMode('test');

    expect(component.viewMode).toBe('test');
    expect(component.activeTab).toBe('flow');
    expect(shows(component)).toEqual({ canvas: true, panel: true });
    expect(component.toolbarTabs.map(tab => tab.label)).toEqual(['Visual flow', 'Stats', 'Log', 'Camel route']);
    expect(url()).toBe('/flow/editor/7?mode=edit&editor=flow&id=7&view=test');
    expect((component as any).router.navigate).not.toHaveBeenCalled();

    component.setMode('design');

    expect(component.viewMode).toBe('design');
    expect(url()).toBe('/flow/editor/7?mode=edit&editor=flow&id=7');
  });

  it('opens Test on the Visual flow with the Tester beside it with the Test button, also when the panel was hidden', () => {
    const { component } = editor();
    component.showTab('notes');
    component.setTabLayout('closed');

    component.openTest();

    expect(component.viewMode).toBe('test');
    expect(component.activeTab).toBe('flow');
    expect(component.tabLayout).toBe('panel');
  });

  describe('tab layout', () => {
    it('shows a tab beside the canvas, full page, or not at all', () => {
      const { component } = editor();
      component.showTab('settings');
      expect(component.tabLayout).toBe('panel');
      expect(shows(component)).toEqual({ canvas: true, panel: true });

      component.setTabLayout('full');
      expect(shows(component)).toEqual({ canvas: false, panel: true });

      component.setTabLayout('panel');
      expect(shows(component)).toEqual({ canvas: true, panel: true });

      component.setTabLayout('closed');
      expect(shows(component)).toEqual({ canvas: true, panel: false });
    });

    it('hides the panel on Escape, as the API editor does, unless a control in the panel used the key', () => {
      jest.useFakeTimers();
      try {
        const { component } = editor();
        component.showTab('settings');

        // An open dropdown takes the key when the event reaches the document, after the panel saw it.
        const used = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        component.onPanelEscape(used);
        used.preventDefault();
        jest.runAllTimers();
        expect(component.tabLayout).toBe('panel');

        component.onPanelEscape(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        jest.runAllTimers();
        expect(component.tabLayout).toBe('closed');
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps a tab full page for every other tab, also in the other mode, once one was enlarged', () => {
      const { component } = editor();
      component.setMode('test');
      component.showTab('stats');
      component.setTabLayout('full');

      component.showTab('log');
      expect(shows(component)).toEqual({ canvas: false, panel: true });

      component.showTab('flow');
      expect(shows(component)).toEqual({ canvas: false, panel: true });

      component.setMode('design');
      expect({ tab: component.activeTab, layout: component.tabLayout }).toEqual({ tab: 'flow', layout: 'full' });
    });

    it('shows a hidden panel again on a click on a tab, and in the other mode', () => {
      const { component } = editor();
      component.setTabLayout('closed');
      component.showTab('settings');
      expect(shows(component)).toEqual({ canvas: true, panel: true });

      component.setTabLayout('closed');
      component.setMode('test');
      expect({ tab: component.activeTab, layout: component.tabLayout }).toEqual({ tab: 'flow', layout: 'panel' });
    });
  });

  describe('Design tabs', () => {
    it('shows the Editor beside the Visual flow, also before a Step is selected', () => {
      const { component } = editor();

      expect(component.activeTab).toBe('flow');
      expect(shows(component)).toEqual({ canvas: true, panel: true });
      expect(component.toolbarTabs.map(tab => tab.label)).toEqual(['Visual flow', 'Error handler', 'Settings', 'Notes']);
    });

    it('shows a selected Step in the Editor beside the Visual flow, also when the panel was hidden or another tab open', () => {
      const { component } = editor();
      component.setTabLayout('closed');

      component.onSelectionChange({ type: 'step', key: 's1' });
      expect(shows(component)).toEqual({ canvas: true, panel: true });

      component.showTab('settings');
      component.onSelectionChange({ type: 'link', to: 's2' });
      expect(component.activeTab).toBe('flow');
    });

    it('shows the settings of a Step that was just added, also when the panel was hidden or another tab open', () => {
      const { component } = editor();
      const source = { id: 10, stepType: 'SOURCE', componentType: 'timer', links: [] } as IStep;
      const designer = new FlowGraphHistory(loadFlowGraph({ id: 7, steps: [source] }));
      Object.assign(component, { designer, edit: (result: EditResult) => designer.apply(result) });
      component.showTab('settings');
      component.setTabLayout('closed');

      component.onAppendStep({ after: designer.current.steps[0].key, kind: 'SINK', componentType: 'log' });

      const added = designer.current.steps.find(step => step.kind === 'SINK')!;
      expect(component.selection).toEqual({ type: 'step', key: added.key });
      expect(component.activeTab).toBe('flow');
      expect(shows(component)).toEqual({ canvas: true, panel: true });
    });

    it('keeps the panel as it is on a click on the empty canvas', () => {
      const { component } = editor();
      component.onSelectionChange({ type: 'step', key: 's1' });
      component.setTabLayout('closed');

      component.onSelectionChange({ type: 'flow' });

      expect(component.tabLayout).toBe('closed');
    });

    it('opens a double-clicked Step in the Editor full page', () => {
      const { component } = editor();

      component.openStepEditor('s1');

      expect(component.activeTab).toBe('flow');
      expect(shows(component)).toEqual({ canvas: false, panel: true });
      expect(component.selection).toEqual({ type: 'step', key: 's1' });
    });

    it('returns an enlarged Step to the side panel on a click on the Visual flow tab', () => {
      const { component } = editor();
      component.openStepEditor('s1');

      component.showTab('flow');

      expect(shows(component)).toEqual({ canvas: true, panel: true });
      expect(component.selection).toEqual({ type: 'step', key: 's1' });
    });

    it('also returns to the side panel from another full page tab', () => {
      const { component } = editor();
      component.showTab('settings');
      component.setTabLayout('full');

      component.showTab('flow');

      expect(component.tabLayout).toBe('panel');
    });

    it('opens a Step double-clicked in Test beside the Visual flow in Design', () => {
      const { component } = editor();
      component.showDesignTab('notes');
      component.setMode('test');

      component.openStepEditor('s1');

      expect(component.viewMode).toBe('design');
      expect(component.designTab).toBe('flow');
      expect(shows(component)).toEqual({ canvas: true, panel: true });
    });
  });

  it('saves automatically when switching to Test before the Flow is saved or while there are unsaved changes', () => {
    const { component, url } = editor(null);
    const save = jest.spyOn(component, 'save').mockImplementation(then => {
      Object.assign(component, { afterSaveAction: then, flow: { id: 7 }, designer: {}, refreshCanvas: jest.fn() });
      (component as any).afterSave();
    });

    component.setMode('test');

    expect(save).toHaveBeenCalledWith('test');
    expect(component.viewMode).toBe('test');
    expect(url()).toContain('view=test');
  });

  it('clears the selected Step when switching to Test so the Tester shows the Flow toggle by default', () => {
    const { component } = editor();
    component.selection = { type: 'step', key: 's1' };

    component.setMode('test');

    expect(component.selection).toEqual({ type: 'flow' });
    expect(component.selectedStepKey).toBeUndefined();
  });

  it('leaves the canvas keys alone in Test', () => {
    const { component } = editor();
    (component as any).designer = {};
    component.selection = { type: 'step', key: 's1' };
    const deleteStep = jest.spyOn(component, 'onDeleteStep').mockImplementation(() => undefined);
    component.setMode('test');

    component.onDesignerKeydown(new KeyboardEvent('keydown', { key: 'Delete' }));

    expect(deleteStep).not.toHaveBeenCalled();
  });

  describe('with several Steps', () => {
    function designing(): FlowEditorEsbComponent {
      const { component } = editor();
      Object.assign(component, {
        designer: {},
        modalService: { hasOpenModals: () => false },
        offcanvas: { hasOpenOffcanvas: () => false },
      });
      return component;
    }

    it('selects every Step with Ctrl+A, without selecting the page text', () => {
      const component = designing();
      const selectAllSteps = jest.fn();
      Object.assign(component, { flowCanvas: { selectAllSteps } });
      const event = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true });

      component.onDesignerKeydown(event);

      expect(selectAllSteps).toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('deletes all selected Steps with the Delete key', () => {
      const component = designing();
      component.selection = { type: 'steps', keys: ['s1', 's2'] };
      const deleteSteps = jest.spyOn(component, 'onDeleteSteps').mockImplementation(() => undefined);

      component.onDesignerKeydown(new KeyboardEvent('keydown', { key: 'Delete' }));

      expect(deleteSteps).toHaveBeenCalledWith(['s1', 's2']);
    });
  });

  describe('saving before leaving', () => {
    function saving(): FlowEditorEsbComponent {
      const { component } = editor();
      Object.assign(component, { saving: false, saveFinished: new Subject<boolean>(), savingFlowSuccess: false });
      return component;
    }

    it('tells that the Flow was saved once the save is over', async () => {
      const component = saving();
      jest.spyOn(component, 'save').mockImplementation(() => {
        component.isSaving = true;
        setTimeout(() => {
          component.savingFlowSuccess = true;
          component.isSaving = false;
        });
      });

      expect(await component.saveBeforeLeaving()).toBe(true);
    });

    it('tells that it was not saved when the save failed', async () => {
      const component = saving();
      jest.spyOn(component, 'save').mockImplementation(() => {
        component.isSaving = true;
        setTimeout(() => (component.isSaving = false));
      });

      expect(await component.saveBeforeLeaving()).toBe(false);
    });

    it('tells that it was not saved when the Flow could not be saved, such as with an empty field', async () => {
      const component = saving();
      jest.spyOn(component, 'save').mockImplementation(() => undefined);

      expect(await component.saveBeforeLeaving()).toBe(false);
    });
  });

  it('goes back to Design to edit a Step from Test', () => {
    const { component } = editor();
    component.setMode('test');

    component.editStepFromTest('s1');

    expect(component.viewMode).toBe('design');
    expect(component.selection).toEqual({ type: 'step', key: 's1' });
  });

  it('selects a problem of the Draft list in Design, with the panel open and its Step in view', () => {
    const { component } = editor();
    const reveal = jest.fn();
    Object.assign(component, { flowCanvas: { reveal, keepInView: jest.fn() } });
    component.setMode('test');

    component.onProblemSelected({
      where: 'Sink · file',
      message: 'Fill in the Directory Name in the path.',
      selection: { type: 'step', key: 's3' },
    });

    expect(component.viewMode).toBe('design');
    expect(component.selection).toEqual({ type: 'step', key: 's3' });
    expect(component.tabShown).toBe(true);
    expect(reveal).toHaveBeenCalledWith('s3');
  });

  it('does not test a Draft', () => {
    const { component, url } = editor();
    component.canvasProblems = [{ stepKey: 's2', message: 'Choose a component for this Step.' }];

    component.setMode('test');

    expect(component.viewMode).toBe('design');
    expect(url()).not.toContain('view=test');
  });

  it('opens a Draft opened in Test in Design instead, with the first thing to finish selected', () => {
    const { component, url } = editor();
    component.setMode('test');
    Object.assign(component, {
      flowCanvas: { reveal: jest.fn(), keepInView: jest.fn() },
      schemas: { pathRule: () => undefined },
      canvasGraph: {
        steps: [
          { key: 's1', kind: 'SOURCE', componentType: 'file', uri: 'in' },
          { key: 's2', kind: 'SINK' },
        ],
        links: [{ from: 's1', to: 's2', transport: 'sync' }],
      },
    });

    (component as any).checkCanvas();

    expect(component.viewMode).toBe('design');
    expect(url()).not.toContain('view=test');
    expect(component.selection).toEqual({ type: 'step', key: 's2' });
    expect(component.draftProblems).toEqual([
      { where: 'Sink', message: 'Choose a component for this Step.', selection: { type: 'step', key: 's2' } },
    ]);
  });

  it('switches to Test once Save & Test saved the Flow', () => {
    const { component, url } = editor();
    const start = jest.fn();
    Object.assign(component, {
      afterSaveAction: 'start',
      designer: {},
      header: { start, markSaved: jest.fn() },
      refreshCanvas: jest.fn(),
    });

    (component as any).afterSave();

    expect(start).toHaveBeenCalledWith(7);
    expect(component.viewMode).toBe('test');
    expect(component.testView).toBe('flow');
    expect(url()).toContain('view=test');
  });

  describe('Run', () => {
    /** A header that finds the Flow running what was saved, and a Tester to send with. */
    function running(component: FlowEditorEsbComponent) {
      const header = { ensureCurrent: jest.fn((_id: number, ready: () => void) => ready()), markSaved: jest.fn() };
      const testPanel = { send: jest.fn() };
      Object.assign(component, { header, testPanel, designer: {}, refreshCanvas: jest.fn() });
      (component as any).cdr.detectChanges = jest.fn();
      return { header, testPanel };
    }

    it('opens Test and sends the message once the runtime runs the saved Flow', () => {
      const { component } = editor();
      const { header, testPanel } = running(component);
      const save = jest.spyOn(component, 'save');

      component.runFlow();

      expect(save).not.toHaveBeenCalled();
      expect(component.viewMode).toBe('test');
      expect(header.ensureCurrent).toHaveBeenCalledWith(7, expect.any(Function));
      expect(testPanel.send).toHaveBeenCalledTimes(1);
    });

    it('saves a changed Flow first, and tells the header it was saved', () => {
      const { component } = editor();
      const { header, testPanel } = running(component);
      Object.assign(component, { designer: { hasUnsavedChanges: true } });
      const save = jest.spyOn(component, 'save').mockImplementation(then => {
        Object.assign(component, { afterSaveAction: then, designer: {} });
        (component as any).afterSave();
      });

      component.runFlow();

      expect(save).toHaveBeenCalledWith('run');
      expect(header.markSaved).toHaveBeenCalled();
      expect(component.viewMode).toBe('test');
      expect(testPanel.send).toHaveBeenCalledTimes(1);
    });

    it("doesn't send when the Flow fails to start", () => {
      const { component } = editor();
      const { header, testPanel } = running(component);
      header.ensureCurrent.mockImplementation(() => undefined);

      component.runFlow();

      expect(testPanel.send).not.toHaveBeenCalled();
    });

    it('selects the Step a failed run failed in, and leaves the selection alone after a run that passed', () => {
      const { component } = editor();
      const reveal = jest.fn();
      const step = (stepId: string, status: 'completed' | 'failed') => ({ stepId, status }) as StepRun;
      Object.assign(component, {
        flowCanvas: { reveal, keepInView: jest.fn() },
        canvasGraph: {
          steps: [
            { key: 's1', kind: 'SOURCE', id: 10 },
            { key: 's2', kind: 'ACTION', id: 11 },
            { key: 'new-1', kind: 'SINK', id: 12 },
          ],
          links: [],
        },
      });
      component.setMode('test');

      component.onTestRan({ runId: 'r1', status: 'completed', durationMillis: 3, response: null, steps: [step('11', 'completed')] });
      expect(component.selection).toEqual({ type: 'flow' });

      // The Step that failed also fails the Step before it, which was waiting for it.
      component.onTestRan({
        runId: 'r2',
        status: 'failed',
        durationMillis: 3,
        response: null,
        steps: [step('11', 'failed'), step('12', 'failed')],
      });
      expect(component.selection).toEqual({ type: 'step', key: 'new-1' });
      expect(reveal).toHaveBeenCalledWith('new-1');
    });

    it("doesn't run a Draft", () => {
      const { component } = editor();
      const { header } = running(component);
      component.canvasProblems = [{ stepKey: 's2', message: 'Choose a component for this Step.' }];

      component.runFlow();

      expect(component.viewMode).toBe('design');
      expect(header.ensureCurrent).not.toHaveBeenCalled();
    });
  });

  it('keeps the page it was opened from through a save and a switch of mode, and Save & close returns there', () => {
    const { component, url } = editor();
    const navigateByUrl = jest.fn();
    Object.assign((component as any).router, { navigateByUrl });
    (component as any).location.replaceState('/flow/editor/7?mode=edit&editor=flow&id=7&returnTo=%2Frest-apis%2F5');
    Object.assign(component, { designer: {}, refreshCanvas: jest.fn() });

    (component as any).afterSave();
    expect(url()).toContain('returnTo=%2Frest-apis%2F5');
    expect(component.returnPath).toBe('/rest-apis/5');

    Object.assign(component, { afterSaveAction: 'return' });
    (component as any).afterSave();
    expect(navigateByUrl).toHaveBeenCalledWith('/rest-apis/5');
  });

  it('knows the Integration of the Flow wherever it was opened from, once the Integrations arrive', () => {
    const { component } = editor();
    Object.assign(component, { flow: { id: 7, integrationId: 3 } });
    expect(component.flowIntegration).toBeUndefined();

    Object.assign(component, {
      integrations: [
        { id: 1, name: 'default' },
        { id: 3, name: 'Order process' },
      ],
    });
    for (const returnTo of ['%2F', '%2Fintegrations%2F3', '%2Frest-apis%2F5']) {
      (component as any).location.replaceState(`/flow/editor/7?returnTo=${returnTo}`);
      expect(component.flowIntegration?.name).toBe('Order process');
    }

    component.flow.integrationId = 1;
    expect(component.flowIntegration?.name).toBe('default');
  });
});

describe('Flow editor canvas', () => {
  /** The visual editor with a Source and a Sink whose graph still has the ids `graphIds`, and whose Steps have `stepIds`. */
  function editor(graphIds: (number | undefined)[], stepIds: (number | null)[]): FlowEditorEsbComponent {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const kinds = ['SOURCE', 'SINK'];
    Object.assign(component, {
      designer: { current: { steps: kinds.map((kind, i) => ({ key: `step-${i}`, kind, id: graphIds[i] })), links: [] } },
      stepKeys: ['step-0', 'step-1'],
      steps: stepIds.map((id, i) => new Step(id ?? undefined, kinds[i] as StepType)),
      editFlowForm: new FormGroup({
        stepsData: new FormArray(
          stepIds.map(id => new FormGroup({ id: new FormControl(id), componentType: new FormControl('file'), uri: new FormControl('') })),
        ),
      }),
    });
    return component;
  }

  const idsOnCanvas = (component: FlowEditorEsbComponent): unknown[] =>
    (component as any).syncedGraph().steps.map((step: { id?: number }) => step.id);

  it('gives the Steps on the canvas the ids a save gave them, so Test and the counts find them', () => {
    expect(idsOnCanvas(editor([undefined, undefined], [21, 22]))).toEqual([21, 22]);
  });

  it("doesn't keep the ids of the Flow a clone copies", () => {
    expect(idsOnCanvas(editor([11, 12], [null, null]))).toEqual([undefined, undefined]);
  });
});

describe('Route editor', () => {
  const serializer = new DefaultUrlSerializer();

  function routeForm(id: number | null, stepType: StepType, routeName: string, routeContent = '<route/>'): FormGroup {
    return new FormGroup({
      id: new FormControl(id),
      stepType: new FormControl(stepType),
      routeName: new FormControl(routeName),
      routeContent: new FormControl(routeContent),
    });
  }

  /** A saved Route Flow with Routes A and B and its Error handler, without rendering it; its URL is kept in `url`. */
  function editor(): { component: FlowEditorEsbComponent; url: () => string } {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    let url = '/flow/editor/7?mode=edit&editor=route&id=7';
    Object.assign(component, {
      viewMode: 'design',
      testView: 'flow',
      routeTab: 'routes',
      tabLayout: 'panel',
      selection: { type: 'flow' },
      flow: { id: 7 },
      activeEditor: 'route',
      steps: [new Step(1, StepType.ROUTE), new Step(2, StepType.ROUTE), new Step(3, StepType.ERROR)],
      stepsToDelete: [],
      numberOfSteps: 3,
      stepsOptions: [['a'], ['b'], ['e']],
      componentOptions: [['a'], ['b'], ['e']],
      selectedOptions: [['a'], ['b'], ['e']],
      enableConnection: [true, false, false],
      enableMessage: [false, true, false],
      filterConnection: [['a'], ['b'], ['e']],
      connectionType: ['a', 'b', 'e'],
      uriPlaceholders: [],
      uriPopoverMessages: [],
      URIList: [[]],
      componentTypeCamelLinks: [],
      editFlowForm: new FormGroup({
        stepsData: new FormArray([
          routeForm(1, StepType.ROUTE, 'A'),
          routeForm(2, StepType.ROUTE, 'B'),
          routeForm(3, StepType.ERROR, '', ''),
        ]),
      }),
      cdr: { markForCheck: jest.fn(), detectChanges: jest.fn() },
      router: { parseUrl: (path: string) => serializer.parse(path), serializeUrl: (tree: UrlTree) => serializer.serialize(tree) },
      location: { path: () => url, replaceState: (next: string) => (url = next) },
    });
    return { component, url: () => url };
  }

  const names = (component: FlowEditorEsbComponent) =>
    (component.editFlowForm.controls.stepsData as FormArray).controls.map(form => form.value.routeName);

  it('moves a Route with its form and everything else it has at its place, before the Error handler', () => {
    const { component } = editor();

    component.moveRoute(1, 0);

    expect(component.steps.map(step => step.id)).toEqual([2, 1, 3]);
    expect(names(component)).toEqual(['B', 'A', '']);
    expect(component.stepsOptions).toEqual([['b'], ['a'], ['e']]);
    expect(component.enableConnection).toEqual([false, true, false]);
    expect(component.enableMessage).toEqual([true, false, false]);
    expect(component.connectionType).toEqual(['b', 'a', 'e']);
    expect(component.editFlowForm.dirty).toBe(true);
  });

  it('can remove the first Route while the Flow has another, and deletes it on save', () => {
    const { component } = editor();
    const first = component.steps[0];

    component.removeStep(first, 0);

    expect(component.steps.map(step => step.id)).toEqual([2, 3]);
    expect(names(component)).toEqual(['B', '']);
    expect(component.stepsToDelete).toEqual([first]);
    expect(component.editFlowForm.dirty).toBe(true);
  });

  it('keeps its only Route, and does not delete it on save', () => {
    const { component } = editor();
    component.removeStep(component.steps[1], 1);
    const only = component.steps[0];

    component.removeStep(only, 0);

    expect(component.steps[0]).toBe(only);
    expect(component.stepsToDelete).not.toContain(only);
  });

  it('sends a test message into the first Route that is not a routeConfiguration', () => {
    const { component } = editor();
    expect(component.routeEntryStepId).toBe('1');

    component.stepFormAt(0).patchValue({ routeContent: '<routeConfiguration id="c"/>' });

    expect(component.routeEntryStepId).toBe('2');
  });

  it('has a Code and a Test mode, kept in the URL', () => {
    const { component, url } = editor();

    component.setMode('test');

    expect(component.hasModes).toBe(true);
    expect(component.viewMode).toBe('test');
    expect(component.testTabs.map(tab => tab.label)).toEqual(['Routes', 'Stats', 'Log', 'Camel route']);
    expect(url()).toBe('/flow/editor/7?mode=edit&editor=route&id=7&view=test');
  });

  it('shows the Error handler and the Tester beside the Routes, as the visual editor does beside its canvas', () => {
    const { component } = editor();
    expect(component.firstTab).toBe('routes');
    expect({ routes: component.canvasShown, tab: component.tabShown }).toEqual({ routes: true, tab: false });

    component.showTab('errorHandler');
    expect({ routes: component.canvasShown, tab: component.tabShown }).toEqual({ routes: true, tab: true });

    component.setMode('test');
    expect(component.firstTab).toBe('flow');
    expect({ routes: component.canvasShown, tab: component.tabShown }).toEqual({ routes: true, tab: true });
  });
});

describe('Flow editor Call Flow', () => {
  /** The editor of one Step with an empty Option row, without rendering it. */
  function editor(stepType: StepType, componentType: string): FlowEditorEsbComponent {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    component.steps = [Object.assign(new Step(7, stepType), { componentType })];
    component.stepsOptions = [[new Option()]];
    component.selectedOptions = [['']];
    component.editFlowForm = new FormGroup({
      stepsData: new FormArray([new FormGroup({ componentType: new FormControl(componentType), options: new FormArray([optionForm()]) })]),
    });
    // Choosing a Component clears the Step's fields and reads the Component's Options from the Gateway: left out.
    component.setTypeLinks = jest.fn();
    return component;
  }

  it.each(['flowlink', 'flowlink-async'])('edits a %s Action or Sink in the Call Flow panel', componentType => {
    expect(editor(StepType.ACTION, componentType).panelFor(0)).toBe('callFlow');
    expect(editor(StepType.SINK, componentType).panelFor(0)).toBe('callFlow');
    expect(editor(StepType.SOURCE, componentType).panelFor(0)).toBe('step');
  });

  it('edits a Sink of another Component in the Step editor', () => {
    expect(editor(StepType.SINK, 'file').panelFor(0)).toBe('step');
  });

  it.each(CODE_STEP_LANGUAGES)('edits a %s Action that has no code of its own in the Script panel', language => {
    const component = editor(StepType.ACTION, language);
    expect(component.panelFor(0)).toBe('script');

    Object.assign(component.steps[0], { uri: 'Orders', options: 'scriptId=3' });
    expect(component.panelFor(0)).toBe('script');
  });

  it('shows a Groovy Step that holds its code in the Script panel, to move the code to a Script', () => {
    const groovy = editor(StepType.ACTION, 'groovy');
    groovy.steps[0].uri = "'Hello ' + body";

    expect(groovy.panelFor(0)).toBe('script');
    expect(groovy.holdsOwnCodeAt(0)).toBe(true);
    expect(groovy.scriptLanguageAt(0)).toBe('groovy');
    expect(editor(StepType.ACTION, 'mapper').panelFor(0)).toBe('mapper');
  });

  it('keeps the Path of an XSLT Step that points to a location in the Step panel', () => {
    const xslt = editor(StepType.ACTION, 'xslt');
    xslt.steps[0].uri = 'file:/data/order.xsl';

    expect(xslt.panelFor(0)).toBe('step');
    expect(xslt.holdsOwnCodeAt(0)).toBe(false);

    // Retyped, the location is code for a moment: the Path field stays until the Step is saved.
    (xslt.stepFormAt(0) as FormGroup).addControl('uri', new FormControl('h'));
    expect(xslt.panelFor(0)).toBe('step');
  });

  it('shows a JOLT Step with its specification in the Script panel, and one with a location in the Step panel', () => {
    const jolt = editor(StepType.ACTION, 'jolt');
    jolt.steps[0].uri = '[{"operation":"shift","spec":{"name":"customer.name"}}]';
    expect(jolt.panelFor(0)).toBe('script');
    expect(jolt.holdsOwnCodeAt(0)).toBe(true);
    expect(jolt.scriptLanguageAt(0)).toBe('jolt');

    jolt.steps[0].uri = 'file:/data/customer.json';
    expect(jolt.panelFor(0)).toBe('step');
  });

  it('shows a Set body Step in the Script panel, as Simple, only while it uses a Script', () => {
    const setBody = editor(StepType.ACTION, 'setbody');
    setBody.steps[0].options = 'language=simple&expression=hi';
    expect(setBody.panelFor(0)).toBe('step');

    setBody.steps[0].options = 'scriptId=4';
    expect(setBody.panelFor(0)).toBe('script');
    expect(setBody.scriptLanguageAt(0)).toBe('simple');
    expect(setBody.holdsOwnCodeAt(0)).toBe(false);
  });

  it('moves the code of a Step to the Script made of it, and forgets its option rows', () => {
    const component = editor(StepType.ACTION, 'groovy');
    (component.stepFormAt(0) as FormGroup).addControl('uri', new FormControl("'Hello ' + body"));
    component.steps[0].uri = "'Hello ' + body";
    const script: IScript = { id: 9, name: 'Orders Groovy', language: 'groovy', content: "'Hello ' + body" };
    component.availableScripts = [];

    component.onScriptCreated(script);
    component.onScriptStepChange(0, { uri: 'Orders Groovy', options: 'scriptId=9' });
    component.setOptions();

    expect(component.availableScripts).toEqual([script]);
    expect(component.steps[0].options).toBe('scriptId=9');
    expect(component.stepFormAt(0).value.uri).toBe('Orders Groovy');
    expect(component.selectOptions(0).length).toBe(0);
    expect(component.panelFor(0)).toBe('script');
    expect(component.holdsOwnCodeAt(0)).toBe(false);
  });

  it('brings a Set body Step back to its own panel, with no expression, once its Script is cleared', () => {
    const component = editor(StepType.ACTION, 'setbody');
    (component.stepFormAt(0) as FormGroup).addControl('uri', new FormControl('Greeting'));
    component.steps[0].options = 'scriptId=4';

    component.onScriptStepChange(0, { uri: '', options: '' });
    component.setOptions();

    expect(component.panelFor(0)).toBe('step');
    expect(component.steps[0].options).toBe('');
    expect(component.stepFormAt(0).value.uri).toBe('');
    expect(component.stepsOptions[0]).toEqual([]);
  });

  it('writes the Script a code Step chose to the Step, and knows a Script made there', () => {
    const component = editor(StepType.ACTION, 'python');
    (component.stepFormAt(0) as FormGroup).addControl('uri', new FormControl(''));
    const script: IScript = { id: 8, name: 'Orders Python', language: 'python', content: '' };
    component.availableScripts = [];

    component.onScriptCreated(script);
    component.onScriptStepChange(0, { uri: 'Orders Python', options: 'scriptId=8' });
    component.setOptions();

    expect(component.availableScripts).toEqual([script]);
    expect(component.steps[0].options).toBe('scriptId=8');
    expect(component.stepFormAt(0).value.uri).toBe('Orders Python');
    expect(component.panelFor(0)).toBe('script');
  });

  describe('a Step of the old type SCRIPT', () => {
    function scriptStep(language: string): FlowEditorEsbComponent {
      const component = editor(StepType.SCRIPT, language);
      component.steps[0].uri = 'body';
      const form = component.stepFormAt(0) as FormGroup;
      form.addControl('stepType', new FormControl(StepType.SCRIPT));
      form.addControl('uri', new FormControl('body'));
      component.availableScripts = [];
      return component;
    }

    it.each(['simple', 'groovy', 'jactl', 'javascript', 'python', 'xslt', 'jslt', 'jolt', 'datasonnet'])(
      'shows a %s Step in the Script panel, with its own code to move to a Script',
      language => {
        const component = scriptStep(language);

        expect(component.panelFor(0)).toBe('script');
        expect(component.holdsOwnCodeAt(0)).toBe(true);
        expect(component.scriptLanguageAt(0)).toBe(language);
      },
    );

    it.each([
      ['groovy', 'groovy'],
      ['simple', 'setbody'],
    ])('becomes the code Step of its language once moved to a Script: %s runs in a %s Action', (language, componentType) => {
      const component = scriptStep(language);

      component.onScriptStepChange(0, { uri: 'Orders', options: 'scriptId=9' });

      expect(component.steps[0]).toMatchObject({ stepType: StepType.ACTION, componentType, options: 'scriptId=9' });
      expect(component.stepFormAt(0).value).toMatchObject({ stepType: StepType.ACTION, componentType, uri: 'Orders' });
      expect(component.panelFor(0)).toBe('script');
      expect(component.holdsOwnCodeAt(0)).toBe(false);
      expect(component.scriptLanguageAt(0)).toBe(language);
    });

    it('stays one on the canvas, which is no Draft for it, until it is moved to a Script', () => {
      const component = scriptStep('python');
      Object.assign(component, {
        designer: { current: { steps: [{ key: 'step-1', kind: 'ACTION', stepType: StepType.SCRIPT }], links: [] } },
        stepKeys: ['step-1'],
        refreshCanvas: jest.fn(),
      });
      const canvasStep = () => (component as any).syncedGraph().steps[0];
      // The Step stands alone here, so it is an open end too; only what it says of its Script matters.
      const scriptProblems = (scriptIds: Set<string>) =>
        problems((component as any).syncedGraph(), undefined, scriptIds).filter(p => p.message === 'Choose a Script for this Step.');
      expect(canvasStep()).toMatchObject({ kind: 'ACTION', stepType: StepType.SCRIPT, componentType: 'python', uri: 'body' });
      expect(scriptProblems(new Set())).toEqual([]);

      component.onScriptStepChange(0, { uri: 'Shout', options: 'scriptId=9' });

      expect(canvasStep()).toMatchObject({ kind: 'ACTION', stepType: undefined, componentType: 'python', uri: 'Shout' });
      expect(scriptProblems(new Set(['9']))).toEqual([]);
      expect(scriptProblems(new Set())).toEqual([{ stepKey: 'step-1', message: 'Choose a Script for this Step.' }]);
    });
  });

  it('stores the Component with the options the Call Flow panel gives, and saves them as given', () => {
    const component = editor(StepType.SINK, 'flowlink');
    const options = 'transport=async&targetFlowId=4&exchangePattern=InOnly';

    component.onCallFlowChange(0, { componentType: 'flowlink-async', options });
    component.setOptions();

    expect(component.steps[0]).toMatchObject({ componentType: 'flowlink-async', options });
    expect(component.stepFormAt(0).value.componentType).toBe('flowlink-async');
    expect(component.panelFor(0)).toBe('callFlow');
    expect(component.editFlowForm.dirty).toBe(true);
  });

  it.each([
    ['flowlink', 'transport=sync'],
    ['flowlink-async', 'transport=async'],
  ])('gives a %s Source its transport, which is saved with the Flow', (componentType, transport) => {
    const component = editor(StepType.SOURCE, 'file');
    const step = component.steps[0];

    component.onComponentTypeChange(step, 0, componentType);

    expect(component.setTypeLinks).toHaveBeenCalledWith(step, 0, componentType);
    expect(component.selectOptions(0).value).toEqual([{ key: 'transport', value: transport.split('=')[1], defaultValue: '' }]);
    component.setOptions();
    expect(step.options).toBe(transport);
  });

  it('gives no transport to a Source of another Component', () => {
    const source = editor(StepType.SOURCE, 'flowlink');

    source.onComponentTypeChange(source.steps[0], 0, 'file');

    expect(source.steps[0].options).toBeUndefined();
    expect(source.selectOptions(0).value).toEqual([{ key: null, value: null, defaultValue: '' }]);
  });

  it.each([StepType.ACTION, StepType.SINK])('starts a Call Flow %s without the options of the Component the Step had', stepType => {
    const component = editor(stepType, 'log');
    const step = Object.assign(component.steps[0], { options: 'showBody=true' });

    component.onComponentTypeChange(step, 0, 'flowlink');

    expect(step.options).toBe('');
    expect(component.selectOptions(0).value).toEqual([{ key: null, value: null, defaultValue: '' }]);
  });
});

describe('Flow editor loading', () => {
  it('tells the Explorer of a save, under a name of its own so that it does not read its own Flow again', () => {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const broadcast = jest.fn();
    Object.assign(component, {
      eventManager: { broadcast },
      flow: { id: 7 },
      editFlowForm: { markAsPristine: jest.fn() },
      afterSaveAction: 'return',
      router: { navigateByUrl: jest.fn() },
    });
    Object.defineProperty(component, 'returnPath', { value: '/flow' });

    (component as any).afterSave();

    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ name: 'flowSaved', content: 7 }));
  });

  it('reads its Flow again when a Flow changes elsewhere, unless that would throw away unsaved work', () => {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    let changed: () => void = () => undefined;
    const load = jest.fn();
    const designer = { hasUnsavedChanges: false };
    Object.assign(component, {
      eventManager: { subscribe: (_name: string, callback: () => void) => (changed = callback) },
      flow: { id: 7 },
      designer,
      load,
    });
    component.registerChangeInFlows();

    changed();
    expect(load).toHaveBeenCalledWith(7);

    designer.hasUnsavedChanges = true;
    changed();
    expect(load).toHaveBeenCalledTimes(1);
  });

  const reference = {
    wikiDocUrl: 'https://wiki',
    camelDocUrl: 'https://camel',
    messages: [{ id: 1 }],
    routes: [],
    connections: [],
    integrations: [{ id: 3, name: 'default' }],
    allsteps: [],
    integrationName: 'default',
  };

  /** The editor without rendering it: what it loads comes from `opened` and `flows`, and what builds the form is left out. */
  function editor(opened?: { flow: Flow; handler?: object }, flows: Flow[] = []) {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const load = jest.fn(() => of({ reference, opened, flows }));
    Object.assign(component, {
      editorData: { load },
      cdr: { detectChanges: jest.fn() },
      activeEditor: 'canvas',
      initializeForm: jest.fn(),
      loadDesigner: jest.fn(),
      loadOperationUrl: jest.fn(),
      focusFlowNameIfEmpty: jest.fn(),
      clone: jest.fn(),
    });
    return { component, load };
  }

  it('opens a saved Flow', () => {
    const flow = new Flow(7, 'Orders');
    const callable = Object.assign(new Flow(8, 'Invoices'), {
      steps: [Object.assign(new Step(21, StepType.SOURCE), { componentType: 'flowlink' })],
    });
    const { component, load } = editor({ flow, handler: { apiId: 1 } }, [flow, callable]);
    component.steps = [new Step(11, StepType.SOURCE), new Step(12, StepType.ACTION)];

    component.load('7');

    expect(load).toHaveBeenCalledWith(7);
    expect(component.flow).toBe(flow);
    expect(component.flow.integrationId).toBe(3);
    expect(component.flowIntegration?.name).toBe('default');
    expect(component.handler).toEqual({ apiId: 1 });
    expect(component.callableFlows.map(callable => callable.id)).toEqual([8]);
    expect(component.active).toBe('0');
    expect(component.messageCreated).toBe(true);
    expect(component.connectionCreated).toBe(false);
    expect(component.finished).toBe(true);
  });

  it("opens the Handler Flow's API at its Operation, with a path that leads back to the Flow", () => {
    const { component } = editor({ flow: new Flow(7, 'Orders'), handler: { apiId: 1, operationId: 8 } });
    component.steps = [];

    component.load('7');

    expect(component.apiQuery).toEqual({ operationId: 8, flow: 7 });
  });

  it('opens a clone without the Operation the Flow handles', () => {
    const { component } = editor({ flow: new Flow(7, 'Orders'), handler: { apiId: 1 } });
    component.steps = [];

    component.load(7, true);

    expect(component.handler).toBeUndefined();
    expect(component.clone).toHaveBeenCalled();
    expect(component.active).toBe('0');
  });

  it('lets a new Flow call the Flows that have a Call Flow Source, Sync or Async', () => {
    const callable = Object.assign(new Flow(8, 'Invoices'), {
      steps: [Object.assign(new Step(21, StepType.SOURCE), { componentType: 'flowlink' })],
    });
    const queued = Object.assign(new Flow(9, 'Reminders'), {
      steps: [Object.assign(new Step(22, StepType.SOURCE), { componentType: 'flowlink-async', options: 'transport=async' })],
    });
    const { component } = editor(undefined, [new Flow(7, 'Orders'), callable, queued]);

    component.load(undefined);

    expect(component.callableFlows.map(flow => flow.id)).toEqual([8, 9]);
  });

  it('starts a new Flow in the only integration, on its first tab', () => {
    const { component, load } = editor();

    component.load(undefined);

    expect(load).toHaveBeenCalledWith(undefined);
    expect(component.flow.id).toBeUndefined();
    expect(component.flow.integrationId).toBe(3);
    expect(component.flow.editorType).toBe('visual');
    expect(component.flow.type).toBeUndefined();
    expect(component.active).toBe('0');
    expect(component.finished).toBe(true);
  });
});

describe('Flow editor Integration of a new Flow', () => {
  const orders = { id: 3, name: 'Order process' };
  const invoices = { id: 4, name: 'Invoice process' };
  // No Integration is named like the Gateway, as after a rename.
  const reference = {
    messages: [],
    routes: [],
    connections: [],
    integrations: [orders, invoices],
    allsteps: [],
    integrationName: 'default',
    scripts: [],
  };

  /** The editor as the router opens it, without rendering it; `params` are its query parameters. */
  function editor(opened?: { flow: Flow }) {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const params = new Subject<Record<string, string>>();
    const create = jest.fn(() => new Subject());
    Object.assign(component, {
      route: { queryParams: params },
      location: { onUrlChange: () => () => undefined },
      variableKeys: { keys: () => of([]) },
      destroyRef: { onDestroy: () => () => undefined },
      editorData: { load: () => of({ reference, opened, flows: [] }) },
      flowService: { create },
      cdr: { detectChanges: jest.fn(), markForCheck: jest.fn() },
      setPopoverMessages: jest.fn(),
      setComponents: jest.fn(),
      registerChangeInFlows: jest.fn(),
      loadDesigner: jest.fn(),
      loadOperationUrl: jest.fn(),
      loadSteps: jest.fn(),
      focusFlowNameIfEmpty: jest.fn(),
      clone: jest.fn(),
      createNewStep: jest.fn(),
      addStepForm: jest.fn(),
      applyScriptFlowDefaults: jest.fn(),
    });
    component.ngOnInit();
    return { component, params, create };
  }

  it('starts a new Flow in the Integration of the link, and saves it there', () => {
    const { component, params, create } = editor();

    params.next({ mode: 'edit', editor: 'flow', integration: '4' });
    expect(component.flow.integrationId).toBe(4);
    expect(component.flowIntegration?.name).toBe('Invoice process');
    expect(component.editFlowForm.controls.integration.value).toBe(4);

    component.setDataFromForm();
    component.createFlow();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ integrationId: 4 }));
  });

  it('saves a new Visual Flow in the Integration of the link', () => {
    const { component, params, create } = editor();
    params.next({ mode: 'edit', editor: 'flow', integration: '4' });
    Object.assign(component, {
      schemas: { pathRule: () => undefined },
      designer: { current: { steps: [{ key: 'step-0', kind: 'SOURCE' }], links: [] } },
      stepKeys: ['step-0'],
      steps: [new Step(undefined, StepType.SOURCE)],
    });

    (component as any).saveDesigner();

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ integrationId: 4 }));
  });

  it.each([
    ['', false],
    ['in', true],
  ])('switches auto-start off when it saves a Flow with an empty required path: "%s"', (uri, autoStart) => {
    const { component, params, create } = editor();
    params.next({ mode: 'edit', editor: 'flow' });
    const fileRule = pathRule('file:directoryName', [
      { name: 'directoryName', kind: 'path', displayName: 'Directory Name', required: true },
    ]);
    Object.assign(component, {
      schemas: { pathRule: () => fileRule },
      designer: {
        current: {
          steps: [
            { key: 'step-0', kind: 'SOURCE', componentType: 'file', uri },
            { key: 'step-1', kind: 'SINK', componentType: 'file', uri: 'out' },
          ],
          links: [{ from: 'step-0', to: 'step-1', transport: 'sync' }],
        },
      },
      stepKeys: ['step-0', 'step-1'],
      steps: [new Step(undefined, StepType.SOURCE), new Step(undefined, StepType.SINK)],
      syncedGraph: () => component['designer']!.current,
    });
    component.flow.autoStart = true;

    (component as any).saveDesigner();

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ autoStart }));
  });

  it.each([
    ['without an Integration in the link', {}],
    ['with a link to an Integration that no longer exists', { integration: '9' }],
  ])('starts a new Flow in the first Integration when none is marked the Default Integration, %s', (_, link) => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'flow', ...link });

    expect(component.flow.integrationId).toBe(3);
    expect(component.flowIntegration?.name).toBe('Order process');
  });

  describe('beside the Default Integration', () => {
    const standalone = { id: 5, name: 'Default', standalone: true };
    beforeEach(() => (reference.integrations = [orders, invoices, standalone]));
    afterEach(() => (reference.integrations = [orders, invoices]));

    it('starts a new Flow without an Integration in the link in the Default Integration, as a Standalone Flow, and saves it there', () => {
      const { component, params, create } = editor();

      params.next({ mode: 'edit', editor: 'flow', template: 'script' });
      expect(component.flow.integrationId).toBe(5);

      component.setDataFromForm();
      component.createFlow();
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ integrationId: 5 }));
    });

    it('starts a new Flow in the Integration of the link, whose canvas it was added on', () => {
      const { component, params } = editor();

      params.next({ mode: 'edit', editor: 'flow', integration: '4' });

      expect(component.flow.integrationId).toBe(4);
    });

    it('starts a new Camel route Flow in the Default Integration whatever the link names, and saves it there', () => {
      const { component, params, create } = editor();

      params.next({ mode: 'edit', editor: 'route', integration: '4' });
      expect(component.flow.integrationId).toBe(5);
      expect(component.editFlowForm.controls.integration.value).toBe(5);

      component.setDataFromForm();
      component.createFlow();
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ editorType: 'route', integrationId: 5 }));
    });

    it('saves the clone of a Camel route Flow of another Integration in the Default Integration', () => {
      const original = Object.assign(new Flow(7, 'Send invoice'), { editorType: 'route', integrationId: 4 });
      const { component, params, create } = editor({ flow: original });

      params.next({ mode: 'clone', editor: 'route', id: '7' });
      component.setDataFromForm();
      component.createFlow();

      expect(create).toHaveBeenCalledWith(expect.objectContaining({ integrationId: 5 }));
    });
  });

  it('keeps the Integration of a new Flow when its Flow type changes', () => {
    const { component, params } = editor();
    params.next({ mode: 'edit', editor: 'flow', integration: '4' });

    params.next({ mode: 'edit', editor: 'flow', template: 'script' });

    expect(component.flow.editorType).toBe('script');
    expect(component.flow.integrationId).toBe(4);
  });

  it('starts a new Flow with the name typed when it was added, also from an Example Flow', () => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'flow', template: 'folder-to-folder', name: 'Orders to ERP' });
    expect(component.nameControl.value).toBe('Orders to ERP');

    params.next({ mode: 'edit', editor: 'route', name: 'Invoices' });
    expect(component.nameControl.value).toBe('Invoices');
  });

  it('starts an Example Flow with its title when no name was typed', () => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'flow', template: 'folder-to-folder' });

    expect(component.nameControl.value).toBe('Folder to folder');
  });

  it('saves a clone in the Integration of the Flow it was made from', () => {
    const { component, params, create } = editor({ flow: Object.assign(new Flow(7, 'Send invoice'), { integrationId: 4 }) });

    params.next({ mode: 'clone', editor: 'route', id: '7' });
    component.setDataFromForm();
    component.createFlow();

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ integrationId: 4 }));
  });

  it.each([
    [{ editor: 'flow' }, 'visual'],
    [{ editor: 'flow', template: 'folder-to-folder' }, 'visual'],
    [{ editor: 'flow', template: 'mapper' }, 'mapper'],
    [{ editor: 'flow', template: 'script' }, 'script'],
    [{ editor: 'route' }, 'route'],
  ])('starts a new Flow from %j as editor type %s, without a role', (link, editorType) => {
    const { component, params } = editor();

    params.next({ mode: 'edit', ...link });

    expect(component.flow.editorType).toBe(editorType);
    expect(component.flow.type).toBeUndefined();
  });

  it.each([
    [{ editor: 'flow' }, 'visual'],
    [{ editor: 'flow', template: 'mapper' }, 'mapper'],
    [{ editor: 'flow', template: 'script' }, 'script'],
    [{ editor: 'route' }, 'route'],
  ])('starts a new Flow from %j with the role of the link, and saves it with it', (link, editorType) => {
    const { component, params, create } = editor();

    params.next({ mode: 'edit', role: 'sink', ...link });
    expect(component.flow.type).toBe('sink');
    expect(component.flow.editorType).toBe(editorType);

    component.setDataFromForm();
    component.createFlow();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'sink', editorType }));
  });

  it('starts a new Script Flow on the canvas, from the Script Flow: Source, Groovy code Step and Log Sink', () => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'flow', template: 'script' });

    expect(component.useCanvas).toBe(true);
    expect(component['loadDesigner']).toHaveBeenCalledWith(component.flow, SCRIPT_FLOW);
    expect(component.createNewStep).not.toHaveBeenCalled();
  });

  it('opens a link from before, with editor=script, on the canvas: a new Script Flow, or the saved one', () => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'script' });
    expect([component.activeEditor, component.flow.editorType]).toEqual(['flow', 'script']);
    expect(component['loadDesigner']).toHaveBeenCalledWith(component.flow, SCRIPT_FLOW);

    const saved = Object.assign(new Flow(7, 'Invoices'), { integrationId: 4, editorType: 'script' } as const);
    const reopened = editor({ flow: saved });
    reopened.params.next({ mode: 'edit', editor: 'script', id: '7' });
    expect(reopened.component.useCanvas).toBe(true);
    expect(reopened.component['loadDesigner']).toHaveBeenCalledWith(saved);
    expect(reopened.component.loadSteps).not.toHaveBeenCalled();
  });

  it('ignores a role in the link that is not one', () => {
    const { component, params } = editor();

    params.next({ mode: 'edit', editor: 'flow', role: 'esb' });

    expect(component.flow.type).toBeUndefined();
  });

  it('keeps the role of a Flow it opened, whatever the link says', () => {
    const opened = Object.assign(new Flow(7, 'Orders'), { integrationId: 4, type: 'source', editorType: 'visual' } as const);
    const { component, params } = editor({ flow: opened });

    params.next({ mode: 'edit', editor: 'flow', id: '7', role: 'sink' });

    expect(component.flow.type).toBe('source');
  });

  it('saves a Flow it opened with its role and editor type unchanged', () => {
    const opened = Object.assign(new Flow(7, 'Orders'), { integrationId: 4, type: 'source', editorType: 'mapper' } as const);
    const { component, params } = editor({ flow: opened });

    params.next({ mode: 'edit', editor: 'flow', id: '7' });
    component.setDataFromForm();

    expect(component.flow).toEqual(expect.objectContaining({ id: 7, type: 'source', editorType: 'mapper' }));
  });
});

describe('the Step editor', () => {
  const serializer = new DefaultUrlSerializer();
  const flowAddress = '/flow/editor/7?mode=edit&editor=flow&id=7';
  const reference = {
    messages: [],
    routes: [],
    connections: [],
    integrations: [{ id: 3, name: 'default' }],
    allsteps: [],
    scripts: [],
    mappers: [{ id: 5, name: 'Order to invoice' }],
  };
  const link = (name: string, bound: 'in' | 'out') => ({ name, bound, transport: 'sync' });

  /** A File Source, a Mapper Step and a File Sink named Archive, with the ids 11, 12 and 13. */
  function saved(): IStep[] {
    return [
      Object.assign(new Step(11, StepType.SOURCE), { componentType: 'file', uri: 'in', links: [link('a', 'out')] }),
      Object.assign(new Step(12, StepType.ACTION), {
        componentType: 'mapper',
        options: 'mapperId=5',
        links: [link('a', 'in'), link('b', 'out')],
      }),
      Object.assign(new Step(13, StepType.SINK), { componentType: 'file', uri: 'out', name: 'Archive', links: [link('b', 'in')] }),
    ];
  }

  /**
   * The visual editor of Flow 7 as the router opens it at `address`, without rendering it. The browser's history is kept
   * in `history`; `back` goes back in it as the browser's Back does, which the router may follow with new query params.
   */
  function editor(address: string) {
    const component = Object.create(FlowEditorEsbComponent.prototype) as FlowEditorEsbComponent;
    const params = new Subject<Record<string, string>>();
    const history = [address];
    let at = 0;
    const listeners: (() => void)[] = [];
    const changed = (): void => listeners.forEach(listener => listener());
    const steps = saved();
    const stepsWithError = [...steps, new Step(14, StepType.ERROR)];
    const graph = loadFlowGraph({ id: 7, steps });
    const load = jest.fn(() => of({ reference, opened: { flow: Object.assign(new Flow(7, 'Orders'), { steps }) }, flows: [] }));
    Object.assign(component, {
      eventManager: { broadcast: jest.fn() },
      route: { queryParams: params },
      location: {
        path: () => history[at],
        go: (next: string) => {
          history.splice(++at, history.length, next);
          changed();
        },
        replaceState: (next: string) => {
          history[at] = next;
          changed();
        },
        onUrlChange: (listener: () => void) => {
          listeners.push(listener);
          return () => undefined;
        },
      },
      router: {
        url: address,
        parseUrl: (path: string) => serializer.parse(path),
        serializeUrl: (tree: UrlTree) => serializer.serialize(tree),
        createUrlTree: (commands: unknown[], extras: { queryParams: Record<string, unknown> }) =>
          serializer.parse(
            `${commands.join('/')}?${Object.entries(extras.queryParams)
              .filter(([, value]) => value !== undefined)
              .map(([key, value]) => `${key}=${value}`)
              .join('&')}`,
          ),
        navigate: jest.fn(),
      },
      variableKeys: { keys: () => of([]) },
      destroyRef: { onDestroy: () => () => undefined },
      editorData: { load },
      cdr: { detectChanges: jest.fn(), markForCheck: jest.fn() },
      components: { types: [{ name: 'file', title: 'File' }] },
      modalService: { hasOpenModals: () => false },
      offcanvas: { hasOpenOffcanvas: () => false },
      setPopoverMessages: jest.fn(),
      setComponents: jest.fn(),
      registerChangeInFlows: jest.fn(),
      loadOperationUrl: jest.fn(),
      focusFlowNameIfEmpty: jest.fn(),
      refreshCanvas: jest.fn(),
      initializeForm: jest.fn(),
      loadDesigner: jest.fn(() =>
        Object.assign(component, {
          designer: new FlowGraphHistory(graph),
          canvasGraph: graph,
          selection: { type: 'flow' },
          stepKeys: [...graph.steps.map(step => step.key), 'error'],
          steps: stepsWithError,
          editFlowForm: new FormGroup({
            name: new FormControl('Orders'),
            stepsData: new FormArray(
              stepsWithError.map(
                step =>
                  new FormGroup({
                    id: new FormControl(step.id),
                    componentType: new FormControl(step.componentType),
                    uri: new FormControl(step.uri),
                  }),
              ),
            ),
          }),
        }),
      ),
    });
    component.ngOnInit();
    params.next(serializer.parse(address).queryParams as Record<string, string>);
    const keyOf = (id: number): string => graph.steps.find(step => step.id === id)!.key;
    const back = (): void => {
      at--;
      changed();
    };
    return { component, params, load, history, url: () => history[at], keyOf, back };
  }

  const shows = (component: FlowEditorEsbComponent) => ({
    canvas: component.canvasShown,
    panel: component.tabShown,
    layout: component.tabLayout,
  });

  it('opens the Step its address names full page', () => {
    const { component, keyOf, url } = editor(`${flowAddress}&step=13`);

    expect(component.stepPageKey).toBe(keyOf(13));
    expect(component.selection).toEqual({ type: 'step', key: keyOf(13) });
    expect(shows(component)).toEqual({ canvas: false, panel: true, layout: 'full' });
    expect(component.stepPageName).toBe('Archive');
    expect(component.flowQuery).toEqual({ mode: 'edit', editor: 'flow', id: '7' });
    expect(url()).toBe(`${flowAddress}&step=13`);
  });

  it('opens the Test of a Step named in the address of Test', () => {
    const { component, url, keyOf } = editor(`${flowAddress}&view=test&step=13`);

    expect(component.viewMode).toBe('test');
    expect(component.stepPageKey).toBe(keyOf(13));
    expect(component.stepPageName).toBe('Archive');
    expect(shows(component)).toEqual({ canvas: false, panel: true, layout: 'full' });
    expect(url()).toBe(`${flowAddress}&view=test&step=13`);
  });

  it("drops a Step the Flow doesn't have from the address and shows the Flow as usual", () => {
    const { component, history, url } = editor(`${flowAddress}&step=99`);

    expect(component.stepPageKey).toBeUndefined();
    expect(shows(component)).toEqual({ canvas: true, panel: true, layout: 'panel' });
    expect(url()).toBe(flowAddress);
    expect(history).toHaveLength(1);
  });

  it('opens a double-clicked Step at an address of its own, which Back leaves for the canvas with every change kept', () => {
    const { component, params, load, history, url, keyOf, back } = editor(flowAddress);

    component.openStepEditor(keyOf(13));
    expect(url()).toBe(`${flowAddress}&step=13`);
    expect(history).toHaveLength(2);
    expect(shows(component).layout).toBe('full');

    component.stepFormAt(2).controls.uri.setValue('archive');
    component.stepFormAt(2).markAsDirty();
    back();
    // The router may follow Back with the query params of the canvas: the same Flow, so it isn't loaded again.
    params.next({ mode: 'edit', editor: 'flow', id: '7' });

    expect(shows(component)).toEqual({ canvas: true, panel: true, layout: 'panel' });
    expect(component.selection).toEqual({ type: 'step', key: keyOf(13) });
    expect(component.stepFormAt(2).value.uri).toBe('archive');
    expect(component.hasUnsavedChanges).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('leaves for the canvas when the router takes the Step out of the address, as the Flow in the path does', () => {
    const { component, params, load, keyOf } = editor(`${flowAddress}&step=13`);

    params.next({ mode: 'edit', editor: 'flow', id: '7' });

    expect(shows(component).layout).toBe('panel');
    expect(component.selection).toEqual({ type: 'step', key: keyOf(13) });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps the Flow open, with its changes, when the Flow in the path leads to another mode than it was opened in', () => {
    const { component, params, load, keyOf } = editor(`${flowAddress}&view=test`);
    component.setMode('design');
    component.openStepEditor(keyOf(13));
    component.stepFormAt(2).controls.uri.setValue('archive');

    // The Flow in the path: the router goes to the address the editor has now, without the Step.
    params.next(component.flowQuery as Record<string, string>);

    expect(load).toHaveBeenCalledTimes(1);
    expect(component.stepFormAt(2).value.uri).toBe('archive');
    expect(component.viewMode).toBe('design');
    expect(shows(component)).toEqual({ canvas: true, panel: true, layout: 'panel' });
  });

  it('opens with the enlarge button and leaves with the shrink button, each a step in the history', () => {
    const { component, history, url, keyOf } = editor(flowAddress);
    component.onSelectionChange({ type: 'step', key: keyOf(13) });
    expect(url()).toBe(flowAddress);

    component.setTabLayout('full');
    expect(url()).toBe(`${flowAddress}&step=13`);

    component.setTabLayout('panel');
    expect(url()).toBe(flowAddress);
    expect(history).toHaveLength(3);
  });

  it("keeps the Flow's address for anything else full page, such as the Flow's Settings", () => {
    const { component, url } = editor(flowAddress);
    component.showTab('settings');

    component.setTabLayout('full');

    expect(url()).toBe(flowAddress);
  });

  it('leaves on Escape, but not while the focus is in a field or a dropdown took the key', () => {
    jest.useFakeTimers();
    try {
      const { component, url } = editor(`${flowAddress}&step=13`);
      const typing = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      Object.defineProperty(typing, 'target', { value: document.createElement('input') });

      component.onDesignerKeydown(typing);
      jest.runAllTimers();
      expect(shows(component).layout).toBe('full');

      // An open dropdown takes the key when the event reaches the document.
      const used = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      component.onDesignerKeydown(used);
      used.preventDefault();
      jest.runAllTimers();
      expect(shows(component).layout).toBe('full');

      // In the panel the key goes on to the document, which takes it once.
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      component.onPanelEscape(escape);
      component.onDesignerKeydown(escape);
      jest.runAllTimers();
      expect(shows(component).layout).toBe('panel');
      expect(url()).toBe(flowAddress);
    } finally {
      jest.useRealTimers();
    }
  });

  it('still opens the Mapper editor on a double-click on a Mapper Step', () => {
    const { component, url, keyOf } = editor(flowAddress);

    component.openStepEditor(keyOf(12));

    expect((component as any).router.navigate).toHaveBeenCalledWith(['/mappers', 5], { queryParams: { flow: 7 } });
    expect(url()).toBe(flowAddress);
  });

  it('opens a Step not saved yet full page without an address, until Save gives it one', () => {
    const { component, history, url, keyOf } = editor(flowAddress);
    component.steps[2].id = undefined;

    component.openStepEditor(keyOf(13));
    expect(shows(component).layout).toBe('full');
    expect(url()).toBe(flowAddress);

    component.steps[2].id = 23;
    (component as any).afterSave();

    expect(url()).toBe(`${flowAddress}&step=23`);
    expect(history).toHaveLength(1);
  });

  describe('in Test', () => {
    /** The Step editor of the Sink in Design, ready to switch to Test. */
    function inDesign(address = `${flowAddress}&step=13`) {
      const opened = editor(address);
      Object.assign(opened.component, { canvasProblems: [] });
      return opened;
    }

    it('stays on its Step in Test, which keeps the Step in the address, and shows its form again in Design', () => {
      const { component, history, url, keyOf } = inDesign();

      component.setMode('test');
      expect(component.viewMode).toBe('test');
      expect(component.stepPageKey).toBe(keyOf(13));
      expect(component.stepPageName).toBe('Archive');
      expect(shows(component)).toEqual({ canvas: false, panel: true, layout: 'full' });
      expect(url()).toBe(`${flowAddress}&step=13&view=test`);
      expect(component.flowQuery).toEqual({ mode: 'edit', editor: 'flow', id: '7', view: 'test' });

      component.setMode('design');
      expect(component.viewMode).toBe('design');
      expect(component.selection).toEqual({ type: 'step', key: keyOf(13) });
      expect(shows(component).layout).toBe('full');
      expect(url()).toBe(`${flowAddress}&step=13`);
      expect(history).toHaveLength(1);
    });

    it('keeps its Step when a failed run selects the Step it failed in', () => {
      const { component, url, keyOf } = inDesign(`${flowAddress}&view=test&step=12`);

      component.onSelectionChange({ type: 'step', key: keyOf(13) });

      expect(component.stepPageKey).toBe(keyOf(12));
      expect(url()).toBe(`${flowAddress}&view=test&step=12`);
      component.setMode('design');
      expect(component.selection).toEqual({ type: 'step', key: keyOf(12) });
    });

    it("leaves for the Flow's Test on Escape, with the shrink button and with another tab", () => {
      jest.useFakeTimers();
      try {
        const { component, url } = inDesign(`${flowAddress}&view=test&step=13`);

        component.onDesignerKeydown(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
        jest.runAllTimers();
        expect(component.viewMode).toBe('test');
        expect(component.stepPageKey).toBeUndefined();
        expect(shows(component).layout).toBe('panel');
        expect(url()).toBe(`${flowAddress}&view=test`);

        // Full page again is the Flow's Test.
        component.setTabLayout('full');
        expect(component.stepPageKey).toBeUndefined();
        expect(url()).toBe(`${flowAddress}&view=test`);
      } finally {
        jest.useRealTimers();
      }
    });

    it("leaves for the Flow's Test on a click on a tab", () => {
      const { component, url } = inDesign(`${flowAddress}&view=test&step=13`);

      component.showTab('stats');
      expect(component.stepPageKey).toBeUndefined();
      expect(url()).toBe(`${flowAddress}&view=test`);

      component.showTab('flow');
      expect(component.stepPageKey).toBeUndefined();
    });

    it('goes Back to the canvas in Design where it was opened, and Forward to its Test again', () => {
      const { component, url, keyOf, back } = inDesign(flowAddress);
      component.openStepEditor(keyOf(13));
      component.setMode('test');

      back();
      expect(url()).toBe(flowAddress);
      expect(component.viewMode).toBe('design');
      expect(shows(component).layout).toBe('panel');
      expect(component.selection).toEqual({ type: 'step', key: keyOf(13) });

      (component as any).location.go(`${flowAddress}&step=13&view=test`);
      expect(component.viewMode).toBe('test');
      expect(component.stepPageKey).toBe(keyOf(13));
    });

    it("leaves the Flow's Test as it was: Test full page with a Step selected is not the Step editor", () => {
      const { component, url, keyOf } = inDesign(flowAddress);
      component.setMode('test');
      component.setTabLayout('full');

      component.onSelectionChange({ type: 'step', key: keyOf(13) });

      expect(component.stepPageKey).toBeUndefined();
      expect(component.stepPageName).toBeUndefined();
      expect(url()).toBe(`${flowAddress}&view=test`);
    });
  });
});
