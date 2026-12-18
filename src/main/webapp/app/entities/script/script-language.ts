import { contentStep } from 'app/entities/flow/editor/script-flow';

import { IScript } from './script.model';

/** A language a Script can be written in, with a small working example and how a script reads the message. */
export interface ScriptLanguageInfo {
  /** The Step's componentType, as the runtime knows it. */
  readonly value: string;
  readonly label: string;
  /** A first script for a new Script. Except for JOLT, JSLT and XSLT, it also runs on a plain-text body or none. */
  readonly starter: string;
  readonly hint: string;
}

const BODY_AND_HEADERS = 'The result becomes the new message body. Read the message with body and headers.';

/** The languages the Script editor offers, by name. */
export const SCRIPT_LANGUAGES: readonly ScriptLanguageInfo[] = [
  {
    value: 'datasonnet',
    label: 'DataSonnet',
    starter: '{\n  message: "Hello world"\n}',
    hint: "The result becomes the new message body. Read the body with payload and a header with cml.header('name').",
  },
  // A plain String: a "${...}" GString would end up in the body as a GStringImpl.
  { value: 'groovy', label: 'Groovy', starter: "'Hello ' + (body ?: 'world')", hint: BODY_AND_HEADERS },
  { value: 'jactl', label: 'Jactl', starter: `"Hello \${body ?: 'world'}"`, hint: BODY_AND_HEADERS },
  { value: 'javascript', label: 'JavaScript', starter: "'Hello ' + (body || 'world')", hint: BODY_AND_HEADERS },
  {
    value: 'jolt',
    label: 'JOLT',
    starter: '[\n  {\n    "operation": "shift",\n    "spec": {\n      "name": "customer.name"\n    }\n  }\n]',
    hint: 'Transforms the JSON body with this list of operations, such as shift and default; the resulting JSON becomes the new message body. Give the Source a JSON body, or put a script before it that makes one.',
  },
  {
    value: 'jslt',
    label: 'JSLT',
    starter: '{\n  "message": "Hello world"\n}',
    hint: 'Transforms the JSON body into the result: . is the incoming JSON and .name one of its fields. Give the Source a JSON body, or put a script before it that makes one.',
  },
  { value: 'python', label: 'Python', starter: `f"Hello {body or 'world'}"`, hint: BODY_AND_HEADERS },
  {
    value: 'simple',
    label: 'Simple',
    starter: 'Hello world at ${date:now:HH:mm:ss}',
    hint: 'The result becomes the new message body. Read the message with ${body} and ${header.name}.',
  },
  {
    value: 'xslt',
    label: 'XSLT',
    starter: [
      '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">',
      '  <xsl:template match="/">',
      '    <message>Hello world</message>',
      '  </xsl:template>',
      '</xsl:stylesheet>',
    ].join('\n'),
    hint: 'Transforms the XML body with this stylesheet; its output becomes the new message body. Give the Source an XML body, or put a script before it that makes one.',
  },
];

export const DEFAULT_SCRIPT_LANGUAGE: string = 'groovy';

function languageOf(language: string | null | undefined): ScriptLanguageInfo | undefined {
  const value = (language ?? '').toLowerCase();
  return SCRIPT_LANGUAGES.find(info => info.value === value);
}

/** The language's name, as the editor shows it; an unknown language by its value. */
export function scriptLanguageLabel(language: string | null | undefined): string {
  return languageOf(language)?.label ?? language ?? '';
}

/** The CodeMirror mode a script in this language is shown in. */
export function scriptEditorMode(language: string | null | undefined): string {
  switch ((language ?? '').toLowerCase()) {
    case 'javascript':
    case 'datasonnet':
      return 'javascript';
    case 'groovy':
    case 'jactl':
      return 'text/x-groovy';
    case 'java':
      return 'text/x-java';
    case 'python':
      return 'text/x-python';
    case 'xslt':
      return 'application/xml';
    default:
      return contentStep(language)?.mode ?? 'text';
  }
}

/** The example a new Script in this language starts with; empty for an unknown language. */
export function starterScript(language: string | null | undefined): string {
  return languageOf(language)?.starter ?? '';
}

/** How a script in this language reads the message and what becomes of its result. */
export function scriptHint(language: string | null | undefined): string {
  return languageOf(language)?.hint ?? '';
}

/** Whether a script is still empty or one of the starters, so choosing another language may replace it. */
export function isStarterScript(script: string | null | undefined): boolean {
  const text = (script ?? '').trim();
  return text === '' || SCRIPT_LANGUAGES.some(info => info.starter === text);
}

/** What running a script once on a sample message gave: the new body, or the error the runtime reported. */
export interface ScriptTrial {
  readonly ok: boolean;
  /** The new body, when the script ran; null when it left none. */
  readonly body?: string | null;
  /** What went wrong, when it did not run. */
  readonly error?: string;
}

/** The runtime's request to run a script once. An empty sample body sends none. */
export function scriptTrialRequest(language: string, script: string, sampleBody: string): unknown {
  return {
    exchange: { headers: {}, properties: {}, body: sampleBody === '' ? null : sampleBody },
    script: { language, script },
  };
}

/** The runtime answers a script that ran with its exchange and the new body as `result`. */
export function scriptTrialResult(response: string | null): ScriptTrial {
  const answer = parseJson(response) as { result?: string | null } | null;
  return answer && typeof answer === 'object'
    ? { ok: true, body: answer.result ?? null }
    : { ok: false, error: 'The runtime gave no result.' };
}

/** The runtime answers a broken script with 400 and `{ message }`; anything else is about reaching it. */
export function scriptTrialError(error: { status: number; statusText?: string; error?: unknown }): ScriptTrial {
  if (error.status === 400) {
    const answer = parseJson(typeof error.error === 'string' ? error.error : null) as { message?: string } | null;
    const message = answer?.message ?? (typeof error.error === 'string' ? error.error : '');
    return { ok: false, error: message.trim() || 'The script failed without a message.' };
  }
  if (error.status === 0) {
    return { ok: false, error: "The runtime can't be reached." };
  }
  if (error.status === 401 || error.status === 403) {
    return { ok: false, error: 'Log in again to try the script.' };
  }
  return { ok: false, error: `The runtime couldn't run the script (${error.status}${error.statusText ? ' ' + error.statusText : ''}).` };
}

function parseJson(text: string | null): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/**
 * The file extension per language; each one but Simple's and JOLT's is one that Import recognises as that language
 * again. Any JSON file could be JOLT, so Import leaves that language to the user.
 */
const FILE_EXTENSIONS: Readonly<Record<string, string>> = {
  datasonnet: '.ds',
  groovy: '.groovy',
  jactl: '.jactl',
  javascript: '.js',
  jolt: '.json',
  jslt: '.jslt',
  python: '.py',
  simple: '.txt',
  xslt: '.xsl',
};

/** The extension of a file holding a script in this language, with its dot; `.txt` for an unknown language. */
export function scriptFileExtension(language: string | null | undefined): string {
  return FILE_EXTENSIONS[(language ?? '').toLowerCase()] ?? '.txt';
}

/** The name a Script's code is exported under: its name, safe for any file system, and the language's extension. */
export function scriptFileName(script: Pick<IScript, 'name' | 'language'>): string {
  const safeName = (script.name ?? '').replace(/[^A-Za-z0-9._-]+/g, '-') || 'script';
  return `${safeName}${scriptFileExtension(script.language)}`;
}
