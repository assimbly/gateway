import { IconProp } from '@fortawesome/fontawesome-svg-core';

import { RuntimeStatus } from 'app/entities/flow/flow-status';

/** What can be done to an Integration: the same to each of its Flows, one Flow at a time. */
export type IntegrationAction = 'start' | 'stop' | 'pause' | 'resume' | 'restart';

type FlowLike = { status: RuntimeStatus; draft: boolean };

/** The one action a tile offers beside its menu; Start is blocked, with the reason, while no Flow can be started. */
export function mainAction(flows: FlowLike[]): { action: 'start' | 'stop' | 'resume'; blocked?: string } {
  const startable = flows.filter(flow => !flow.draft);
  if (!startable.length) {
    return {
      action: 'start',
      blocked: flows.length ? 'Every Flow is a Draft: finish one to start it.' : 'This Integration has no Flows yet.',
    };
  }
  if (startable.every(flow => flow.status === 'active')) {
    return { action: 'stop' };
  }
  if (startable.some(flow => flow.status === 'paused') && !startable.some(flow => isStopped(flow.status))) {
    return { action: 'resume' };
  }
  return { action: 'start' };
}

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
 * The calls an action makes, Flow by Flow, and the Drafts it leaves out; `flows` are in the order to start them. Start
 * also resumes the paused Flows, so the Integration ends up running. Stop and Pause go through the Flows from the last;
 * a running Draft can still be stopped or paused, but it is never started, resumed or restarted.
 */
export function actionPlan<F extends FlowLike>(
  action: IntegrationAction,
  flows: F[],
): { steps: { flow: F; call: IntegrationAction }[]; skipped: F[] } {
  const steps: { flow: F; call: IntegrationAction }[] = [];
  const skipped: F[] = [];
  const ordered = action === 'stop' || action === 'pause' ? [...flows].reverse() : flows;
  for (const flow of ordered) {
    const call = callFor(action, flow.status);
    if (call && flow.draft && action !== 'stop' && action !== 'pause') {
      skipped.push(flow);
    } else if (call) {
      steps.push({ flow, call });
    }
  }
  return { steps, skipped };
}

function callFor(action: IntegrationAction, status: RuntimeStatus): IntegrationAction | undefined {
  switch (action) {
    case 'start':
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

/** The status line of a tile while its action runs, such as `Starting… 3 of 7`. */
export function progressLabel(action: IntegrationAction, done: number, total: number): string {
  return `${WORDS[action].doing}… ${done} of ${total}`;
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
