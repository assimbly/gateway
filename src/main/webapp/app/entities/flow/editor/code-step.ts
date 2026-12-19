/**
 * A code Step is an Action whose Component is a Script language. It uses the Script that `scriptId` in its options names,
 * as a Mapper Step uses its Mapper (docs/specs/scripts.md, ADR 0008).
 */

import { IScript } from 'app/entities/script/script.model';
import { StepType } from 'app/shared/model/step.model';

import { isContentLocation } from './script-flow';

/** The Components of a code Step. */
export const CODE_STEP_LANGUAGES: readonly string[] = ['groovy', 'jactl', 'javascript', 'python', 'xslt', 'jslt', 'jolt', 'datasonnet'];

// Before Scripts, a Step in these languages held its code, or a location of it, in its path; such a Step keeps running that.
const HELD_OWN_CODE: readonly string[] = ['groovy', 'xslt', 'jslt', 'jolt'];

// A Step of the old type SCRIPT, as a Script Flow had them, holds its code in its path in any of these languages.
const SCRIPT_STEP_LANGUAGES: readonly string[] = [...CODE_STEP_LANGUAGES, 'simple'];

const SCRIPT_ID = 'scriptId=';

/** What a Step that uses a Script holds: the Script's name in its path and its id as its only option. */
export interface ScriptStepSelection {
  uri: string;
  options: string;
}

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

/**
 * The language of a code Step, lower case; undefined for any other Step, such as a Groovy Step that holds its own code.
 * A Set body Step with a Script runs it as Simple; without one it is a Set body Step of its own.
 */
export function codeStepLanguage(kind: string | null | undefined, step: StepFields): string | undefined {
  const language = (step.componentType ?? '').toLowerCase();
  if (kind === 'ACTION' && language === 'setbody') {
    return scriptIdOption(step.options) ? 'simple' : undefined;
  }
  if (kind !== 'ACTION' || !CODE_STEP_LANGUAGES.includes(language)) {
    return undefined;
  }
  const holdsCodeOrLocation = HELD_OWN_CODE.includes(language) && !!step.uri?.trim() && !scriptIdOption(step.options);
  return holdsCodeOrLocation ? undefined : language;
}

/**
 * The language of a Step that still holds its code itself, lower case, from before Scripts: it runs that code until it is
 * moved to a Script. Undefined for any other Step, such as one whose path is a location (`file:`, `https:`, …).
 * A Step of the old type `SCRIPT` always does, in any Script language, `simple` included: it can only be moved.
 */
export function ownCodeLanguage(kind: string | null | undefined, step: StepFields): string | undefined {
  const language = (step.componentType ?? '').toLowerCase();
  if (kind === StepType.SCRIPT) {
    return SCRIPT_STEP_LANGUAGES.includes(language) ? language : undefined;
  }
  const holdsCode =
    kind === 'ACTION' &&
    HELD_OWN_CODE.includes(language) &&
    !!step.uri?.trim() &&
    !isContentLocation(step.uri) &&
    !scriptIdOption(step.options);
  return holdsCode ? language : undefined;
}

/** The Component of the code Step that runs a Script of this language: a Simple Script runs in a Set body Step. */
export function codeStepComponent(language: string): string {
  return language === 'simple' ? 'setbody' : language;
}

/** The Scripts of a language, by name. */
export function scriptsOfLanguage(scripts: readonly IScript[], language: string | null | undefined): IScript[] {
  const wanted = language?.toLowerCase();
  return scripts.filter(script => script.language?.toLowerCase() === wanted).sort((a, b) => a.name.localeCompare(b.name));
}

/** This name, numbered when a Script of any language has it already: Script names are unique whatever the case. */
export function uniqueScriptName(base: string, scripts: readonly IScript[]): string {
  const taken = new Set(scripts.map(script => script.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base} ${n}`;
  }
  return name;
}

/** What a Step that uses this Script holds, as a Mapper Step refers to its Mapper. */
export function scriptSelection(script: IScript): ScriptStepSelection {
  return { uri: script.name, options: `scriptId=${script.id}` };
}
