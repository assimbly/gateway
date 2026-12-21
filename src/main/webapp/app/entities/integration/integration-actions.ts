import { IconProp } from '@fortawesome/fontawesome-svg-core';

import { RuntimeStatus } from 'app/entities/flow/flow-status';

/** What can be done to an Integration: the same to each of its Flows, one Flow at a time. */
export type IntegrationAction = 'start' | 'stop' | 'pause' | 'resume' | 'restart';

/** `outdated`: the Flow runs or is paused with a design that was saved after it started. */
type FlowLike = { name?: string; status: RuntimeStatus; draft: boolean; outdated?: boolean };

/**
 * The one action a tile offers beside its menu. An Integration with a Draft can't run, so while one of its Flows is a
 * Draft, Start is blocked, naming the Drafts; Stop is still offered while any of its Flows runs.
 */
export function mainAction(flows: FlowLike[]): { action: 'start' | 'stop' | 'resume'; blocked?: string } {
  if (!flows.length) {
    return { action: 'start', blocked: 'This Integration has no Flows yet.' };
  }
  const drafts = flows.filter(flow => flow.draft);
  if (drafts.length) {
    const running = flows.some(flow => flow.status === 'active' || flow.status === 'paused');
    return running ? { action: 'stop' } : { action: 'start', blocked: draftsBlock(drafts) };
  }
  if (flows.every(flow => flow.status === 'active')) {
    return { action: 'stop' };
  }
  if (flows.some(flow => flow.status === 'paused') && !flows.some(flow => isStopped(flow.status))) {
    return { action: 'resume' };
  }
  return { action: 'start' };
}

/** Why an Integration with Drafts can't start: it names them. */
function draftsBlock(drafts: FlowLike[]): string {
  const names = drafts.map(flow => flow.name).join(', ');
  return drafts.length === 1 ? `Finish the Draft ${names} first.` : `Finish the Drafts ${names} first.`;
}

/** Why the Default Integration's Delete is off. */
export const DEFAULT_DELETE_BLOCKED = "The Default Integration holds the Standalone Flows, so it can't be deleted.";

/** How the menu of a tile, or of the canvas header, shows each of its actions. */
export const MENU_ITEMS: Record<'stop' | 'pause' | 'restart', { icon: IconProp; label: string }> = {
  stop: { icon: 'stop', label: 'Stop' },
  pause: { icon: 'pause', label: 'Pause' },
  restart: { icon: 'sync', label: 'Restart' },
};

/** The actions of the tile's menu, when they apply and aren't the main action already. */
export function menuActions(flows: FlowLike[]): ('stop' | 'pause' | 'restart')[] {
  const main = mainAction(flows).action;
  return (['stop', 'pause', 'restart'] as const).filter(
    action => (action !== 'stop' || main !== 'stop') && actionPlan(action, flows).steps.length > 0,
  );
}

/**
 * The calls an action makes, Flow by Flow; `flows` are in the order to start them. Start also resumes the paused Flows,
 * so the Integration ends up running, and restarts an outdated Flow, so it runs the design that was saved. Stop and
 * Pause go through the Flows from the last. While any Flow is a Draft, Start, Resume and Restart make no call at all and
 * name the Drafts in `skipped`; Stop and Pause still go through every Flow, Drafts included.
 */
export function actionPlan<F extends FlowLike>(
  action: IntegrationAction,
  flows: F[],
): { steps: { flow: F; call: IntegrationAction }[]; skipped: F[] } {
  const runs = action !== 'stop' && action !== 'pause';
  const drafts = flows.filter(flow => flow.draft);
  if (runs && drafts.length) {
    return { steps: [], skipped: drafts };
  }
  const ordered = runs ? flows : [...flows].reverse();
  const steps = ordered.flatMap(flow => {
    const call = callFor(action, flow);
    return call ? [{ flow, call }] : [];
  });
  return { steps, skipped: [] };
}

function callFor(action: IntegrationAction, { status, outdated }: FlowLike): IntegrationAction | undefined {
  switch (action) {
    case 'start':
      if (outdated && (status === 'active' || status === 'paused')) {
        return 'restart';
      }
      return status === 'paused' ? 'resume' : isStopped(status) ? 'start' : undefined;
    case 'resume':
      return status === 'paused' ? 'resume' : undefined;
    case 'stop':
      return status === 'active' || status === 'paused' ? 'stop' : undefined;
    default:
      return status === 'active' ? action : undefined;
  }
}

function isStopped(status: RuntimeStatus): boolean {
  return status === 'inactive' || status === 'inactiveError';
}

const WORDS: Record<IntegrationAction, { doing: string; done: string; verb: string }> = {
  start: { doing: 'Starting', done: 'started', verb: 'start' },
  stop: { doing: 'Stopping', done: 'stopped', verb: 'stop' },
  pause: { doing: 'Pausing', done: 'paused', verb: 'pause' },
  resume: { doing: 'Resuming', done: 'resumed', verb: 'resume' },
  restart: { doing: 'Restarting', done: 'restarted', verb: 'restart' },
};

/** The status line of a tile while its action runs, such as `Starting…` or `Starting… 3 of 7`. */
export function progressLabel(action: IntegrationAction, done?: number, total?: number): string {
  return done !== undefined && total !== undefined ? `${WORDS[action].doing}… ${done} of ${total}` : `${WORDS[action].doing}…`;
}

/** What an action did, naming every Flow that failed and every Draft it skipped. */
export function outcomeMessage(
  integration: string,
  action: IntegrationAction,
  outcome: { done: { name?: string }[]; failed: { name?: string }[]; skipped: { name?: string }[] },
): string {
  const names = (flows: { name?: string }[]): string => flows.map(flow => flow.name).join(', ');
  const count = outcome.done.length;
  let text = `${integration}: ${WORDS[action].done} ${count} ${count === 1 ? 'Flow' : 'Flows'}.`;
  if (outcome.failed.length) {
    text += ` ${outcome.failed.length} did not ${WORDS[action].verb}: ${names(outcome.failed)}.`;
  }
  if (outcome.skipped.length) {
    text += ` Skipped ${outcome.skipped.length} ${outcome.skipped.length === 1 ? 'Draft' : 'Drafts'}: ${names(outcome.skipped)}.`;
  }
  return text;
}
