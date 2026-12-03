import { joinPath, nodeIdForPath } from '../path-utils';
import { SchemaInputFormat, SchemaNode, SchemaNodeType } from '../types';
import { parseXml, XmlElementNode } from './xml-parser';

function inferPrimitiveType(value: unknown): SchemaNodeType {
  if (typeof value === 'number') {
    return 'number';
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  if (typeof value === 'string') {
    return 'string';
  }
  return 'any';
}

function inferTypeFromText(text: string): SchemaNodeType {
  const trimmed = text.trim();
  if (!trimmed) {
    return 'string';
  }
  if (trimmed === 'true' || trimmed === 'false') {
    return 'boolean';
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return 'number';
  }
  return 'string';
}

function coerceSampleFromText(text: string, type: SchemaNodeType): string | number | boolean {
  const trimmed = text.trim();
  if (type === 'number') {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : trimmed;
  }
  if (type === 'boolean') {
    return trimmed === 'true';
  }
  return trimmed;
}

function mergeSchemaNodes(target: SchemaNode, incoming: SchemaNode): SchemaNode {
  if (target.type === 'any' && incoming.type !== 'any') {
    target.type = incoming.type;
  } else if (target.type !== incoming.type && incoming.type !== 'any') {
    if (
      (target.type === 'number' && incoming.type === 'string') ||
      (target.type === 'string' && incoming.type === 'number') ||
      (target.type === 'boolean' && incoming.type === 'string')
    ) {
      target.type = 'string';
    }
  }
  if (target.sampleValue === undefined && incoming.sampleValue !== undefined) {
    target.sampleValue = incoming.sampleValue;
  }
  if (incoming.children?.length) {
    target.children ??= [];
    for (const incomingChild of incoming.children) {
      const existing = target.children.find(c => c.name === incomingChild.name && c.kind === incomingChild.kind);
      if (existing) {
        mergeSchemaNodes(existing, incomingChild);
      } else {
        target.children.push(incomingChild);
      }
    }
  }
  return target;
}

// ---------------------------------------------------------------------------
// 1. Sample JSON -> SchemaNode
// ---------------------------------------------------------------------------

function buildFromJsonValue(value: unknown, name: string, path: string, idPrefix: string): SchemaNode {
  if (Array.isArray(value)) {
    const arrayPath = path ? (path.endsWith('[]') ? path : `${path}[]`) : '[]';
    const node: SchemaNode = {
      id: nodeIdForPath(idPrefix, arrayPath),
      name,
      path: arrayPath,
      type: 'array',
      kind: 'field',
      children: [],
    };
    let mergedItem: SchemaNode | undefined;
    for (const item of value) {
      if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
        const itemNode = buildFromJsonObject(item as Record<string, unknown>, name, arrayPath, idPrefix);
        mergedItem = mergedItem ? mergeSchemaNodes(mergedItem, itemNode) : itemNode;
      } else if (item !== null && item !== undefined) {
        node.sampleValue ??= item as string | number | boolean;
      }
    }
    if (mergedItem?.children) {
      node.children = mergedItem.children;
    }
    return node;
  }

  if (value !== null && typeof value === 'object') {
    return buildFromJsonObject(value as Record<string, unknown>, name, path, idPrefix);
  }

  const type = inferPrimitiveType(value);
  return {
    id: nodeIdForPath(idPrefix, path),
    name,
    path,
    type,
    kind: 'field',
    sampleValue: value === null || value === undefined ? undefined : (value as string | number | boolean),
  };
}

function buildFromJsonObject(obj: Record<string, unknown>, name: string, path: string, idPrefix: string): SchemaNode {
  const children: SchemaNode[] = Object.entries(obj).map(([key, val]) => {
    const childPath = joinPath(path, key);
    return buildFromJsonValue(val, key, childPath, idPrefix);
  });
  return {
    id: nodeIdForPath(idPrefix, path),
    name,
    path,
    type: 'object',
    kind: 'field',
    children,
  };
}

export function parseJsonSample(jsonText: string, idPrefix = 'node'): SchemaNode {
  const parsed: unknown = JSON.parse(jsonText);
  if (Array.isArray(parsed)) {
    return buildFromJsonValue(parsed, 'root', '', idPrefix);
  }
  if (parsed !== null && typeof parsed === 'object') {
    return buildFromJsonObject(parsed as Record<string, unknown>, 'root', '', idPrefix);
  }
  return {
    id: nodeIdForPath(idPrefix, ''),
    name: 'root',
    path: '',
    type: inferPrimitiveType(parsed),
    kind: 'field',
    sampleValue: parsed === null || parsed === undefined ? undefined : (parsed as string | number | boolean),
  };
}

// ---------------------------------------------------------------------------
// 2. JSON Schema -> SchemaNode
// ---------------------------------------------------------------------------

type JsonSchemaObj = Record<string, unknown>;

function resolveJsonSchemaRef(rootSchema: JsonSchemaObj, ref: string): JsonSchemaObj | undefined {
  if (!ref.startsWith('#/')) {
    return undefined;
  }
  const parts = ref
    .slice(2)
    .split('/')
    .map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current: unknown = rootSchema;
  for (const part of parts) {
    if (current !== null && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current !== null && typeof current === 'object' ? (current as JsonSchemaObj) : undefined;
}

function jsonSchemaTypeOf(schema: JsonSchemaObj): SchemaNodeType {
  const rawType = Array.isArray(schema['type']) ? schema['type'].find(t => t !== 'null') : schema['type'];
  switch (rawType) {
    case 'object':
      return 'object';
    case 'array':
      return 'array';
    case 'string':
      return 'string';
    case 'integer':
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    default:
      if (schema['properties']) {
        return 'object';
      }
      if (schema['items']) {
        return 'array';
      }
      return 'any';
  }
}

function buildFromJsonSchema(
  schema: JsonSchemaObj,
  rootSchema: JsonSchemaObj,
  name: string,
  path: string,
  idPrefix: string,
  required: boolean,
  seenRefs: Set<string>,
): SchemaNode {
  let effective = schema;
  if (typeof schema['$ref'] === 'string') {
    const ref = schema['$ref'];
    if (!seenRefs.has(ref)) {
      const resolved = resolveJsonSchemaRef(rootSchema, ref);
      if (resolved) {
        const nextSeen = new Set(seenRefs);
        nextSeen.add(ref);
        return buildFromJsonSchema(resolved, rootSchema, name, path, idPrefix, required, nextSeen);
      }
    }
    return { id: nodeIdForPath(idPrefix, path), name, path, type: 'any', kind: 'field', required };
  }

  if (Array.isArray(schema['allOf']) && schema['allOf'].length) {
    const mergedProps: Record<string, unknown> = {};
    const mergedReq = new Set<string>();
    for (const part of schema['allOf']) {
      if (part !== null && typeof part === 'object') {
        let pObj = part as JsonSchemaObj;
        if (typeof pObj['$ref'] === 'string') {
          pObj = resolveJsonSchemaRef(rootSchema, pObj['$ref']) ?? pObj;
        }
        if (pObj['properties'] && typeof pObj['properties'] === 'object') {
          Object.assign(mergedProps, pObj['properties']);
        }
        if (Array.isArray(pObj['required'])) {
          for (const r of pObj['required']) {
            if (typeof r === 'string') {
              mergedReq.add(r);
            }
          }
        }
      }
    }
    effective = { ...schema, type: 'object', properties: mergedProps, required: [...mergedReq] };
  }

  const type = jsonSchemaTypeOf(effective);
  const example =
    'example' in effective
      ? effective['example']
      : Array.isArray(effective['examples']) && effective['examples'].length
        ? effective['examples'][0]
        : undefined;

  if (type === 'array') {
    const arrayPath = path ? (path.endsWith('[]') ? path : `${path}[]`) : '[]';
    const items = effective['items'];
    let children: SchemaNode[] = [];
    if (items !== null && typeof items === 'object' && !Array.isArray(items)) {
      const itemNode = buildFromJsonSchema(items as JsonSchemaObj, rootSchema, name, arrayPath, idPrefix, false, seenRefs);
      if (itemNode.children) {
        children = itemNode.children;
      }
    }
    return {
      id: nodeIdForPath(idPrefix, arrayPath),
      name,
      path: arrayPath,
      type: 'array',
      kind: 'field',
      required,
      children,
    };
  }

  if (type === 'object') {
    const props = (effective['properties'] ?? {}) as Record<string, unknown>;
    const reqSet = new Set<string>(Array.isArray(effective['required']) ? (effective['required'] as string[]) : []);
    const children: SchemaNode[] = Object.entries(props).map(([propName, propSchema]) => {
      const childPath = joinPath(path, propName);
      const childObj = propSchema !== null && typeof propSchema === 'object' ? (propSchema as JsonSchemaObj) : {};
      return buildFromJsonSchema(childObj, rootSchema, propName, childPath, idPrefix, reqSet.has(propName), seenRefs);
    });
    return {
      id: nodeIdForPath(idPrefix, path),
      name,
      path,
      type: 'object',
      kind: 'field',
      required,
      children,
    };
  }

  return {
    id: nodeIdForPath(idPrefix, path),
    name,
    path,
    type,
    kind: 'field',
    required,
    sampleValue: typeof example === 'string' || typeof example === 'number' || typeof example === 'boolean' ? example : undefined,
  };
}

export function parseJsonSchema(schemaText: string, idPrefix = 'node'): SchemaNode {
  const parsed = JSON.parse(schemaText) as JsonSchemaObj;
  return buildFromJsonSchema(
    parsed,
    parsed,
    typeof parsed['title'] === 'string' ? parsed['title'] : 'root',
    '',
    idPrefix,
    false,
    new Set(),
  );
}

// ---------------------------------------------------------------------------
// 3. Sample XML -> SchemaNode (BadgerFish-free unified tree)
// ---------------------------------------------------------------------------

function buildFromXmlElement(el: XmlElementNode, parentPath: string, isArray: boolean, idPrefix: string): SchemaNode {
  const segment = isArray ? `${el.tagName}[]` : el.tagName;
  const currentPath = joinPath(parentPath, segment);
  const children: SchemaNode[] = [];

  for (const [attrName, attrVal] of Object.entries(el.attributes)) {
    const attrPath = joinPath(currentPath, `@${attrName}`);
    const attrType = inferTypeFromText(attrVal);
    children.push({
      id: nodeIdForPath(idPrefix, attrPath),
      name: attrName,
      path: attrPath,
      type: attrType === 'boolean' ? 'string' : 'string', // XML attributes are strings by default
      kind: 'attribute',
      sampleValue: attrVal,
    });
  }

  // Group child elements by tagName to detect repeated elements (arrays)
  const grouped = new Map<string, XmlElementNode[]>();
  for (const child of el.children) {
    const list = grouped.get(child.tagName);
    if (list) {
      list.push(child);
    } else {
      grouped.set(child.tagName, [child]);
    }
  }

  for (const [, group] of grouped) {
    const repeated = group.length > 1;
    let merged: SchemaNode | undefined;
    for (const childEl of group) {
      const childNode = buildFromXmlElement(childEl, currentPath, repeated, idPrefix);
      merged = merged ? mergeSchemaNodes(merged, childNode) : childNode;
    }
    if (merged) {
      children.push(merged);
    }
  }

  const hasElementChildren = el.children.length > 0;
  const inferredType: SchemaNodeType = isArray ? 'array' : hasElementChildren ? 'object' : inferTypeFromText(el.text);

  const node: SchemaNode = {
    id: nodeIdForPath(idPrefix, currentPath),
    name: el.tagName,
    path: currentPath,
    type: inferredType,
    kind: 'element',
    namespace: el.namespaceUri,
    namespacePrefix: el.prefix,
    namespaces: Object.keys(el.namespaces).length ? { ...el.namespaces } : undefined,
    sampleValue: !hasElementChildren && el.text ? coerceSampleFromText(el.text, inferredType) : undefined,
    children: children.length ? children : undefined,
  };
  return node;
}

export function parseXmlSample(xmlText: string, idPrefix = 'node'): SchemaNode {
  const rootEl = parseXml(xmlText);
  const rootElementNode = buildFromXmlElement(rootEl, '', false, idPrefix);
  return {
    id: nodeIdForPath(idPrefix, ''),
    name: 'document',
    path: '',
    type: 'object',
    kind: 'field',
    children: [rootElementNode],
  };
}

// ---------------------------------------------------------------------------
// 4. XSD -> SchemaNode
// ---------------------------------------------------------------------------

function mapXsdType(xsdType: string | undefined): SchemaNodeType {
  if (!xsdType) {
    return 'string';
  }
  const local = xsdType.includes(':') ? xsdType.slice(xsdType.indexOf(':') + 1) : xsdType;
  switch (local) {
    case 'int':
    case 'integer':
    case 'long':
    case 'short':
    case 'decimal':
    case 'float':
    case 'double':
    case 'positiveInteger':
    case 'nonNegativeInteger':
      return 'number';
    case 'boolean':
      return 'boolean';
    default:
      return 'string';
  }
}

function findXsdDescendants(el: XmlElementNode, localName: string): XmlElementNode[] {
  const out: XmlElementNode[] = [];
  for (const child of el.children) {
    if (child.localName === localName) {
      out.push(child);
    } else if (child.localName === 'sequence' || child.localName === 'all' || child.localName === 'choice') {
      out.push(...findXsdDescendants(child, localName));
    }
  }
  return out;
}

export function parseXsdSchema(xsdText: string, idPrefix = 'node'): SchemaNode {
  const schemaEl = parseXml(xsdText);
  const targetNs = schemaEl.attributes['targetNamespace'];
  const namespaces: Record<string, string> = {};
  if (targetNs) {
    // Prefer an explicit non-xs prefix matching targetNamespace, else default "$"
    const matchingPrefix = Object.entries(schemaEl.namespaces).find(([p, uri]) => uri === targetNs && p !== 'xs' && p !== 'xsd')?.[0];
    namespaces[matchingPrefix ?? '$'] = targetNs;
  }

  const namedTypes = new Map<string, XmlElementNode>();
  for (const child of schemaEl.children) {
    if (child.localName === 'complexType' && child.attributes['name']) {
      namedTypes.set(child.attributes['name'], child);
    }
  }

  const buildElement = (el: XmlElementNode, parentPath: string, isRoot: boolean, visited: Set<string>): SchemaNode => {
    const rawName = el.attributes['name'] ?? el.attributes['ref'] ?? 'element';
    const maxOccurs = el.attributes['maxOccurs'];
    const isArray = maxOccurs === 'unbounded' || (maxOccurs !== undefined && Number(maxOccurs) > 1);
    const minOccurs = el.attributes['minOccurs'];
    const required = minOccurs === undefined || Number(minOccurs) > 0;
    const segment = isArray ? `${rawName}[]` : rawName;
    const currentPath = joinPath(parentPath, segment);

    let complexType = el.children.find(c => c.localName === 'complexType');
    const typeAttr = el.attributes['type'];
    if (!complexType && typeAttr) {
      const localType = typeAttr.includes(':') ? typeAttr.slice(typeAttr.indexOf(':') + 1) : typeAttr;
      if (namedTypes.has(localType) && !visited.has(localType)) {
        complexType = namedTypes.get(localType);
      }
    }

    const children: SchemaNode[] = [];
    if (complexType) {
      const nextVisited = new Set(visited);
      if (complexType.attributes['name']) {
        nextVisited.add(complexType.attributes['name']);
      }
      for (const attr of complexType.children.filter(c => c.localName === 'attribute')) {
        const attrName = attr.attributes['name'];
        if (!attrName) {
          continue;
        }
        const attrPath = joinPath(currentPath, `@${attrName}`);
        children.push({
          id: nodeIdForPath(idPrefix, attrPath),
          name: attrName,
          path: attrPath,
          type: mapXsdType(attr.attributes['type']),
          kind: 'attribute',
          required: attr.attributes['use'] === 'required',
        });
      }
      for (const childEl of findXsdDescendants(complexType, 'element')) {
        children.push(buildElement(childEl, currentPath, false, nextVisited));
      }
    }

    const hasChildren = children.some(c => c.kind === 'element');
    const type: SchemaNodeType = isArray ? 'array' : hasChildren ? 'object' : mapXsdType(typeAttr);

    return {
      id: nodeIdForPath(idPrefix, currentPath),
      name: rawName,
      path: currentPath,
      type,
      kind: 'element',
      namespace: targetNs,
      namespaces: isRoot && Object.keys(namespaces).length ? namespaces : undefined,
      required,
      children: children.length ? children : undefined,
    };
  };

  const topElements = schemaEl.children.filter(c => c.localName === 'element');
  const rootChildren = topElements.map(el => buildElement(el, '', true, new Set()));

  return {
    id: nodeIdForPath(idPrefix, ''),
    name: 'document',
    path: '',
    type: 'object',
    kind: 'field',
    children: rootChildren,
  };
}

// ---------------------------------------------------------------------------
// 5. CSV Headers / Sample -> SchemaNode
// ---------------------------------------------------------------------------

function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function detectCsvDelimiter(headerLine: string): string {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = headerLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

export function parseCsvSample(csvText: string, idPrefix = 'node'): SchemaNode {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);
  if (!lines.length) {
    throw new Error('Invalid CSV: input is empty.');
  }
  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter).filter(h => h.length > 0);
  const firstRow = lines.length > 1 ? parseCsvLine(lines[1], delimiter) : [];

  const children: SchemaNode[] = headers.map((header, idx) => {
    const sample = firstRow[idx];
    const type = sample !== undefined && sample !== '' ? inferTypeFromText(sample) : 'string';
    const path = joinPath('[]', header);
    return {
      id: nodeIdForPath(idPrefix, path),
      name: header,
      path,
      type,
      kind: 'field',
      sampleValue: sample !== undefined && sample !== '' ? coerceSampleFromText(sample, type) : undefined,
    };
  });

  return {
    id: nodeIdForPath(idPrefix, '[]'),
    name: 'rows',
    path: '[]',
    type: 'array',
    kind: 'field',
    children,
  };
}

// ---------------------------------------------------------------------------
// 6. Sample YAML -> SchemaNode (lightweight zero-dep YAML subset parser)
// ---------------------------------------------------------------------------

function parseYamlScalar(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') {
    return null;
  }
  if (trimmed === 'true') {
    return true;
  }
  if (trimmed === 'false') {
    return false;
  }
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  if ((trimmed.startsWith('[') && trimmed.endsWith(']')) || (trimmed.startsWith('{') && trimmed.endsWith('}'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

interface YamlLine {
  indent: number;
  content: string;
}

function parseYamlBlock(lines: YamlLine[], startIdx: number, minIndent: number): { value: unknown; nextIdx: number } {
  if (startIdx >= lines.length) {
    return { value: null, nextIdx: startIdx };
  }
  const first = lines[startIdx];
  if (first.content.startsWith('- ') || first.content === '-') {
    const arr: unknown[] = [];
    let i = startIdx;
    const listIndent = first.indent;
    while (i < lines.length && lines[i].indent === listIndent && (lines[i].content.startsWith('- ') || lines[i].content === '-')) {
      const rest = lines[i].content === '-' ? '' : lines[i].content.slice(2).trim();
      if (!rest) {
        const nested = parseYamlBlock(lines, i + 1, listIndent + 1);
        arr.push(nested.value);
        i = nested.nextIdx;
      } else if (rest.includes(':')) {
        // Inline mapping start on list item: `- sku: A1`
        const itemIndent = listIndent + 2;
        const synthetic: YamlLine[] = [{ indent: itemIndent, content: rest }];
        let j = i + 1;
        while (j < lines.length && lines[j].indent >= itemIndent) {
          synthetic.push(lines[j]);
          j++;
        }
        const nested = parseYamlBlock(synthetic, 0, itemIndent);
        arr.push(nested.value);
        i = j;
      } else {
        arr.push(parseYamlScalar(rest));
        i++;
      }
    }
    return { value: arr, nextIdx: i };
  }

  const obj: Record<string, unknown> = {};
  let i = startIdx;
  const objIndent = first.indent;
  while (i < lines.length && lines[i].indent >= minIndent) {
    if (lines[i].indent !== objIndent) {
      break;
    }
    const line = lines[i].content;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) {
      i++;
      continue;
    }
    const key = line
      .slice(0, colonIdx)
      .trim()
      .replace(/^["']|["']$/g, '');
    const rest = line.slice(colonIdx + 1).trim();
    if (rest.length > 0) {
      obj[key] = parseYamlScalar(rest);
      i++;
    } else if (i + 1 < lines.length && lines[i + 1].indent > objIndent) {
      const nested = parseYamlBlock(lines, i + 1, lines[i + 1].indent);
      obj[key] = nested.value;
      i = nested.nextIdx;
    } else {
      obj[key] = null;
      i++;
    }
  }
  return { value: obj, nextIdx: i };
}

export function parseYamlSample(yamlText: string, idPrefix = 'node'): SchemaNode {
  const trimmed = yamlText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJsonSample(trimmed, idPrefix);
  }
  const lines: YamlLine[] = yamlText
    .split(/\r?\n/)
    .filter(raw => {
      const t = raw.trim();
      return t.length > 0 && !t.startsWith('#') && t !== '---' && t !== '...';
    })
    .map(raw => {
      const indent = raw.length - raw.trimStart().length;
      return { indent, content: raw.trim() };
    });

  if (!lines.length) {
    throw new Error('Invalid YAML: input is empty.');
  }
  const { value } = parseYamlBlock(lines, 0, lines[0].indent);
  return buildFromJsonValue(value, 'root', '', idPrefix);
}

// ---------------------------------------------------------------------------
// Unified entry point & sample generator
// ---------------------------------------------------------------------------

export function normalizeSchema(input: string, format: SchemaInputFormat, idPrefix = 'node'): SchemaNode {
  switch (format) {
    case 'sample-json':
      return parseJsonSample(input, idPrefix);
    case 'json-schema':
      return parseJsonSchema(input, idPrefix);
    case 'sample-xml':
      return parseXmlSample(input, idPrefix);
    case 'xsd':
      return parseXsdSchema(input, idPrefix);
    case 'csv-headers':
      return parseCsvSample(input, idPrefix);
    case 'sample-yaml':
      return parseYamlSample(input, idPrefix);
  }
}

function defaultScalar(node: SchemaNode): string | number | boolean {
  if (node.sampleValue !== undefined) {
    return node.sampleValue;
  }
  switch (node.type) {
    case 'number':
      return 0;
    case 'boolean':
      return true;
    default:
      return node.name || 'value';
  }
}

function buildJsonObjectFromSchema(node: SchemaNode): unknown {
  if (node.type === 'array') {
    if (!node.children?.length) {
      return [defaultScalar(node)];
    }
    const item: Record<string, unknown> = {};
    for (const child of node.children) {
      item[child.name] = buildJsonObjectFromSchema(child);
    }
    return [item];
  }
  if (node.type === 'object' || node.children?.length) {
    const obj: Record<string, unknown> = {};
    for (const child of node.children ?? []) {
      obj[child.name] = buildJsonObjectFromSchema(child);
    }
    return obj;
  }
  return defaultScalar(node);
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildXmlFromSchemaNode(node: SchemaNode, indent = ''): string {
  const attrs: string[] = [];
  if (node.namespaces) {
    for (const [prefix, uri] of Object.entries(node.namespaces)) {
      if (prefix === '$' || prefix === '') {
        attrs.push(`xmlns="${escapeXmlText(uri)}"`);
      } else {
        attrs.push(`xmlns:${prefix}="${escapeXmlText(uri)}"`);
      }
    }
  }
  for (const child of node.children ?? []) {
    if (child.kind === 'attribute') {
      attrs.push(`${child.name}="${escapeXmlText(String(defaultScalar(child)))}"`);
    }
  }
  const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
  const elementChildren = (node.children ?? []).filter(c => c.kind === 'element');
  if (!elementChildren.length) {
    return `${indent}<${node.name}${attrStr}>${escapeXmlText(String(defaultScalar(node)))}</${node.name}>`;
  }
  const inner = elementChildren.map(c => buildXmlFromSchemaNode(c, `${indent}  `)).join('\n');
  return `${indent}<${node.name}${attrStr}>\n${inner}\n${indent}</${node.name}>`;
}

function buildYamlLinesFromObject(value: unknown, indent = ''): string {
  if (Array.isArray(value)) {
    return value
      .map(item => {
        if (item !== null && typeof item === 'object') {
          const entries = Object.entries(item as Record<string, unknown>);
          if (!entries.length) {
            return `${indent}- {}`;
          }
          const [firstKey, firstVal] = entries[0];
          const firstLine = `${indent}- ${firstKey}: ${typeof firstVal === 'object' && firstVal !== null ? `\n${buildYamlLinesFromObject(firstVal, `${indent}    `)}` : JSON.stringify(firstVal)}`;
          const rest = entries
            .slice(1)
            .map(([k, v]) =>
              typeof v === 'object' && v !== null
                ? `${indent}  ${k}:\n${buildYamlLinesFromObject(v, `${indent}    `)}`
                : `${indent}  ${k}: ${JSON.stringify(v)}`,
            );
          return [firstLine, ...rest].join('\n');
        }
        return `${indent}- ${JSON.stringify(item)}`;
      })
      .join('\n');
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) =>
        typeof v === 'object' && v !== null
          ? `${indent}${k}:\n${buildYamlLinesFromObject(v, `${indent}  `)}`
          : `${indent}${k}: ${JSON.stringify(v)}`,
      )
      .join('\n');
  }
  return `${indent}${JSON.stringify(value)}`;
}

/** Generates a sample payload string from a SchemaNode for live preview / test mode. */
export function generateSampleFromSchema(schema: SchemaNode, mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('xml')) {
    const rootEl = schema.kind === 'element' ? schema : schema.children?.find(c => c.kind === 'element');
    if (!rootEl) {
      return '<Root/>';
    }
    return buildXmlFromSchemaNode(rootEl);
  }
  if (lower.includes('csv')) {
    const cols = schema.children ?? [];
    if (!cols.length) {
      return 'col1,col2\nval1,val2';
    }
    const header = cols.map(c => c.name).join(',');
    const row = cols.map(c => String(defaultScalar(c))).join(',');
    return `${header}\n${row}`;
  }
  if (lower.includes('yaml') || lower.includes('yml')) {
    return buildYamlLinesFromObject(buildJsonObjectFromSchema(schema));
  }
  return JSON.stringify(buildJsonObjectFromSchema(schema), null, 2);
}
