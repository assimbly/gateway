import { FlowRole, IFlow } from 'app/shared/model/flow.model';
import { ISystemPlacement } from 'app/shared/model/integration.model';
import { NodePosition } from './integration-graph';

/** What the Integration canvas edits until Save, as undo and redo bring it back. */
export interface CanvasState {
  flows: IFlow[];
  placements: ISystemPlacement[];
  moves: Map<number, NodePosition>;
  chosenRoles: Map<number, FlowRole>;
  /**
   * Where the cards were pinned. Pins also hold moved spots, so without them an undone move would leave its card where
   * it was dropped, and an undone Channel would let the layout move other cards.
   */
  pinned: Map<number, NodePosition>;
}

/** An edit replaces what it changes, so comparing references tells whether it changed anything; pins alone are no edit. */
function edits(before: CanvasState, after: CanvasState): boolean {
  return (
    before.flows !== after.flows ||
    before.placements !== after.placements ||
    before.moves !== after.moves ||
    before.chosenRoles !== after.chosenRoles
  );
}

/** Undo and redo of the canvas edits that wait for Save, one step per user action. */
export class IntegrationHistory {
  private past: CanvasState[] = [];
  private future: CanvasState[] = [];
  /** The state before the user action that runs, until it ends; an action may consist of several edits. */
  private started?: CanvasState;
  private depth = 0;

  /** `changed` is told whenever what can be undone or redone changes. */
  constructor(private readonly changed: () => void = () => undefined) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Makes `state` the step an undo goes back to; a new step can't be followed by the steps undone before it. */
  record(state: CanvasState): void {
    this.past.push(state);
    this.future = [];
    this.changed();
  }

  /** Starts a user action; an action begun inside it belongs to it. */
  begin(state: CanvasState): void {
    if (this.depth++ === 0) {
      this.started = state;
    }
  }

  /** Ends the user action begun last; the outermost one becomes a step, if it changed anything. */
  end(current: CanvasState): void {
    if (--this.depth > 0 || !this.started) {
      return;
    }
    const before = this.started;
    this.started = undefined;
    if (edits(before, current)) {
      this.record(before);
    }
  }

  /** The state to go back to, if any; `current` becomes the step a redo brings back. */
  undo(current: CanvasState): CanvasState | undefined {
    const state = this.past.pop();
    if (state) {
      this.future.push(current);
      this.changed();
    }
    return state;
  }

  redo(current: CanvasState): CanvasState | undefined {
    const state = this.future.pop();
    if (state) {
      this.past.push(current);
      this.changed();
    }
    return state;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.started = undefined;
    this.changed();
  }

  /** Rewrites every kept state, that of a running action too, with a change that is stored at once and so is never undone. */
  map(change: (state: CanvasState) => CanvasState): void {
    this.past = this.past.map(change);
    this.future = this.future.map(change);
    this.started = this.started && change(this.started);
  }
}
