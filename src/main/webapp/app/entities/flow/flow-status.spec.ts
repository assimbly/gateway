import { IStep } from 'app/shared/model/step.model';

import {
  countLabel,
  failureOfError,
  failureProblems,
  firstRouteStepOf,
  flowFailureOf,
  flowTypeIcon,
  flowTypeLabel,
  hasRun,
  flowStatusView,
  polledStatus,
  routeSourceOf,
  runtimeStatusOf,
  sourceStepOf,
  testMessageBlocked,
} from './flow-status';

describe('Flows list row status', () => {
  it.each([
    ['active', 'Running', 'started', ['pause', 'stop', 'restart'], []],
    ['paused', 'Paused', 'paused', ['resume', 'stop', 'restart'], []],
    ['inactive', 'Stopped', 'default', ['start', 'pause', 'stop'], ['pause', 'stop']],
    ['inactiveError', 'Error', 'failed', ['start', 'pause', 'stop'], ['pause', 'stop']],
  ] as const)('shows a %s Flow as %s with the controls that fit it', (status, label, tone, controls, disabled) => {
    expect(flowStatusView(status, false)).toEqual({ label, tone, draft: false, controls, disabled });
  });

  it.each(['inactive', 'inactiveError'] as const)('marks a %s Draft, which it can not start', status => {
    expect(flowStatusView(status, true)).toMatchObject({
      draft: true,
      controls: ['start', 'pause', 'stop'],
      disabled: ['start', 'pause', 'stop'],
    });
  });

  it.each([
    ['inactive', 'started', 'started'],
    ['active', 'stopped', 'stopped'],
    ['active', 'suspended', 'suspended'],
    ['active', 'unconfigured', 'unconfigured'],
    ['active', 'started', null],
    ['inactive', 'unconfigured', null],
  ] as const)('a row showing %s that reads %s again takes %s', (shown, reported, taken) => {
    expect(polledStatus(shown, reported)).toBe(taken);
  });

  it('keeps an Error while the runtime only says the Flow is not running, and drops it once the Flow runs', () => {
    expect(polledStatus('inactiveError', 'stopped')).toBeNull();
    expect(polledStatus('inactiveError', 'unconfigured')).toBeNull();
    expect(polledStatus('inactiveError', 'started')).toBe('started');
  });

  it('lets a Draft that is still running be stopped', () => {
    expect(flowStatusView('active', true)).toMatchObject({
      label: 'Running',
      draft: true,
      controls: ['pause', 'stop', 'restart'],
      disabled: [],
    });
  });

  it('shows — for a Flow that never ran, and the count, 0 included, once it has', () => {
    expect(countLabel(undefined, false)).toBe('—');
    expect(countLabel(undefined, true)).toBe('0');
    expect(countLabel(0, true)).toBe('0');
    expect(countLabel(42, true)).toBe('42');
  });

  it.each([
    ['unconfigured', false],
    ['', false],
    ['started', true],
    ['stopped', true],
    ['error', true],
  ])('counts a Flow whose runtime status is "%s" as having run: %s', (runtimeStatus, ran) => {
    expect(hasRun(runtimeStatus)).toBe(ran);
  });

  it.each([
    ['started', 'active'],
    ['resumed', 'active'],
    ['restarted', 'active'],
    ['suspended', 'paused'],
    ['paused', 'paused'],
    ['stopped', 'inactive'],
    ['unconfigured', 'inactive'],
    ['error', 'inactiveError'],
    ['failed', 'inactiveError'],
  ])('reads the runtime status "%s" as %s', (reported, status) => {
    expect(runtimeStatusOf(reported)).toBe(status);
  });

  it('lets a test message go to the Source of a running Flow', () => {
    expect(testMessageBlocked('active', { name: 'file', title: 'File', consumerOnly: false })).toBeNull();
  });

  it.each(['inactive', 'paused', 'inactiveError'] as const)('blocks a test message while the Flow is %s', status => {
    expect(testMessageBlocked(status, { name: 'file', title: 'File', consumerOnly: false })).toBe(
      'Start the Flow to send a message to it.',
    );
  });

  it('blocks a test message to a Flow without a Source', () => {
    expect(testMessageBlocked('active', null)).toBe('This Flow has no Source to send a message to.');
  });

  it('finds the Source among the Steps, also as the older FROM Step', () => {
    expect(sourceStepOf([{ stepType: 'SINK' }, { stepType: 'SOURCE', componentType: 'file' }] as IStep[])?.componentType).toBe('file');
    expect(sourceStepOf([{ stepType: 'FROM', componentType: 'sftp' }] as IStep[])?.componentType).toBe('sftp');
    expect(sourceStepOf([{ stepType: 'ROUTE' }] as IStep[])).toBeUndefined();
  });

  it('takes the first Route of a Route Flow in place of its Source, not its Error handler', () => {
    const steps = [
      { stepType: 'ERROR', id: 1 },
      { stepType: 'ROUTE', id: 2 },
      { stepType: 'ROUTE', id: 3 },
    ] as IStep[];
    expect(firstRouteStepOf(steps)?.id).toBe(2);
    expect(firstRouteStepOf([{ stepType: 'SOURCE' }] as IStep[])).toBeUndefined();
  });

  it.each([
    ['<route>\n  <from uri="sjms:NamesIn"/>\n  <to uri="direct:split"/>\n</route>', { componentType: 'sjms', uri: 'NamesIn', options: '' }],
    [
      "<route><from id='in' uri='file://C:/messages/in?noop=true&amp;delay=500'/></route>",
      { componentType: 'file', uri: 'C:/messages/in', options: 'noop=true&delay=500' },
    ],
    ['<route><from\n    uri="timer:tick?period=1000"/></route>', { componentType: 'timer', uri: 'tick', options: 'period=1000' }],
  ])('reads where the route %j reads from', (xml, source) => {
    expect(routeSourceOf(xml)).toEqual(source);
  });

  it.each([undefined, '', '<route><to uri="sjms:Out"/></route>', 'not xml'])('reads no Source from %j', xml => {
    expect(routeSourceOf(xml)).toBeUndefined();
  });

  it('blocks a test message to a Source whose Component only receives, such as a Scheduler', () => {
    expect(testMessageBlocked('active', { name: 'scheduler', title: 'Scheduler', consumerOnly: true })).toBe(
      "A message can't be sent to a Scheduler Source.",
    );
  });

  it.each([
    ['visual', 'Visual'],
    [undefined, 'Visual'],
    ['unknown', 'Visual'],
    ['mapper', 'Mapper'],
    ['script', 'Script'],
    ['route', 'Camel route'],
    ['api', 'API'],
  ])('names the editor type %s %s', (editorType, label) => {
    expect(flowTypeLabel(editorType)).toBe(label);
  });

  it.each([
    ['visual', 'sitemap'],
    [undefined, 'sitemap'],
    ['unknown', 'sitemap'],
    ['mapper', 'wand-magic-sparkles'],
    ['script', 'file-alt'],
    ['route', 'code'],
    ['api', 'plug'],
  ])('shows the editor type %s with the icon %s', (editorType, icon) => {
    expect(flowTypeIcon(editorType)).toBe(icon);
  });

  describe('a failed start', () => {
    const answer = JSON.stringify({
      flow: {
        installed: { total: 3, success: 2, failed: 1 },
        event: 'start',
        message: 'Start flow failed',
        steps: [
          { id: '1', type: 'error', uri: 'log:Hello/3404?level=ERROR&showAll=true', status: 'success' },
          { id: '2', type: 'routeTemplate', uri: 'file://C:\messages\in', status: 'error', message: 'Multiple consumers', trace: 'at ...' },
        ],
        status: 'failed',
      },
    });

    it('says how many Steps failed, and which, without the stack trace', () => {
      expect(flowFailureOf(answer)).toEqual({
        summary: '1 of 3 Steps failed to start.',
        steps: [{ id: '2', uri: 'file://C:\messages\in', message: 'Multiple consumers' }],
      });
    });

    it('marks the Step that failed to start on the canvas, by its saved id', () => {
      const steps = [{ key: 'step-1', id: 1 }, { key: 'new-3', id: 2 }, { key: 'new-4' }];

      expect(failureProblems(steps, flowFailureOf(answer))).toEqual([{ stepKey: 'new-3', message: 'Failed to start: Multiple consumers' }]);
      expect(failureProblems(steps, null)).toEqual([]);
    });

    it('is no failure when the Flow started', () => {
      expect(flowFailureOf(JSON.stringify({ flow: { event: 'started', status: 'started' } }))).toBeNull();
    });

    it("uses the runtime's message when it doesn't count the Steps", () => {
      expect(flowFailureOf({ flow: { status: 'failed', message: 'Start flow failed' } })).toEqual({
        summary: 'Start flow failed',
        steps: [],
      });
    });

    it('takes an answer that is not JSON as the message', () => {
      expect(failureOfError('Gateway timeout')).toEqual({ summary: 'Gateway timeout', steps: [] });
    });

    it('still reports a failure when the answer says nothing', () => {
      expect(failureOfError(undefined)).toEqual({ summary: 'The Flow could not be started.', steps: [] });
    });
  });
});
