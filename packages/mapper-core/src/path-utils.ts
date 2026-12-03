import { SchemaNode } from './types';

const JSONNET_RESERVED_WORDS = new Set([
  'assert',
  'else',
  'error',
  'false',
  'for',
  'function',
  'if',
  'import',
  'importstr',
  'in',
  'local',
  'null',
  'tailstrict',
  'then',
  'self',
  'super',
  'true',
]);

const VALID_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface PathSegment {
  raw: string;
  /** Segment name without leading `@` or trailing `[]`. */
  name: string;
  isAttribute: boolean;
  isArray: boolean;
}

export function isXmlMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('xml');
}

export function isCsvMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('csv');
}

export function isYamlMimeType(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  return lower.includes('yaml') || lower.includes('yml');
}

export function normalizeMimeType(mimeType: string): string {
  const lower = mimeType.trim().toLowerCase();
  if (lower === 'text/xml' || lower === 'application/xml') {
    return 'application/xml';
  }
  if (lower === 'text/csv' || lower === 'application/csv') {
    return 'application/csv';
  }
  if (lower === 'application/yaml' || lower === 'text/yaml' || lower === 'application/x-yaml') {
    return 'application/x-yaml';
  }
  if (lower === 'application/json' || lower === 'text/json') {
    return 'application/json';
  }
  return mimeType.trim() || 'application/json';
}

export function parsePath(canonicalPath: string): PathSegment[] {
  const trimmed = canonicalPath.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) {
    return [];
  }
  return trimmed.split('/').map(raw => {
    const isAttribute = raw.startsWith('@');
    const isArray = raw.endsWith('[]');
    let name = raw;
    if (isAttribute) {
      name = name.slice(1);
    }
    if (isArray) {
      name = name.slice(0, -2);
    }
    return { raw, name, isAttribute, isArray };
  });
}

export function joinPath(parentPath: string, segment: string): string {
  if (!parentPath) {
    return segment;
  }
  return `${parentPath}/${segment}`;
}

export function isSafeIdentifier(name: string): boolean {
  return VALID_IDENT_RE.test(name) && !JSONNET_RESERVED_WORDS.has(name);
}

/** Formats a DataSonnet property access on a receiver, e.g. `.Customer` or `["@id"]`. */
export function formatPropertyAccess(key: string): string {
  if (isSafeIdentifier(key)) {
    return `.${key}`;
  }
  return `[${JSON.stringify(key)}]`;
}

/** Formats a DataSonnet object literal key, quoting when required. */
export function formatObjectKey(key: string): string {
  if (isSafeIdentifier(key)) {
    return key;
  }
  return JSON.stringify(key);
}

/** Finds a SchemaNode by its canonical path anywhere in a schema tree. */
export function findNodeByPath(root: SchemaNode, canonicalPath: string): SchemaNode | undefined {
  if (root.path === canonicalPath) {
    return root;
  }
  if (!root.children) {
    return undefined;
  }
  for (const child of root.children) {
    const found = findNodeByPath(child, canonicalPath);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Collects all descendant nodes in depth-first order (including root). */
export function flattenSchemaNodes(root: SchemaNode): SchemaNode[] {
  const result: SchemaNode[] = [root];
  if (root.children) {
    for (const child of root.children) {
      result.push(...flattenSchemaNodes(child));
    }
  }
  return result;
}

/** Returns true if a SchemaNode represents an XML element that has child elements (non-leaf) vs. a leaf text element. */
export function hasChildElements(node: SchemaNode): boolean {
  return Boolean(node.children?.some(c => c.kind === 'element'));
}

/** Returns all canonical array ancestor prefixes of a path (outermost to innermost). */
export function getArrayAncestorPaths(canonicalPath: string): string[] {
  const segments = parsePath(canonicalPath);
  const result: string[] = [];
  const acc: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    acc.push(segments[i].raw);
    if (segments[i].isArray && i < segments.length - 1) {
      result.push(acc.join('/'));
    }
  }
  return result;
}

/** Strips a loop prefix from a canonical path if the path is strictly inside that loop. */
export function stripLoopPrefix(canonicalPath: string, loopArrayPath: string): string | undefined {
  if (canonicalPath === loopArrayPath) {
    return '';
  }
  const prefix = `${loopArrayPath}/`;
  if (canonicalPath.startsWith(prefix)) {
    return canonicalPath.slice(prefix.length);
  }
  return undefined;
}

/** Generates a deterministic node ID from its canonical path. */
export function nodeIdForPath(prefix: string, canonicalPath: string): string {
  const normalized = canonicalPath || '__root__';
  return `${prefix}:${normalized}`;
}
