import { Params } from '@angular/router';

import { DesignerSelection } from '../designer/flow-canvas.component';
import { FlowGraph, shownName, stepLabel } from '../designer/flow-graph';

/** The query parameter of the Step editor's address: the saved id of the Step open full page. */
const STEP_PARAM = 'step';

/** What the Flow editor shows that decides whether the Step editor is open. */
export interface StepPageView {
  viewMode: string;
  designTab: string;
  testView: string;
  tabLayout: string;
  selection: DesignerSelection;
  /** In Test, the Step the Step editor tests. Not the selection: a failed run selects the Step it failed in. */
  testStepKey?: string;
}

/**
 * The key of the Step open in the Step editor: in Design the selected Step, full page on the Visual flow; in Test the
 * Step it was opened on, with the Tester full page. Undefined while the canvas shows, and for anything else full page,
 * such as the Flow's Settings, a Branch, or the Flow's Test.
 */
export function stepPageKey(view: StepPageView): string | undefined {
  if (view.tabLayout !== 'full') {
    return undefined;
  }
  if (view.viewMode === 'test') {
    return view.testView === 'flow' ? view.testStepKey : undefined;
  }
  const selection = view.selection;
  return view.viewMode === 'design' && view.designTab === 'flow' && selection.type === 'step' ? selection.key : undefined;
}

/** The Step the address opens in the Step editor, as written in it; undefined when it opens none. */
export function stepParam(params: Params): string | undefined {
  const step = params[STEP_PARAM];
  return step === undefined || step === null || step === '' ? undefined : String(step);
}

/** The query with this Step open in the Step editor, or with none; every other parameter is kept. */
export function withStep(params: Params, stepId: string | undefined): Params {
  const { [STEP_PARAM]: _, ...others } = params;
  return stepId === undefined ? others : { ...others, [STEP_PARAM]: stepId };
}

/** Whether two queries of the Flow editor open the same Flow in the same way, whichever Step they open full page. */
export function sameFlowQuery(before: Params, after: Params): boolean {
  const a = withStep(before, undefined);
  const b = withStep(after, undefined);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => key in b && String(a[key]) === String(b[key]));
}

/** The saved id of the Step with this key, as the address names it; a Step not saved yet has none. */
export function stepIdOf(key: string, keys: readonly string[], steps: readonly { id?: number | null }[]): string | undefined {
  const index = keys.indexOf(key);
  const id = index < 0 ? undefined : steps[index]?.id;
  return id == null ? undefined : String(id);
}

/** The key of the Step on the canvas with this saved id; undefined when the Flow has none, as after a delete. */
export function stepKeyOf(stepId: string, graph: FlowGraph | undefined): string | undefined {
  return graph?.steps.find(step => step.id != null && String(step.id) === stepId)?.key;
}

/** What the path calls the Step in the Step editor: its name, or else what the canvas shows on it, such as 'File'. */
export function stepPageName(graph: FlowGraph, key: string, components: readonly { name: string; title?: string }[]): string | undefined {
  const step = graph.steps.find(s => s.key === key);
  return step && (shownName(step) ?? stepLabel(graph, step, new Map(components.map(type => [type.name, type.title ?? type.name]))));
}

/**
 * Whether a change of the Step can get an entry of its own in the browser's history. A new Flow's first save gives the
 * address the Flow's id without the router: going Back to an entry added after that would open the editor anew.
 */
export function routerKnowsPath(routerUrl: string, address: string): boolean {
  return routerUrl.split('?')[0] === address.split('?')[0];
}
