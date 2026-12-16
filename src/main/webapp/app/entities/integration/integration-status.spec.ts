import { IApiHandler } from 'app/entities/api/api.model';
import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { IFlow } from 'app/shared/model/flow.model';
import { integrationStatus, notConnectedTitle } from './integration-status';

const flows = (...statuses: RuntimeStatus[]): { status: RuntimeStatus; draft: boolean }[] =>
  statuses.map(status => ({ status, draft: false }));

describe('Integration status', () => {
  it('is Running when every Flow runs', () => {
    expect(integrationStatus(flows('active', 'active'))).toMatchObject({ running: 2, total: 2, label: 'Running', tone: 'started' });
  });

  it('is Stopped when no Flow runs or is paused', () => {
    expect(integrationStatus(flows('inactive', 'inactive'))).toMatchObject({ running: 0, label: 'Stopped', tone: 'default' });
  });

  it('counts the running Flows when only some run, and names the paused ones', () => {
    expect(integrationStatus(flows('active', 'active', 'active', 'inactive', 'inactive'))).toMatchObject({
      label: '3 of 5 running',
      tone: 'default',
    });
    expect(integrationStatus(flows('active', 'paused', 'inactive'))).toMatchObject({ label: '1 of 3 running, 1 paused', tone: 'default' });
  });

  it('is Paused when every Flow is paused', () => {
    expect(integrationStatus(flows('paused', 'paused'))).toMatchObject({ paused: 2, label: 'Paused', tone: 'paused' });
  });

  it('names the Flows in Error and takes their colour', () => {
    expect(integrationStatus(flows('active', 'inactiveError'))).toMatchObject({
      errors: 1,
      label: '1 of 2 running, 1 Error',
      tone: 'failed',
    });
    expect(integrationStatus(flows('inactiveError', 'inactiveError'))).toMatchObject({ label: 'Stopped, 2 Errors', tone: 'failed' });
  });

  it('counts a Draft in the total, never as running, and names the Drafts', () => {
    expect(
      integrationStatus([
        { status: 'active', draft: false },
        { status: 'active', draft: true },
      ]),
    ).toEqual({ running: 1, paused: 0, total: 2, errors: 0, drafts: 1, label: '1 of 2 running, 1 Draft', tone: 'default' });
    expect(
      integrationStatus([
        { status: 'inactive', draft: true },
        { status: 'inactive', draft: true },
      ]),
    ).toMatchObject({ label: 'Stopped, 2 Drafts', tone: 'default' });
  });

  it('says so when the Integration has no Flows yet', () => {
    expect(integrationStatus([])).toEqual({
      running: 0,
      paused: 0,
      total: 0,
      errors: 0,
      drafts: 0,
      label: 'No Flows yet',
      tone: 'default',
    });
  });

  describe('Not connected', () => {
    const handler: IApiHandler = {
      apiId: 7,
      apiName: 'Orders',
      operationId: 8,
      method: 'POST',
      fullPath: '/orders',
      runtimePath: '/api/orders',
      declaredStatuses: ['200'],
    };
    const design = (id: number, name: string, extra: Partial<IFlow> = {}): IFlow => ({ id, name, integrationId: 1, steps: [], ...extra });
    const integrationFlows = [
      { design: design(1, 'Create order'), handler },
      { design: design(2, 'Read order'), handler: { ...handler, operationId: 9 } },
      { design: design(3, 'Order report') },
      { design: design(4, 'Order route', { editorType: 'route' }) },
    ];

    it('names the Flows not joined to the others, with the Handler Flows of one API joined, and the Camel route Flows', () => {
      expect(notConnectedTitle({ id: 1 }, integrationFlows)).toBe(
        'Not joined to the other Flows: Order report. Camel route Flows are standalone: Order route.',
      );
      expect(notConnectedTitle({ id: 1 }, integrationFlows.slice(0, 3))).toBe('Not joined to the other Flows: Order report.');
      expect(notConnectedTitle({ id: 1 }, integrationFlows.slice(0, 2))).toBeUndefined();
    });

    it('never says it for the Default Integration', () => {
      expect(notConnectedTitle({ id: 1, standalone: true }, integrationFlows)).toBeUndefined();
    });
  });
});
