import { IScript } from './script.model';

// The Script pages read every language fact from here. The definitions still live in the Flow editor, which uses them
// too, until its Script Flow editor is removed.
export {
  DEFAULT_SCRIPT_LANGUAGE,
  SCRIPT_LANGUAGES,
  isStarterScript,
  scriptEditorMode,
  scriptHint,
  scriptLanguageLabel,
  starterScript,
} from 'app/entities/flow/editor/script-flow';
export type { ScriptLanguageInfo, ScriptTrial } from 'app/entities/flow/editor/script-flow';

/** The file extension per language; each one but Simple's is one that Import recognises as that language again. */
const FILE_EXTENSIONS: Readonly<Record<string, string>> = {
  datasonnet: '.ds',
  groovy: '.groovy',
  jactl: '.jactl',
  javascript: '.js',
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
