import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { actionPlan, mainAction, menuActions, outcomeMessage, progressLabel } from './integration-actions';

const flows = (...statuses: RuntimeStatus[]): { name: string; status: RuntimeStatus; draft: boolean }[] =>
  statuses.map((status, i) => ({ name: `F${i + 1}`, status, draft: false }));
const draft = (name: string, status: RuntimeStatus = 'inactive'): { name: string; status: RuntimeStatus; draft: boolean } => ({
  name,
  status,
  draft: true,
});
const plan = (action: Parameters<typeof actionPlan>[0], list: ReturnType<typeof flows>): string[] =>
  actionPlan(action, list).steps.map(step => `${step.call} ${step.flow.name}`);

describe('Integration actions', () => {
  it('offers Stop when every Flow runs, Resume when none is stopped and some are paused, and Start otherwise', () => {
    expect(mainAction(flows('active', 'active'))).toEqual({ action: 'stop' });
    expect(mainAction([...flows('active'), draft('D')])).toEqual({ action: 'stop' });
    expect(mainAction(flows('active', 'inactive'))).toEqual({ action: 'start' });
    expect(mainAction(flows('inactive', 'inactiveError'))).toEqual({ action: 'start' });
    expect(mainAction(flows('paused', 'paused'))).toEqual({ action: 'resume' });
    expect(mainAction(flows('active', 'paused'))).toEqual({ action: 'resume' });
    expect(mainAction(flows('paused', 'inactive'))).toEqual({ action: 'start' });
  });

  it('blocks Start, naming the Drafts, while any Flow is a Draft', () => {
    expect(mainAction([...flows('inactive'), draft('D')])).toEqual({ action: 'start', blocked: 'Finish the Draft D first.' });
    expect(mainAction([draft('D'), draft('E')])).toEqual({ action: 'start', blocked: 'Finish the Drafts D, E first.' });
    expect(mainAction([])).toEqual({ action: 'start', blocked: 'This Integration has no Flows yet.' });
  });

  it('still offers Stop for an Integration with a Draft while any of its Flows runs', () => {
    expect(mainAction([...flows('active', 'inactive'), draft('D')])).toEqual({ action: 'stop' });
    expect(mainAction([...flows('paused'), draft('D')])).toEqual({ action: 'stop' });
    expect(menuActions([...flows('active', 'inactive'), draft('D')])).toEqual(['pause']);
  });

  it('offers Stop, Pause and Restart in the menu only when they apply', () => {
    expect(menuActions(flows('active', 'active'))).toEqual(['pause', 'restart']);
    expect(menuActions(flows('active', 'inactive'))).toEqual(['stop', 'pause', 'restart']);
    expect(menuActions(flows('paused', 'inactive'))).toEqual(['stop']);
    expect(menuActions(flows('inactive'))).toEqual([]);
  });

  it('starts the stopped Flows and resumes the paused ones in order', () => {
    const list = flows('inactive', 'active', 'paused', 'inactiveError');
    expect(plan('start', list)).toEqual(['start F1', 'resume F3', 'start F4']);
    expect(actionPlan('start', list).skipped).toEqual([]);
    expect(plan('resume', list)).toEqual(['resume F3']);
  });

  it('restarts on Start a running or paused Flow whose saved design is newer than the one it runs', () => {
    const list = flows('active', 'paused', 'active', 'inactive').map((flow, i) => ({ ...flow, outdated: i < 2 }));
    expect(plan('start', list)).toEqual(['restart F1', 'restart F2', 'start F4']);
    expect(plan('resume', list)).toEqual(['resume F2']);
  });

  it('starts, resumes and restarts no Flow at all while any Flow is a Draft, naming the Drafts', () => {
    const list = [...flows('inactive', 'active', 'paused'), draft('D')];
    for (const action of ['start', 'resume', 'restart'] as const) {
      expect(plan(action, list)).toEqual([]);
      expect(actionPlan(action, list).skipped.map(flow => flow.name)).toEqual(['D']);
    }
  });

  it('stops and pauses from the last Flow, Drafts included, and restarts the running Flows', () => {
    const list = [...flows('active', 'paused', 'inactive', 'active'), draft('D', 'active')];
    expect(plan('stop', list)).toEqual(['stop D', 'stop F4', 'stop F2', 'stop F1']);
    expect(plan('pause', list)).toEqual(['pause D', 'pause F4', 'pause F1']);
    expect(plan('restart', flows('active', 'paused', 'active'))).toEqual(['restart F1', 'restart F3']);
  });

  it('words the progress and the outcome, naming every failure and skipped Draft', () => {
    expect(progressLabel('start', 3, 7)).toBe('Starting… 3 of 7');
    const named = (...names: string[]): { name: string }[] => names.map(name => ({ name }));
    expect(outcomeMessage('Order process', 'start', { done: named('A', 'B'), failed: [], skipped: [] })).toBe(
      'Order process: started 2 Flows.',
    );
    expect(outcomeMessage('Order process', 'start', { done: named('A'), failed: named('DebugFlow'), skipped: named('Weather') })).toBe(
      'Order process: started 1 Flow. 1 did not start: DebugFlow. Skipped 1 Draft: Weather.',
    );
    expect(outcomeMessage('Order process', 'stop', { done: named('A'), failed: [], skipped: named('X', 'Y') })).toBe(
      'Order process: stopped 1 Flow. Skipped 2 Drafts: X, Y.',
    );
  });
});
