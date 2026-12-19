import { parseOptions } from 'app/entities/flow/editor/step-form';

import { CatalogStepType, STEP_TYPE_LABELS } from './step-catalog';

/** A Step as one use of its Component, with its Flow and Integration: an answer of `GET /api/steps/uses`. */
export interface IStepUse {
  id: number;
  name?: string | null;
  /** The Step type's enum name, such as `SOURCE` or `ERROR`. */
  stepType?: string | null;
  component?: string | null;
  uri?: string | null;
  /** As the Step stores them: `key=value&key2=value2`. */
  options?: string | null;
  flowId: number;
  flowName?: string | null;
  integrationId?: number | null;
  integrationName?: string | null;
}

/** An Option key or value in use, with the number of Steps that hold it. */
export interface UseCount {
  text: string;
  count: number;
}

const SECRET_ENDINGS = ['password', 'secret', 'token', 'key'];

/** The Options a Step holds, by key, read as the Flow editor reads them, so `%26` is an `&` of the value. */
export function optionsOf(use: Pick<IStepUse, 'options'>): Map<string, string> {
  const held = new Map<string, string>();
  if (use.options) {
    for (const option of parseOptions(use.options)) {
      if (option.key) {
        held.set(option.key, option.value ?? '');
      }
    }
  }
  return held;
}

/** A Step matches when it holds exactly that key and, when a value is asked for, exactly that value. Keys are case-sensitive, as Camel's are. */
export function holdsOption(use: Pick<IStepUse, 'options'>, key: string, value?: string): boolean {
  const options = optionsOf(use);
  return options.has(key) && (!value || options.get(key) === value);
}

/** The Option keys the Steps hold, most used first. */
export function optionKeyCounts(uses: Pick<IStepUse, 'options'>[]): UseCount[] {
  return counted(uses.flatMap(use => [...optionsOf(use).keys()]));
}

/** The values the Steps give the key, most used first; an empty value is no help as a suggestion. */
export function optionValueCounts(uses: Pick<IStepUse, 'options'>[], key: string): UseCount[] {
  return counted(uses.map(use => optionsOf(use).get(key) ?? '').filter(value => value !== ''));
}

function counted(texts: string[]): UseCount[] {
  const counts = new Map<string, number>();
  texts.forEach(text => counts.set(text, (counts.get(text) ?? 0) + 1));
  return [...counts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}

/** For a key the schema doesn't describe: a name that ends like `password`, `apiKey` or `accessToken` may hold a secret. */
export function looksSecret(key: string): boolean {
  const name = key.toLowerCase();
  return SECRET_ENDINGS.some(ending => name.endsWith(ending));
}

/** The Steps and distinct Flows that use each Component. */
export function useCounts(uses: IStepUse[]): Map<string, { steps: number; flows: number }> {
  const flowsOf = new Map<string, Set<number>>();
  const steps = new Map<string, number>();
  for (const use of uses) {
    if (use.component) {
      steps.set(use.component, (steps.get(use.component) ?? 0) + 1);
      flowsOf.set(use.component, (flowsOf.get(use.component) ?? new Set<number>()).add(use.flowId));
    }
  }
  return new Map([...steps].map(([component, count]) => [component, { steps: count, flows: flowsOf.get(component)!.size }]));
}

export function usedByText({ steps, flows }: { steps: number; flows: number }): string {
  return `Used by ${steps} ${steps === 1 ? 'Step' : 'Steps'} in ${flows} ${flows === 1 ? 'Flow' : 'Flows'}`;
}

/** As the badges name a Step type; a type without a badge, such as `ERROR`, reads `Error`. */
export function stepTypeLabel(stepType: string | null | undefined): string {
  const type = (stepType ?? '').toLowerCase();
  return STEP_TYPE_LABELS[type as CatalogStepType] ?? type.charAt(0).toUpperCase() + type.slice(1);
}
