/** A Step whose Kamelet reads its path as a resource, so the Step can hold its script, stylesheet, template or schema. */
export interface ContentStepInfo {
  /** The Step's componentType. */
  readonly value: string;
  /** What its content is called, such as Stylesheet. */
  readonly label: string;
  /** The CodeMirror mode the content is shown in. */
  readonly mode: string;
  /** Whether a location such as file: or https: works too; the Groovy sandbox only looks up ref:. */
  readonly takesLocation: boolean;
}

// The backend keeps the same list as ExportXML.CONTENT_STEPS.
export const CONTENT_STEPS: readonly ContentStepInfo[] = [
  { value: 'groovy', label: 'Script', mode: 'text/x-groovy', takesLocation: false },
  { value: 'xslt', label: 'Stylesheet', mode: 'application/xml', takesLocation: true },
  { value: 'jolt', label: 'Specification', mode: 'application/json', takesLocation: true },
  { value: 'jslt', label: 'Stylesheet', mode: 'text', takesLocation: true },
  { value: 'jsonata', label: 'Expression', mode: 'javascript', takesLocation: true },
  { value: 'velocity', label: 'Template', mode: 'text', takesLocation: true },
  { value: 'mustache', label: 'Template', mode: 'text', takesLocation: true },
  { value: 'schematron', label: 'Schema', mode: 'application/xml', takesLocation: true },
  { value: 'xmlvalidator', label: 'Schema', mode: 'application/xml', takesLocation: true },
  { value: 'jsonvalidator', label: 'Schema', mode: 'application/json', takesLocation: true },
];

const LOCATION_PREFIXES: readonly string[] = ['ref:', 'bean:', 'classpath:', 'file:', 'http:', 'https:'];

/** The content Step a component is; undefined for any other component. */
export function contentStep(componentType: string | null | undefined): ContentStepInfo | undefined {
  const value = (componentType ?? '').toLowerCase();
  return CONTENT_STEPS.find(info => info.value === value);
}

/** Whether a content Step's path says where its content is; anything else is the content itself. */
export function isContentLocation(path: string | null | undefined): boolean {
  const text = (path ?? '').trimStart().toLowerCase();
  return LOCATION_PREFIXES.some(prefix => text.startsWith(prefix));
}
