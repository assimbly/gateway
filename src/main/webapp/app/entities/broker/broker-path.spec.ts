import { firstValueFrom } from 'rxjs';

import { brokerPart } from './broker-path';

describe('Broker path', () => {
  const menu = (current?: string) =>
    firstValueFrom(brokerPart(current).children!.read()).then(items => items.map(({ label, link, current }) => [label, link, current]));

  it('leads up to the Broker, with a menu named for what it lists', () => {
    const part = brokerPart();

    expect([part.label, part.link]).toEqual(['Broker', '/broker']);
    expect(part.children!.label).toBe('Queues and Topics');
  });

  it('lists Queues and Topics, marking the one given', async () => {
    expect(await menu('topic')).toEqual([
      ['Queues', '/queue', false],
      ['Topics', '/topic', true],
    ]);
    expect(await menu('queue')).toEqual([
      ['Queues', '/queue', true],
      ['Topics', '/topic', false],
    ]);
    expect((await menu()).map(([, , current]) => current)).toEqual([false, false]);
  });
});
