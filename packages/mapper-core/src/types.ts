export type SchemaNodeType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'any';

export type SchemaNodeKind = 'element' | 'attribute' | 'field';

export type SupportedMimeType = 'application/json' | 'application/xml' | 'application/csv' | 'application/x-yaml' | (string & {});

export type SchemaInputFormat = 'sample-json' | 'json-schema' | 'sample-xml' | 'xsd' | 'csv-headers' | 'sample-yaml';

/**
 * Unified tree representation for JSON, JSON Schema, XML, XSD, CSV, and YAML.
 * BadgerFish syntax (`$`, `@xmlns`) is intentionally absent from this model.
 */
export interface SchemaNode {
  id: string;
  name: string;
  /** Canonical slash-delimited path, e.g. "Order/Customer/@id" or "Order/Items[]/Sku". */
  path: string;
  type: SchemaNodeType;
  /** Distinguishes XML attributes from elements and JSON/CSV/YAML fields. */
  kind: SchemaNodeKind;
  /** Namespace URI for XML elements or attributes. */
  namespace?: string;
  /** Namespace prefix for XML elements or attributes (e.g. "ns1"). */
  namespacePrefix?: string;
  /** Namespace prefix -> URI bindings declared on this XML element (key "$" or "" for default namespace). */
  namespaces?: Record<string, string>;
  required?: boolean;
  sampleValue?: string | number | boolean;
  children?: SchemaNode[];
}

export type TransformKind =
  'concat' | 'dateFormat' | 'math' | 'upper' | 'lower' | 'trim' | 'toNumber' | 'toString' | 'toBoolean' | 'defaultValue';

export interface TransformSpec {
  kind: TransformKind;
  params?: Record<string, string | number | boolean>;
}

/** Explicit array-to-array loop binding (Phase 4 for-each iteration). */
export interface ArrayLoopMapping {
  id: string;
  /** Target array canonical path, e.g. "lines[]" or "OrderOut/Lines[]". */
  targetArrayPath: string;
  /** Source array canonical path, e.g. "Order/Items[]". */
  sourceArrayPath: string;
  /** Local loop variable name inside the DataSonnet comprehension, e.g. "item". */
  itemVar: string;
  /** Optional DataSonnet filter condition evaluated per element. */
  condition?: string;
}

export interface FieldMapping {
  id: string;
  targetPath: string;
  /** 1-to-1 or N-to-1 source canonical paths. */
  sourcePaths: string[];
  /** Optional structured built-in transform (ignored if `expression` is provided). */
  transform?: TransformSpec;
  /** Optional inline DataSonnet expression for power users (overrides auto-generation). */
  expression?: string;
  /** Optional guard condition; when false, the target field is omitted. */
  condition?: string;
}

export interface MappingEndpoint {
  mimeType: SupportedMimeType;
  schema: SchemaNode;
}

/** Serializable JSON Mapping IR — the single source of truth for the visual editor. */
export interface MappingDefinition {
  version: string;
  source: MappingEndpoint;
  target: MappingEndpoint;
  /** Visual drag-and-drop mode or one-way ejected raw DataSonnet code mode. */
  mode: 'visual' | 'code';
  /** Populated only when mode === 'code'. */
  rawScript?: string;
  /** Optional explicit array-to-array loops for Phase 4 for-each generation. */
  loops?: ArrayLoopMapping[];
  mappings: FieldMapping[];
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  mappingId?: string;
  path?: string;
}

export interface PreviewRequest {
  script: string;
  payload: string;
  inputMimeType: string;
  outputMimeType: string;
}

export interface PreviewResponse {
  output: string | null;
  executionTimeMs: number;
  error: string | null;
}
