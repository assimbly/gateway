import { TransformKind, TransformSpec } from '../types';

export interface TransformParamMeta {
  key: string;
  label: string;
  placeholder: string;
  defaultValue: string;
  options?: readonly string[];
}

export interface TransformMetadata {
  kind: TransformKind;
  label: string;
  description: string;
  minSources: number;
  maxSources: number;
  params: readonly TransformParamMeta[];
}

/** UI-agnostic metadata catalog describing every built-in structured transform. */
export const TRANSFORM_CATALOG: readonly TransformMetadata[] = [
  {
    kind: 'concat',
    label: 'Concatenate',
    description: 'Join multiple source fields into a single string with an optional separator.',
    minSources: 1,
    maxSources: 10,
    params: [{ key: 'separator', label: 'Separator', placeholder: 'e.g. " " or "-"', defaultValue: ' ' }],
  },
  {
    kind: 'dateFormat',
    label: 'Date Format',
    description: 'Convert a date/timestamp string from an input format to an output format.',
    minSources: 1,
    maxSources: 1,
    params: [
      { key: 'inputFormat', label: 'Input format', placeholder: "yyyy-MM-dd'T'HH:mm:ss'Z'", defaultValue: "yyyy-MM-dd'T'HH:mm:ss'Z'" },
      { key: 'outputFormat', label: 'Output format', placeholder: 'yyyy-MM-dd', defaultValue: 'yyyy-MM-dd' },
    ],
  },
  {
    kind: 'math',
    label: 'Math Operation',
    description: 'Apply an arithmetic operation (+, -, *, /) across source fields or a constant operand.',
    minSources: 1,
    maxSources: 10,
    params: [
      { key: 'operator', label: 'Operator', placeholder: '+', defaultValue: '+', options: ['+', '-', '*', '/'] },
      { key: 'operand', label: 'Constant (optional)', placeholder: 'e.g. 100', defaultValue: '' },
    ],
  },
  {
    kind: 'upper',
    label: 'Uppercase',
    description: 'Convert text to uppercase.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'lower',
    label: 'Lowercase',
    description: 'Convert text to lowercase.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'trim',
    label: 'Trim',
    description: 'Remove leading and trailing whitespace.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'toNumber',
    label: 'To Number',
    description: 'Convert a string value into a JSON number.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'toString',
    label: 'To String',
    description: 'Convert any value into a string.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'toBoolean',
    label: 'To Boolean',
    description: 'Convert a value into a boolean.',
    minSources: 1,
    maxSources: 1,
    params: [],
  },
  {
    kind: 'defaultValue',
    label: 'Default Value',
    description: 'Use a fallback literal when the source field is null or empty.',
    minSources: 1,
    maxSources: 1,
    params: [{ key: 'fallback', label: 'Fallback value', placeholder: 'e.g. N/A', defaultValue: '' }],
  },
];

export interface TransformCompileResult {
  expression: string;
  needsNumHelper: boolean;
  needsBoolHelper: boolean;
}

/** Compiles a structured TransformSpec and resolved source expressions into a DataSonnet expression. */
export function compileTransform(transform: TransformSpec, sourceExprs: string[]): TransformCompileResult {
  const first = sourceExprs[0] ?? 'null';
  const params = transform.params ?? {};

  switch (transform.kind) {
    case 'concat': {
      const separator = String(params['separator'] ?? ' ');
      if (sourceExprs.length <= 1) {
        return { expression: `std.toString(${first})`, needsNumHelper: false, needsBoolHelper: false };
      }
      const items = sourceExprs.map(e => `std.toString(${e})`).join(', ');
      return {
        expression: `std.join(${JSON.stringify(separator)}, [${items}])`,
        needsNumHelper: false,
        needsBoolHelper: false,
      };
    }

    case 'dateFormat': {
      const inputFormat = String(params['inputFormat'] ?? '').trim();
      const outputFormat = String(params['outputFormat'] ?? 'yyyy-MM-dd');
      const parsedExpr = inputFormat ? `ds.datetime.parse(${first}, ${JSON.stringify(inputFormat)}).toISO()` : first;
      return {
        expression: `ds.zoneddatetime.format(${parsedExpr}, ${JSON.stringify(outputFormat)})`,
        needsNumHelper: false,
        needsBoolHelper: false,
      };
    }

    case 'math': {
      const rawOp = String(params['operator'] ?? '+');
      const op = rawOp === '-' || rawOp === '*' || rawOp === '/' ? rawOp : '+';
      const numericOperands = sourceExprs.map(e => `_num(${e})`);
      const constantRaw = params['operand'];
      if (constantRaw !== undefined && String(constantRaw).trim() !== '') {
        const parsed = Number(constantRaw);
        if (Number.isFinite(parsed)) {
          numericOperands.push(String(parsed));
        }
      }
      if (numericOperands.length === 0) {
        return { expression: '0', needsNumHelper: false, needsBoolHelper: false };
      }
      if (numericOperands.length === 1) {
        return { expression: numericOperands[0], needsNumHelper: true, needsBoolHelper: false };
      }
      return {
        expression: numericOperands.join(` ${op} `),
        needsNumHelper: true,
        needsBoolHelper: false,
      };
    }

    case 'upper':
      return { expression: `std.asciiUpper(std.toString(${first}))`, needsNumHelper: false, needsBoolHelper: false };

    case 'lower':
      return { expression: `std.asciiLower(std.toString(${first}))`, needsNumHelper: false, needsBoolHelper: false };

    case 'trim':
      return { expression: `std.stripChars(std.toString(${first}), ' \\t\\r\\n')`, needsNumHelper: false, needsBoolHelper: false };

    case 'toNumber':
      return { expression: `_num(${first})`, needsNumHelper: true, needsBoolHelper: false };

    case 'toString':
      return { expression: `std.toString(${first})`, needsNumHelper: false, needsBoolHelper: false };

    case 'toBoolean':
      return { expression: `_bool(${first})`, needsNumHelper: false, needsBoolHelper: true };

    case 'defaultValue': {
      const fallback = params['fallback'] ?? '';
      return {
        expression: `if ${first} != null && ${first} != '' then ${first} else ${JSON.stringify(fallback)}`,
        needsNumHelper: false,
        needsBoolHelper: false,
      };
    }
  }
}
