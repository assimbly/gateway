import { holdsOption, looksSecret, optionKeyCounts, optionValueCounts, useCounts, usedByText } from './step-uses';

describe('Steps → which Steps hold an Option', () => {
  const step = (options: string | null): { options: string | null } => ({ options });

  it('matches a Step that holds the key, whatever its value, when no value is asked', () => {
    expect(holdsOption(step('autoCreate=true&fileName=a.txt'), 'autoCreate')).toBe(true);
    expect(holdsOption(step('autoCreate=false'), 'autoCreate')).toBe(true);
    expect(holdsOption(step('fileName=a.txt'), 'autoCreate')).toBe(false);
  });

  it('matches the key and exactly the value when a value is asked', () => {
    expect(holdsOption(step('fileName=a.txt&autoCreate=true'), 'autoCreate', 'true')).toBe(true);
    expect(holdsOption(step('autoCreate=false'), 'autoCreate', 'true')).toBe(false);
  });

  it('does not take autoCreate=true2 for autoCreate=true', () => {
    expect(holdsOption(step('autoCreate=true2'), 'autoCreate', 'true')).toBe(false);
  });

  it('does not take another key that starts the same, and compares keys case-sensitively', () => {
    expect(holdsOption(step('autoCreateX=true'), 'autoCreate')).toBe(false);
    expect(holdsOption(step('autocreate=true'), 'autoCreate')).toBe(false);
  });

  it("reads a value's encoded & and its own =, as the Flow editor does", () => {
    const options = step('query=a%26b=c&delay=5');
    expect(holdsOption(options, 'query', 'a&b=c')).toBe(true);
    expect(holdsOption(options, 'query', 'a%26b=c')).toBe(false);
    expect(holdsOption(options, 'delay', '5')).toBe(true);
  });

  it('matches nothing on a Step without Options', () => {
    expect(holdsOption(step(null), 'autoCreate')).toBe(false);
    expect(holdsOption(step(''), 'autoCreate')).toBe(false);
  });

  it('counts the keys and the values in use, most used first', () => {
    const steps = [step('autoCreate=true&delay=5'), step('autoCreate=false'), step('autoCreate=true'), step(null)];
    expect(optionKeyCounts(steps)).toEqual([
      { text: 'autoCreate', count: 3 },
      { text: 'delay', count: 1 },
    ]);
    expect(optionValueCounts(steps, 'autoCreate')).toEqual([
      { text: 'true', count: 2 },
      { text: 'false', count: 1 },
    ]);
  });

  it('takes a name that ends like a password, a secret, a token or a key for a secret', () => {
    for (const key of ['password', 'secretKey', 'accessToken', 'apiKey', 'privateKey', 'clientSecret', 'PASSWORD']) {
      expect(looksSecret(key)).toBe(true);
    }
    for (const key of ['autoCreate', 'fileName', 'keyStoreType']) {
      expect(looksSecret(key)).toBe(false);
    }
  });

  it('counts the Steps and the distinct Flows per Component, with singular forms', () => {
    const counts = useCounts([
      { id: 1, flowId: 10, component: 'file' },
      { id: 2, flowId: 10, component: 'file' },
      { id: 3, flowId: 11, component: 'log' },
    ]);
    expect(usedByText(counts.get('file')!)).toBe('Used by 2 Steps in 1 Flow');
    expect(usedByText(counts.get('log')!)).toBe('Used by 1 Step in 1 Flow');
    expect(counts.has('kafka')).toBe(false);
  });
});
