import { RuntimeStatus } from 'app/entities/flow/flow-status';
import { integrationStatus } from './integration-status';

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
});
