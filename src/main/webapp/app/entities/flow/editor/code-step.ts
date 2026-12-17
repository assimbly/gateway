/**
 * A code Step is an Action whose Component is a Script language. It uses the Script that `scriptId` in its options names,
 * as a Mapper Step uses its Mapper (docs/specs/scripts.md, ADR 0008).
 */

/** The Components of a code Step. */
export const CODE_STEP_LANGUAGES: readonly string[] = ['groovy', 'jactl', 'javascript', 'python', 'xslt', 'jslt', 'datasonnet'];

// Before Scripts, a Step in these languages held its code, or a location of it, in its path; such a Step keeps running that.
const HELD_OWN_CODE: readonly string[] = ['groovy', 'xslt', 'jslt'];

const SCRIPT_ID = 'scriptId=';

/**
 * The id of the Script that a Step's options (`key=value&key=value`) name; undefined when they name none or the value is
 * not an id. Read as the backend's ScriptService.scriptId reads it: only an `&` before the next `key=` starts an option.
 */
export function scriptIdOption(options: string | null | undefined): string | undefined {
  for (const option of (options ?? '').split(/&(?=[^=&]+=)/)) {
    if (option.startsWith(SCRIPT_ID)) {
      const value = option.slice(SCRIPT_ID.length).trim();
      return /^\d{1,18}$/.test(value) ? value : undefined;
    }
  }
  return undefined;
}

interface StepFields {
  componentType?: string | null;
  uri?: string | null;
  options?: string | null;
}

/** The language of a code Step, lower case; undefined for any other Step, such as a Groovy Step that holds its own code. */
export function codeStepLanguage(kind: string | null | undefined, step: StepFields): string | undefined {
  const language = (step.componentType ?? '').toLowerCase();
  if (kind !== 'ACTION' || !CODE_STEP_LANGUAGES.includes(language)) {
    return undefined;
  }
  const holdsOwnCode = HELD_OWN_CODE.includes(language) && !!step.uri?.trim() && !scriptIdOption(step.options);
  return holdsOwnCode ? undefined : language;
}
