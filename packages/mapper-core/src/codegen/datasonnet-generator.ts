import {
  findNodeByPath,
  formatObjectKey,
  formatPropertyAccess,
  hasChildElements,
  isCsvMimeType,
  isXmlMimeType,
  joinPath,
  normalizeMimeType,
  parsePath,
  stripLoopPrefix,
} from '../path-utils';
import { ArrayLoopMapping, FieldMapping, MappingDefinition, SchemaNode } from '../types';
import { compileTransform } from './transforms';

interface LoopScope {
  targetArrayPath: string;
  sourceArrayPath: string;
  itemVar: string;
  condition?: string;
}

interface TargetTreeNode {
  key: string;
  canonicalPath: string;
  schemaNode?: SchemaNode;
  loop?: ArrayLoopMapping;
  fieldMapping?: FieldMapping;
  children: Map<string, TargetTreeNode>;
}

interface CodegenState {
  sourceMime: string;
  targetMime: string;
  sourceIsXml: boolean;
  sourceIsCsv: boolean;
  targetIsXml: boolean;
  targetIsCsv: boolean;
  sourceSchema: SchemaNode;
  targetSchema: SchemaNode;
  loops: ArrayLoopMapping[];
  needsArrHelper: boolean;
  needsNumHelper: boolean;
  needsBoolHelper: boolean;
}

function buildSourceAccessExpression(
  canonicalPath: string,
  state: CodegenState,
  activeScopes: LoopScope[],
  forArrayCollection: boolean,
): string {
  // Find deepest enclosing loop scope whose sourceArrayPath is a prefix of canonicalPath
  let baseExpr = 'payload';
  let remainingPath = canonicalPath;

  for (let i = activeScopes.length - 1; i >= 0; i--) {
    const scope = activeScopes[i];
    const stripped = stripLoopPrefix(canonicalPath, scope.sourceArrayPath);
    if (stripped !== undefined) {
      baseExpr = scope.itemVar;
      remainingPath = stripped;
      break;
    }
  }

  const segments = parsePath(remainingPath);
  let expr = baseExpr;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    // Root-level CSV array segment `[]` (empty name): if outside a loop, index first row `[0]`, else iterate `payload`
    if (seg.isArray && seg.name === '') {
      if (!forArrayCollection || i < segments.length - 1) {
        expr += '[0]';
      }
      continue;
    }
    const key = seg.isAttribute ? `@${seg.name}` : seg.name;
    expr += formatPropertyAccess(key);
    // If traversing through an array segment without an enclosing loop, take first element `[0]`
    if (seg.isArray && !(forArrayCollection && i === segments.length - 1)) {
      expr += '[0]';
    }
  }

  // BadgerFish XML leaf text extraction: XML leaf elements hold text under ["$"]
  if (state.sourceIsXml && !forArrayCollection) {
    const sourceNode = findNodeByPath(state.sourceSchema, canonicalPath);
    const lastSeg = segments[segments.length - 1];
    const isAttr = sourceNode ? sourceNode.kind === 'attribute' : Boolean(lastSeg?.isAttribute);
    const isLeafElement = sourceNode ? sourceNode.kind === 'element' && !hasChildElements(sourceNode) : !isAttr;
    if (!isAttr && isLeafElement && segments.length > 0) {
      expr += '["$"]';
    }
  }

  return expr;
}

function compileFieldValueExpression(
  mapping: FieldMapping,
  targetNode: SchemaNode | undefined,
  state: CodegenState,
  activeScopes: LoopScope[],
): string {
  // Power-user escape hatch: raw inline DataSonnet expression overrides everything
  if (mapping.expression !== undefined && mapping.expression.trim() !== '') {
    return mapping.expression.trim();
  }

  const sourceExprs = mapping.sourcePaths.map(sp => buildSourceAccessExpression(sp, state, activeScopes, false));

  if (mapping.transform) {
    const compiled = compileTransform(mapping.transform, sourceExprs);
    if (compiled.needsNumHelper) {
      state.needsNumHelper = true;
    }
    if (compiled.needsBoolHelper) {
      state.needsBoolHelper = true;
    }
    return compiled.expression;
  }

  if (sourceExprs.length === 0) {
    return 'null';
  }

  if (sourceExprs.length > 1) {
    // Default N-to-1 behavior without explicit transform: concatenate with a space
    const parts = sourceExprs.map(e => `std.toString(${e})`).join(', ');
    return `std.join(" ", [${parts}])`;
  }

  const expr = sourceExprs[0];

  // Automatic type coercion when crossing string-only formats (XML/CSV) to typed targets (JSON/YAML)
  if ((state.sourceIsXml || state.sourceIsCsv) && !state.targetIsXml && !state.targetIsCsv && targetNode) {
    if (targetNode.type === 'number') {
      state.needsNumHelper = true;
      return `_num(${expr})`;
    }
    if (targetNode.type === 'boolean') {
      state.needsBoolHelper = true;
      return `_bool(${expr})`;
    }
  }

  // XML targets require string/primitive text values in "$"
  if (state.targetIsXml && targetNode && !state.sourceIsXml) {
    const sourceNode = findNodeByPath(state.sourceSchema, mapping.sourcePaths[0]);
    if (sourceNode && (sourceNode.type === 'number' || sourceNode.type === 'boolean')) {
      return `std.toString(${expr})`;
    }
  }

  return expr;
}

function insertIntoTargetTree(root: TargetTreeNode, targetPath: string, state: CodegenState): TargetTreeNode {
  const segments = parsePath(targetPath);
  let current = root;
  let accPath = '';

  for (const seg of segments) {
    accPath = joinPath(accPath, seg.raw);
    if (seg.isArray && seg.name === '') {
      // Root array marker `[]` (e.g. CSV rows) attaches directly to root
      current.canonicalPath = '[]';
      continue;
    }
    const mapKey = seg.raw;
    let child = current.children.get(mapKey);
    if (!child) {
      const schemaNode = findNodeByPath(state.targetSchema, accPath);
      child = {
        key: seg.isAttribute ? `@${seg.name}` : seg.name,
        canonicalPath: accPath,
        schemaNode,
        children: new Map(),
      };
      current.children.set(mapKey, child);
    }
    current = child;
  }

  return current;
}

function buildTargetTree(mapping: MappingDefinition, state: CodegenState): TargetTreeNode {
  const root: TargetTreeNode = {
    key: '',
    canonicalPath: state.targetSchema.path,
    schemaNode: state.targetSchema,
    children: new Map(),
  };

  // Register explicit array loops first
  for (const loop of state.loops) {
    const node = insertIntoTargetTree(root, loop.targetArrayPath, state);
    node.loop = loop;
  }

  // Register field mappings
  for (const field of mapping.mappings) {
    const node = insertIntoTargetTree(root, field.targetPath, state);
    node.fieldMapping = field;
  }

  return root;
}

function renderObjectEntries(node: TargetTreeNode, indent: string, state: CodegenState, activeScopes: LoopScope[]): string {
  const innerIndent = `${indent}  `;
  const lines: string[] = [];

  // Inject XML @xmlns declarations if this XML element declares namespaces
  if (state.targetIsXml && node.schemaNode?.namespaces && Object.keys(node.schemaNode.namespaces).length > 0) {
    const nsLines = Object.entries(node.schemaNode.namespaces).map(
      ([prefix, uri]) => `${innerIndent}  ${formatObjectKey(prefix)}: ${JSON.stringify(uri)}`,
    );
    lines.push(`${innerIndent}"@xmlns": {\n${nsLines.join(',\n')}\n${innerIndent}}`);
  }

  // Emit attributes before child elements for deterministic BadgerFish XML readability
  const sortedChildren = [...node.children.values()].sort((a, b) => {
    const aAttr = a.key.startsWith('@') ? 0 : 1;
    const bAttr = b.key.startsWith('@') ? 0 : 1;
    return aAttr - bAttr;
  });

  for (const child of sortedChildren) {
    const rendered = renderTreeNodeEntry(child, innerIndent, state, activeScopes);
    if (rendered !== null) {
      lines.push(rendered);
    }
  }

  // If this node is an XML element with BOTH attributes and a direct text field mapping
  if (state.targetIsXml && node.fieldMapping && node.children.size > 0) {
    const valExpr = compileFieldValueExpression(node.fieldMapping, node.schemaNode, state, activeScopes);
    lines.push(`${innerIndent}"$": ${valExpr}`);
  }

  if (lines.length === 0) {
    return '{}';
  }
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

function wrapConditionalKey(key: string, condition: string | undefined): string {
  if (condition && condition.trim() !== '') {
    return `[if ${condition.trim()} then ${JSON.stringify(key)}]`;
  }
  return formatObjectKey(key);
}

function renderArrayComprehension(
  loop: ArrayLoopMapping,
  bodyNode: TargetTreeNode,
  indent: string,
  state: CodegenState,
  activeScopes: LoopScope[],
): string {
  let collectionExpr = buildSourceAccessExpression(loop.sourceArrayPath, state, activeScopes, true);
  if (state.sourceIsXml) {
    state.needsArrHelper = true;
    collectionExpr = `_arr(${collectionExpr})`;
  }

  const nextScopes: LoopScope[] = [
    ...activeScopes,
    {
      targetArrayPath: loop.targetArrayPath,
      sourceArrayPath: loop.sourceArrayPath,
      itemVar: loop.itemVar,
      condition: loop.condition,
    },
  ];

  const innerIndent = `${indent}  `;
  let itemBody: string;
  if (bodyNode.children.size > 0) {
    itemBody = renderObjectEntries(bodyNode, innerIndent, state, nextScopes);
  } else if (bodyNode.fieldMapping) {
    const valExpr = compileFieldValueExpression(bodyNode.fieldMapping, bodyNode.schemaNode, state, nextScopes);
    itemBody = state.targetIsXml ? `{ "$": ${valExpr} }` : valExpr;
  } else {
    itemBody = '{}';
  }

  const filterClause = loop.condition && loop.condition.trim() !== '' ? ` if ${loop.condition.trim()}` : '';
  return `[\n${innerIndent}${itemBody}\n${innerIndent}for ${loop.itemVar} in ${collectionExpr}${filterClause}\n${indent}]`;
}

function renderTreeNodeEntry(node: TargetTreeNode, indent: string, state: CodegenState, activeScopes: LoopScope[]): string | null {
  // Array loop node
  if (node.loop) {
    const comp = renderArrayComprehension(node.loop, node, indent, state, activeScopes);
    const keyPart = wrapConditionalKey(node.key, node.fieldMapping?.condition);
    return `${indent}${keyPart}: ${comp}`;
  }

  // Non-leaf object / XML container element
  if (node.children.size > 0) {
    const objBody = renderObjectEntries(node, indent, state, activeScopes);
    const keyPart = wrapConditionalKey(node.key, node.fieldMapping?.condition);
    return `${indent}${keyPart}: ${objBody}`;
  }

  // Leaf mapped field
  if (node.fieldMapping) {
    const valExpr = compileFieldValueExpression(node.fieldMapping, node.schemaNode, state, activeScopes);
    const keyPart = wrapConditionalKey(node.key, node.fieldMapping.condition);
    const isAttr = node.key.startsWith('@') || node.schemaNode?.kind === 'attribute';
    if (state.targetIsXml && !isAttr) {
      return `${indent}${keyPart}: {\n${indent}  "$": ${valExpr}\n${indent}}`;
    }
    return `${indent}${keyPart}: ${valExpr}`;
  }

  return null;
}

/**
 * Pure one-way compiler: MappingDefinition (IR) -> DataSonnet (.ds) script.
 * Automatically emits DataSonnet headers, BadgerFish XML paths (`$`, `@attr`, `@xmlns`),
 * safe XML single-element array wrapping, type coercion, array loops, and inline expressions.
 */
export function generateDataSonnet(mapping: MappingDefinition): string {
  if (mapping.mode === 'code') {
    return mapping.rawScript ?? '';
  }

  const sourceMime = normalizeMimeType(mapping.source.mimeType);
  const targetMime = normalizeMimeType(mapping.target.mimeType);

  const state: CodegenState = {
    sourceMime,
    targetMime,
    sourceIsXml: isXmlMimeType(sourceMime),
    sourceIsCsv: isCsvMimeType(sourceMime),
    targetIsXml: isXmlMimeType(targetMime),
    targetIsCsv: isCsvMimeType(targetMime),
    sourceSchema: mapping.source.schema,
    targetSchema: mapping.target.schema,
    loops: mapping.loops ?? [],
    needsArrHelper: false,
    needsNumHelper: false,
    needsBoolHelper: false,
  };

  const targetTree = buildTargetTree(mapping, state);

  let body: string;
  if (targetTree.loop) {
    // Top-level array comprehension (e.g., CSV or root JSON array target)
    body = renderArrayComprehension(targetTree.loop, targetTree, '', state, []);
  } else if (state.targetIsCsv) {
    // CSV output always expects an array of flat row objects
    const rowObj = renderObjectEntries(targetTree, '  ', state, []);
    body = `[\n  ${rowObj}\n]`;
  } else if (state.targetIsXml && targetTree.children.size === 0) {
    const rootEl = mapping.target.schema.children?.find(c => c.kind === 'element');
    const rootName = rootEl?.name ?? 'Root';
    body = `{\n  ${formatObjectKey(rootName)}: {}\n}`;
  } else {
    body = renderObjectEntries(targetTree, '', state, []);
  }

  const headerLines = ['/** DataSonnet', 'version=2.0', `output ${targetMime}`, `input payload ${sourceMime}`, '*/'];

  const helperLines: string[] = [];
  if (state.needsArrHelper) {
    helperLines.push('local _arr(v) = if v == null then [] else if std.isArray(v) then v else [v];');
  }
  if (state.needsNumHelper) {
    helperLines.push('local _num(v) = if v == null then null else if std.isNumber(v) then v else std.parseJson(std.toString(v));');
  }
  if (state.needsBoolHelper) {
    helperLines.push(
      'local _bool(v) = if v == null then null else if std.isBoolean(v) then v else std.asciiLower(std.toString(v)) == "true";',
    );
  }

  return [...headerLines, ...helperLines, body].join('\n') + '\n';
}

/** Creates an empty starter MappingDefinition for new mappings. */
export function createEmptyMapping(sourceMimeType = 'application/json', targetMimeType = 'application/json'): MappingDefinition {
  return {
    version: '1.0',
    source: {
      mimeType: sourceMimeType,
      schema: { id: 'src:__root__', name: 'root', path: '', type: 'object', kind: 'field', children: [] },
    },
    target: {
      mimeType: targetMimeType,
      schema: { id: 'tgt:__root__', name: 'root', path: '', type: 'object', kind: 'field', children: [] },
    },
    mode: 'visual',
    loops: [],
    mappings: [],
  };
}
