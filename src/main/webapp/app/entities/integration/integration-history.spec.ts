import { IFlow } from 'app/shared/model/flow.model';

import { CanvasState, IntegrationHistory } from './integration-history';

const state = (...flows: IFlow[]): CanvasState => ({ flows, placements: [], moves: new Map(), chosenRoles: new Map(), pinned: new Map() });
const names = (shown: CanvasState | undefined): (string | undefined)[] | undefined => shown?.flows.map(flow => flow.name);

describe('Integrations → canvas history', () => {
  const a = state({ id: 1, name: 'a' });
  const b = state({ id: 1, name: 'b' });
  const c = state({ id: 1, name: 'c' });

  it('undoes to the state recorded last and redoes back to the state undone', () => {
    const history = new IntegrationHistory();
    history.record(a);
    history.record(b);

    expect([history.canUndo, history.canRedo]).toEqual([true, false]);
    expect(history.undo(c)).toBe(b);
    expect(history.undo(b)).toBe(a);
    expect(history.undo(a)).toBeUndefined();
    expect([history.canUndo, history.canRedo]).toEqual([false, true]);
    expect(history.redo(a)).toBe(b);
    expect(history.redo(b)).toBe(c);
    expect(history.redo(c)).toBeUndefined();
  });

  it('forgets what was undone once a new state is recorded', () => {
    const history = new IntegrationHistory();
    history.record(a);
    history.undo(b);

    history.record(c);

    expect(history.canRedo).toBe(false);
    expect(history.undo(b)).toBe(c);
  });

  it('forgets everything when cleared, and tells each change of what can be undone or redone', () => {
    const changed = jest.fn();
    const history = new IntegrationHistory(changed);
    history.record(a);
    history.record(b);
    history.undo(c);

    history.clear();

    expect([history.canUndo, history.canRedo]).toEqual([false, false]);
    expect(changed).toHaveBeenCalledTimes(4);
  });

  it('records a user action as one step, only when it changed something, with the actions begun inside it', () => {
    const history = new IntegrationHistory();
    history.begin(a);
    history.end(a);
    history.begin(a);
    history.end({ ...a, pinned: new Map([[1, { x: 0, y: 0 }]]) });
    expect(history.canUndo).toBe(false);

    history.begin(a);
    history.begin(b);
    history.end(c);
    expect(history.canUndo).toBe(false);
    history.end(c);

    expect(history.undo(c)).toBe(a);
    expect(history.canUndo).toBe(false);
  });

  it('records no step for an action it was cleared during, and the next action as usual', () => {
    const history = new IntegrationHistory();
    history.begin(a);
    history.clear();
    history.end(b);
    expect(history.canUndo).toBe(false);

    history.begin(b);
    history.end(c);

    expect(history.undo(c)).toBe(b);
    expect(history.canUndo).toBe(false);
  });

  it('rewrites every kept state, that of a running action too', () => {
    const history = new IntegrationHistory();
    const rename = (kept: CanvasState): CanvasState => ({ ...kept, flows: kept.flows.map(flow => ({ ...flow, name: `${flow.name}!` })) });
    history.record(a);
    history.record(b);
    history.undo(c);

    history.map(rename);

    expect(names(history.redo(b))).toEqual(['c!']);
    expect(names(history.undo(c))).toEqual(['b']);
    expect(names(history.undo(b))).toEqual(['a!']);

    history.clear();
    history.begin(b);
    history.map(rename);
    history.end(c);
    expect(names(history.undo(c))).toEqual(['b!']);
  });
});
