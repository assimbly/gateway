import { IApiHandler } from 'app/entities/api/api.model';
import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { IFlow } from 'app/shared/model/flow.model';
import { IIntegration } from 'app/shared/model/integration.model';
import { StatusControlsTone } from 'app/shared/table';
import { FlowNode, loadIntegrationGraph, looseFlows, nameOf } from './integration-graph';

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

/**
 * Advisory note for a tile when some Flows are not joined to the others by internal Channels; unset when there are
 * none, and always for the Default Integration.
 */
export function notConnectedTitle(integration: IIntegration, flows: { design: IFlow; handler?: IApiHandler }[]): string | undefined {
  if (integration.standalone) {
    return undefined;
  }
  const handlers = Object.fromEntries(flows.flatMap(({ design, handler }) => (handler ? [[design.id!, handler]] : [])));
  const graph = loadIntegrationGraph(
    integration.id!,
    flows.map(flow => flow.design),
    handlers,
  );
  const namesOf = (nodes: FlowNode[]): string => nodes.map(node => nameOf(node.flow)).join(', ');
  const loose = looseFlows(graph);
  return loose.length ? `Not joined to the other Flows: ${namesOf(loose)}.` : undefined;
}
