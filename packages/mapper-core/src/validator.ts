import { findNodeByPath, getArrayAncestorPaths, isXmlMimeType } from './path-utils';
import { MappingDefinition, ValidationIssue } from './types';

/** Validates a MappingDefinition IR for broken paths, missing loops, or structural mismatches. */
export function validateMapping(mapping: MappingDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (mapping.mode === 'code') {
    if (!mapping.rawScript?.trim()) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_RAW_SCRIPT',
        message: 'Raw DataSonnet script is empty.',
      });
    }
    return issues;
  }

  const loops = mapping.loops ?? [];
  const loopByTarget = new Map(loops.map(l => [l.targetArrayPath, l]));

  for (const loop of loops) {
    if (!findNodeByPath(mapping.source.schema, loop.sourceArrayPath)) {
      issues.push({
        severity: 'error',
        code: 'MISSING_LOOP_SOURCE',
        message: `Loop source array "${loop.sourceArrayPath}" does not exist in source schema.`,
        mappingId: loop.id,
        path: loop.sourceArrayPath,
      });
    }
    if (!findNodeByPath(mapping.target.schema, loop.targetArrayPath)) {
      issues.push({
        severity: 'error',
        code: 'MISSING_LOOP_TARGET',
        message: `Loop target array "${loop.targetArrayPath}" does not exist in target schema.`,
        mappingId: loop.id,
        path: loop.targetArrayPath,
      });
    }
  }

  const seenTargets = new Set<string>();
  for (const field of mapping.mappings) {
    if (seenTargets.has(field.targetPath)) {
      issues.push({
        severity: 'warning',
        code: 'DUPLICATE_TARGET',
        message: `Target path "${field.targetPath}" is mapped more than once.`,
        mappingId: field.id,
        path: field.targetPath,
      });
    }
    seenTargets.add(field.targetPath);

    if (!findNodeByPath(mapping.target.schema, field.targetPath)) {
      issues.push({
        severity: 'error',
        code: 'MISSING_TARGET_PATH',
        message: `Target path "${field.targetPath}" does not exist in target schema.`,
        mappingId: field.id,
        path: field.targetPath,
      });
    }

    if (field.sourcePaths.length === 0 && !field.expression?.trim()) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_MAPPING_SOURCE',
        message: `Mapping for "${field.targetPath}" has neither source paths nor an inline expression.`,
        mappingId: field.id,
        path: field.targetPath,
      });
    }

    for (const sp of field.sourcePaths) {
      if (!findNodeByPath(mapping.source.schema, sp)) {
        issues.push({
          severity: 'error',
          code: 'MISSING_SOURCE_PATH',
          message: `Source path "${sp}" does not exist in source schema.`,
          mappingId: field.id,
          path: sp,
        });
      }
    }

    for (const arrayAncestor of getArrayAncestorPaths(field.targetPath)) {
      if (!loopByTarget.has(arrayAncestor)) {
        issues.push({
          severity: 'warning',
          code: 'UNBOUND_TARGET_ARRAY',
          message: `Field "${field.targetPath}" is inside target array "${arrayAncestor}", which has no loop binding.`,
          mappingId: field.id,
          path: arrayAncestor,
        });
      }
    }
  }

  if (isXmlMimeType(mapping.target.mimeType)) {
    const rootElements = (mapping.target.schema.children ?? []).filter(c => c.kind === 'element');
    if (rootElements.length > 1) {
      issues.push({
        severity: 'warning',
        code: 'XML_MULTIPLE_ROOTS',
        message: 'XML target schema has multiple top-level elements; valid XML output requires a single root element.',
      });
    }
  }

  return issues;
}
