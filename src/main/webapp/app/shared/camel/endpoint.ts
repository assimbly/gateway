/**
 * Editing an Endpoint (`component:path?options`) the same way for every Component (ADR 0002): everything here is
 * read from the component schema the backend serves (`/flow/schema/{component}`).
 */
import { CatalogueEntry, EndpointRole, NO_MATCH, closestFirst, matchRank } from './catalogue';

/** One property of a component schema: a path part (`kind: path`) or an Option (`kind: parameter`). */
export interface OptionSchema {
  name: string;
  kind?: string;
  displayName?: string;
  description?: string;
  group?: string;
  /** Comma-separated tags, such as `consumer,scheduler`. */
  label?: string;
  type?: string;
  javaType?: string;
  enum?: readonly string[];
  defaultValue?: unknown;
  required?: boolean;
  secret?: boolean;
  /** Camel marks an Option that holds a long text, such as a SQL query or a script. */
  largeInput?: boolean;
  /** The language such a long text is written in, such as `sql`. */
  inputLanguage?: string;
}

export type OptionHeading = 'Common' | 'Advanced' | 'Security';
const HEADINGS: OptionHeading[] = ['Common', 'Advanced', 'Security'];

export type ValueField = 'switch' | 'choice' | 'number' | 'duration' | 'secret' | 'text' | 'multiline';

function tagsOf(option: OptionSchema): string[] {
  return [option.group ?? '', ...(option.label ?? '').split(',')].map(tag =>
    tag
      .replace(/\(advanced\)/, '')
      .trim()
      .toLowerCase(),
  );
}

/** Whether an Option applies to a Step of this role: consumer Options only to a Source, producer Options only to Actions and Sinks. */
export function fitsRole(option: OptionSchema, role: EndpointRole): boolean {
  const tags = tagsOf(option);
  return role === 'consumer' ? !tags.includes('producer') : !tags.includes('consumer');
}

/**
 * The heading an Option is listed under. `common` and the role's own group (`consumer` or `producer`) are Common,
 * groups about security are Security, and every other group is Advanced.
 */
export function optionHeading(option: OptionSchema): OptionHeading {
  const group = (option.group ?? '').toLowerCase();
  if (group.includes('security')) {
    return 'Security';
  }
  return group === 'common' || group === 'consumer' || group === 'producer' ? 'Common' : 'Advanced';
}

/** The Options a Step of this role can set, each with its heading, in heading order and then by display name. */
export function groupOptions<T extends OptionSchema>(properties: T[], role: EndpointRole): (T & { heading: OptionHeading })[] {
  return properties
    .filter(option => option.kind !== 'path' && fitsRole(option, role))
    .map(option => ({ ...option, heading: optionHeading(option) }))
    .sort(
      (a, b) =>
        HEADINGS.indexOf(a.heading) - HEADINGS.indexOf(b.heading) || (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name),
    );
}

/** The Option that picks the expression language of steps such as Set header and Set body. */
export const LANGUAGE_OPTION = 'language';
/** The expression languages a `language` Option offers; Simple is the default. */
export const EXPRESSION_LANGUAGES: readonly string[] = [
  'constant',
  'simple',
  'groovy',
  'xpath',
  'jsonpath',
  'header',
  'exchangeProperty',
  'javascript',
];
export const DEFAULT_LANGUAGE = 'simple';
/** The Options of such a step that hold an expression in that language, which can run over several lines. */
export const EXPRESSION_OPTIONS: readonly string[] = ['expression', 'value'];

/** The values an Option's value is chosen from: its enum, or the expression languages for a `language` Option without one. */
export function valueChoicesOf(option: Pick<OptionSchema, 'enum'> & { name?: string }): readonly string[] {
  if (option.enum?.length) {
    return option.enum;
  }
  return option.name === LANGUAGE_OPTION ? EXPRESSION_LANGUAGES : [];
}

/** The field an Option's value is entered in, from its type. An Option the schema doesn't know gets a text field. */
export function valueFieldOf(
  option: (Pick<OptionSchema, 'type' | 'enum' | 'secret' | 'largeInput' | 'inputLanguage'> & { name?: string }) | undefined,
): ValueField {
  if (option?.secret) {
    return 'secret';
  }
  if (option?.largeInput || option?.inputLanguage) {
    return 'multiline';
  }
  switch (option?.type) {
    case 'boolean':
      return 'switch';
    case 'enum':
      return 'choice';
    case 'integer':
    case 'number':
      return 'number';
    case 'duration':
      return 'duration';
    default:
      return option && valueChoicesOf(option).length ? 'choice' : 'text';
  }
}

const FIELD_LABELS: Record<ValueField, string> = {
  switch: 'On / Off',
  choice: 'Choice',
  number: 'Number',
  duration: 'Duration',
  secret: 'Secret',
  text: 'Text',
  multiline: 'Text',
};

/** What an Option's value is, in the words of its field rather than its Camel type: a `boolean` is On / Off. */
export function valueLabelOf(option: Parameters<typeof valueFieldOf>[0]): string {
  return FIELD_LABELS[valueFieldOf(option)];
}

/** An Option's default as its field shows it: On or Off for a switch. Empty when it has none. */
export function defaultLabelOf(option: Pick<OptionSchema, 'defaultValue'> | undefined): string {
  const value = option?.defaultValue;
  if (value === undefined || value === null || value === '') {
    return '';
  }
  if (typeof value === 'boolean') {
    return value ? 'On' : 'Off';
  }
  return `${value}`;
}

/** The Options a key list offers before the others are asked for: the Common ones, and the one its row already holds. */
export function commonOptions<T extends OptionSchema & { heading?: OptionHeading }>(options: T[], held: string): T[] {
  return options.filter(option => option.heading === 'Common' || option.name === held);
}

/** An Option as a search sees it: found by its display name, such as File Name, or by its key, such as `fileName`. */
function searchEntry(option: OptionSchema): CatalogueEntry {
  return { name: option.name, title: option.displayName };
}

/**
 * The Options sorted by how closely they match what is typed in a key list, as the Component list is: an exact match
 * first, then those that start with it, then those that contain it, and the shortest first within each. So `file`
 * puts File Name above File Exist and Done File Name. At equal closeness they keep their order, Common first.
 */
export function closestOptionsFirst<T extends OptionSchema>(options: T[], query: string): T[] {
  return closestFirst(
    options.map(option => ({ ...searchEntry(option), option })),
    query,
  ).map(entry => entry.option);
}

/** Whether an Option's display name or key contains what is typed in its key list. */
export function matchesOption(option: OptionSchema, query: string): boolean {
  return matchRank(searchEntry(option), query) < NO_MATCH;
}

/**
 * Whether a value can't be used for this Option: an `integer` Option takes a whole number, or a placeholder such as
 * `@{key}` or `{{key}}` that gets its number later. An empty value leaves the default.
 */
export function notAnInteger(option: Pick<OptionSchema, 'type'> | undefined, value: string | null | undefined): boolean {
  const text = `${value ?? ''}`.trim();
  if (option?.type !== 'integer' || !text || text.includes('@{') || text.includes('{{') || text.includes('${')) {
    return false;
  }
  return !/^[+-]?\d+$/.test(text);
}

/** The required Options a Step of this role needs; they are pre-added and warned about, but don't make a Draft. */
export function requiredOptions(properties: OptionSchema[], role: EndpointRole): string[] {
  return properties.filter(option => option.kind !== 'path' && option.required && fitsRole(option, role)).map(option => option.name);
}

/** A Component with at most this many Options shows them all up front; most of Assimbly's own steps have two to four. */
export const FEW_OPTIONS = 4;

/**
 * The Options a new Step starts with as empty rows: the required ones, plus every Common Option when the Component
 * has only a few Options, so a small step such as Set body shows what it needs without searching the key list.
 * The `language` Option comes first, as the expression that follows is written in it.
 */
export function suggestedOptions(properties: OptionSchema[], role: EndpointRole): string[] {
  const options = groupOptions(properties, role);
  const common = options.length <= FEW_OPTIONS ? options.filter(option => option.heading === 'Common').map(option => option.name) : [];
  const names = [...new Set([...requiredOptions(properties, role), ...common])];
  return [...names.filter(name => name === LANGUAGE_OPTION), ...names.filter(name => name !== LANGUAGE_OPTION)];
}

export interface PathPart {
  name: string;
  displayName: string;
  description?: string;
  required: boolean;
}

/** A Component's path syntax, such as `sftp:host:port/directoryName`, read into its parts. */
export interface PathRule {
  syntax: string;
  parts: PathPart[];
  /** The characters that separate the parts, such as `:` and `/`. */
  delimiters: string;
}

export function pathRule(syntax: string, properties: OptionSchema[]): PathRule {
  const rest = syntax.slice(syntax.indexOf(':') + 1);
  const byName = new Map(properties.filter(p => p.kind === 'path').map(p => [p.name, p]));
  const parts = (rest.match(/[A-Za-z0-9_]+/g) ?? []).map(name => {
    const property = byName.get(name);
    return {
      name,
      displayName: property?.displayName ?? titleOf(name),
      description: property?.description,
      required: !!property?.required,
    };
  });
  const delimiters = [...new Set(rest.replace(/[A-Za-z0-9_]+/g, ''))].join('');
  return { syntax, parts, delimiters };
}

/** A path part the schema doesn't describe, such as Set header's `headerName`, named as Camel would: Header Name. */
function titleOf(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What the Path field is called for a Component: the name of its path part when a single value fills it, such as
 * Directory Name for File or Destination Name for JMS (whose optional Destination Type can be left out); otherwise
 * Path, as a path such as SFTP's `host:port/directoryName` holds several values.
 */
export function pathLabel(parts: PathPart[]): string {
  const last = parts.at(-1);
  return last && takesOneValue(parts) ? last.displayName : 'Path';
}

/** Whether a single value fills the path: it has one part, or only its last part is required. */
function takesOneValue(parts: PathPart[]): boolean {
  return parts.length === 1 || (!!parts.at(-1)?.required && parts.filter(part => part.required).length === 1);
}

/**
 * How to write a path that takes several values, such as `host:port/directoryName` for SFTP: the syntax without the
 * Component's scheme. Empty for a path of a single value, whose field is named after that value.
 */
export function pathFormat(syntax: string, parts: PathPart[]): string {
  return parts.length > 1 && !takesOneValue(parts) ? syntax.slice(syntax.indexOf(':') + 1) : '';
}

/**
 * A full or scheme-relative URL in the path of an HTTP or HTTPS Step, such as one pasted from a browser: the address
 * without its scheme or leading slashes, and the Component that scheme names. Null when the path has neither or the
 * Step isn't HTTP(S).
 */
export function splitHttpUrl(
  componentType: string | null | undefined,
  path: string | null | undefined,
): { componentType: string; uri: string } | null {
  const type = componentType?.toLowerCase();
  const match = /^\s*(?:(https?):)?\/\/+(.*)$/i.exec(path ?? '');
  if ((type !== 'http' && type !== 'https') || !match) {
    return null;
  }
  return { componentType: (match[1] ?? type).toLowerCase(), uri: match[2].trim() };
}

/**
 * The display names of required path parts the path leaves empty. Optional parts may be left out, so the values
 * are matched to the required parts by count, as Camel does when it reads a shorter path.
 */
export function missingPathParts(rule: PathRule, path: string | null | undefined): string[] {
  const required = rule.parts.filter(part => part.required);
  const values = rule.delimiters ? (path ?? '').split(new RegExp(`[${rule.delimiters.replace(/[\\\]^-]/g, '\\$&')}]`)) : [path ?? ''];
  const filled = values.filter(value => value.trim().length > 0).length;
  return required.slice(filled).map(part => part.displayName);
}
