import { createEmptyMapping, generateDataSonnet, MappingDefinition, parseJsonSample, parseXmlSample } from '@assimbly/mapper-core';

export interface IDataMapping {
  id?: number;
  name: string;
  description?: string | null;
  sourceMimeType: string;
  targetMimeType: string;
  mode: 'visual' | 'code';
  mappingIr: string;
  compiledScript?: string | null;
  sampleInput?: string | null;
  mappingCount?: number;
  integrationId?: number | null;
  lastModifiedDate?: string | null;
}

export function formatMimeBadge(mimeType: string | undefined | null): string {
  const lower = (mimeType ?? '').toLowerCase();
  if (lower.includes('xml')) {
    return 'XML';
  }
  if (lower.includes('csv')) {
    return 'CSV';
  }
  if (lower.includes('yaml') || lower.includes('yml')) {
    return 'YAML';
  }
  return 'JSON';
}

export function parseMappingIr(raw: string | undefined | null): MappingDefinition {
  if (!raw?.trim()) {
    return createEmptyMapping();
  }
  try {
    return JSON.parse(raw) as MappingDefinition;
  } catch {
    return createEmptyMapping();
  }
}

/** Starter XML -> JSON mapping IR so a new mapping opens with a ready-to-explore example or empty canvas. */
export function createStarterMapping(): { mapping: MappingDefinition; sampleInput: string; compiledScript: string } {
  const sampleInput = `<Order id="123">\n  <Total>50.00</Total>\n  <Customer>\n    <Name>Acme Corp</Name>\n  </Customer>\n</Order>`;
  const targetSample = JSON.stringify({ orderId: '123', total: 50.0, customerName: 'Acme Corp' }, null, 2);
  const mapping: MappingDefinition = {
    version: '1.0',
    source: {
      mimeType: 'application/xml',
      schema: parseXmlSample(sampleInput, 'src'),
    },
    target: {
      mimeType: 'application/json',
      schema: parseJsonSample(targetSample, 'tgt'),
    },
    mode: 'visual',
    loops: [],
    mappings: [
      { id: 'm1', targetPath: 'orderId', sourcePaths: ['Order/@id'] },
      { id: 'm2', targetPath: 'total', sourcePaths: ['Order/Total'] },
      { id: 'm3', targetPath: 'customerName', sourcePaths: ['Order/Customer/Name'] },
    ],
  };
  return {
    mapping,
    sampleInput,
    compiledScript: generateDataSonnet(mapping),
  };
}
