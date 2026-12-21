import { FlowGraph, loadFlowGraph } from '../designer/flow-graph';
import { routerKnowsPath, sameFlowQuery, stepIdOf, stepKeyOf, stepPageKey, stepPageName, stepParam, withStep } from './step-page';

describe('the Step editor', () => {
  describe('is open', () => {
    const view = {
      viewMode: 'design',
      designTab: 'flow',
      testView: 'flow',
      tabLayout: 'full',
      selection: { type: 'step', key: 'step-3' },
    } as const;
    const test = { ...view, viewMode: 'test', selection: { type: 'flow' }, testStepKey: 'step-3' } as const;

    it('for the selected Step full page on the Visual flow in Design', () => {
      expect(stepPageKey(view)).toBe('step-3');
    });

    it('for the Step it tests with the Tester full page in Test, whatever a failed run selected', () => {
      expect(stepPageKey(test)).toBe('step-3');
      expect(stepPageKey({ ...test, selection: { type: 'step', key: 'step-5' } })).toBe('step-3');
    });

    it.each([
      ['beside the canvas', { tabLayout: 'panel' }],
      ['with the panel hidden', { tabLayout: 'closed' }],
      ["in the Flow's Test, also with a Step selected", { viewMode: 'test' }],
      ['on another tab full page', { designTab: 'settings' }],
      ['for a Branch', { selection: { type: 'link', to: 'step-3' } }],
      ['for the Flow', { selection: { type: 'flow' } }],
    ])('not %s', (_, change) => {
      expect(stepPageKey({ ...view, ...change } as typeof view)).toBeUndefined();
    });

    it.each([
      ['beside the canvas', { tabLayout: 'panel' }],
      ['on another tab full page', { testView: 'stats' }],
    ])('not in Test %s', (_, change) => {
      expect(stepPageKey({ ...test, ...change } as typeof test)).toBeUndefined();
    });
  });

  describe('its address', () => {
    const flow = { mode: 'edit', editor: 'flow', id: '7', returnTo: '/integrations/1' };

    it('names a Step by its id', () => {
      expect(stepParam({ ...flow, step: '12' })).toBe('12');
      expect(stepParam({ ...flow, step: 12 })).toBe('12');
      expect(stepParam(flow)).toBeUndefined();
      expect(stepParam({ ...flow, step: '' })).toBeUndefined();
    });

    it('adds, changes or removes the Step and keeps every other parameter', () => {
      expect(withStep(flow, '12')).toEqual({ ...flow, step: '12' });
      expect(withStep({ ...flow, step: '12' }, '13')).toEqual({ ...flow, step: '13' });
      expect(withStep({ ...flow, step: '12' }, undefined)).toEqual(flow);
    });

    it('keeps the Flow open when only the Step changes', () => {
      expect(sameFlowQuery(flow, { ...flow, step: '12' })).toBe(true);
      expect(sameFlowQuery({ ...flow, step: '12' }, flow)).toBe(true);
      expect(sameFlowQuery({ ...flow, id: 7 }, { ...flow, step: 12 })).toBe(true);
    });

    it.each([
      ['another Flow', { ...flow, id: '8' }],
      ['a clone', { ...flow, mode: 'clone' }],
      ['Test', { ...flow, view: 'test' }],
      ['without a parameter', { mode: 'edit', editor: 'flow', id: '7' }],
    ])('opens the Flow again for %s', (_, other) => {
      expect(sameFlowQuery(flow, other)).toBe(false);
    });

    it('gets an entry in the history only where the router knows the path', () => {
      expect(routerKnowsPath('/flow/editor/7?mode=edit&id=7', '/flow/editor/7?mode=edit&id=7&step=12')).toBe(true);
      // A new Flow saved for the first time: the router still has the address it was created at.
      expect(routerKnowsPath('/flow/editor?mode=edit&editor=flow', '/flow/editor/7?mode=edit&id=7&step=12')).toBe(false);
    });
  });

  describe('finds its Step', () => {
    const graph: FlowGraph = loadFlowGraph({
      id: 7,
      steps: [
        { id: 11, stepType: 'SOURCE', componentType: 'file', links: [{ name: 'a', bound: 'out', transport: 'sync' }] },
        { id: 12, stepType: 'SINK', componentType: 'file', name: 'Archive', links: [{ name: 'a', bound: 'in', transport: 'sync' }] },
      ],
    } as never);
    const [source, sink] = graph.steps;

    it('by the id in the address, on the canvas only', () => {
      expect(stepKeyOf('12', graph)).toBe(sink.key);
      expect(stepKeyOf('99', graph)).toBeUndefined();
      expect(stepKeyOf('12', undefined)).toBeUndefined();
    });

    it('gives the address the saved id of the open Step, and none to a Step not saved yet', () => {
      const keys = ['step-0', 'step-1', 'error'];
      const steps = [{ id: 11 }, { id: null }, { id: 30 }];

      expect(stepIdOf('step-0', keys, steps)).toBe('11');
      expect(stepIdOf('step-1', keys, steps)).toBeUndefined();
      expect(stepIdOf('new-3', keys, steps)).toBeUndefined();
    });

    it("calls it by its name, or else by its Component's title", () => {
      const components = [{ name: 'file', title: 'File' }];

      expect(stepPageName(graph, sink.key, components)).toBe('Archive');
      expect(stepPageName(graph, source.key, components)).toBe('File');
      expect(stepPageName(graph, 'gone', components)).toBeUndefined();
    });
  });
});
