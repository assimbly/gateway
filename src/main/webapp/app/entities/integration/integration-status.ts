import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { StatusControlsTone } from 'app/shared/table';

/** An Integration's status: a summary of its Flows' Flow statuses. An Integration has no status of its own. */
export interface IntegrationStatus {
  running: number;
  paused: number;
  total: number;
  errors: number;
  drafts: number;
  label: string;
  tone: StatusControlsTone;
}

/** A Draft counts in the total but is never counted as running or paused: it can't be started until it is finished. */
export function integrationStatus(flows: { status: RuntimeStatus | undefined; draft: boolean }[]): IntegrationStatus {
  const total = flows.length;
  const running = flows.filter(f => !f.draft && f.status === 'active').length;
  const paused = flows.filter(f => !f.draft && f.status === 'paused').length;
  const errors = flows.filter(f => f.status === 'inactiveError').length;
  const drafts = flows.filter(f => f.draft).length;
  if (!total) {
    return { running, paused, total, errors, drafts, label: 'No Flows yet', tone: 'default' };
  }
  const parts: string[] = [];
  let tone: StatusControlsTone = 'default';
  if (running === total) {
    parts.push('Running');
    tone = 'started';
  } else if (paused === total) {
    parts.push('Paused');
    tone = 'paused';
  } else if (!running && !paused) {
    parts.push('Stopped');
  } else {
    parts.push(`${running} of ${total} running`);
    if (paused) {
      parts.push(`${paused} paused`);
    }
  }
  if (errors) {
    parts.push(`${errors} ${errors === 1 ? 'Error' : 'Errors'}`);
    tone = 'failed';
  }
  if (drafts) {
    parts.push(`${drafts} ${drafts === 1 ? 'Draft' : 'Drafts'}`);
  }
  return { running, paused, total, errors, drafts, label: parts.join(', '), tone };
}
