import { generateDataSonnet } from './datasonnet-generator';
import { parseCsvSample, parseJsonSample, parseXmlSample } from '../parsers/schema-normalizer';
import { MappingDefinition } from '../types';
import { validateMapping } from '../validator';

describe('generateDataSonnet', () => {
  it('compiles XML -> JSON with BadgerFish attributes, leaf text ($), and automatic number coercion', () => {
    const mapping: MappingDefinition = {
      version: '1.0',
      source: {
        mimeType: 'application/xml',
        schema: parseXmlSample('<Order id="123"><Total>50.00</Total><Customer><Name>Acme</Name></Customer></Order>', 'src'),
      },
      target: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"orderId":"","total":0,"customerName":""}', 'tgt'),
      },
      mode: 'visual',
      mappings: [
        { id: 'm1', targetPath: 'orderId', sourcePaths: ['Order/@id'] },
        { id: 'm2', targetPath: 'total', sourcePaths: ['Order/Total'] },
        { id: 'm3', targetPath: 'customerName', sourcePaths: ['Order/Customer/Name'] },
      ],
    };

    expect(validateMapping(mapping)).toEqual([]);

    const script = generateDataSonnet(mapping);
    expect(script).toContain('output application/json');
    expect(script).toContain('input payload application/xml');
    expect(script).toContain('orderId: payload.Order["@id"]');
    expect(script).toContain('total: _num(payload.Order.Total["$"])');
    expect(script).toContain('customerName: payload.Order.Customer.Name["$"]');
  });

  it('compiles JSON -> XML with @xmlns declarations, attributes, and BadgerFish "$" leaves', () => {
    const mapping: MappingDefinition = {
      version: '1.0',
      source: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"orderId":"123","total":50.0}', 'src'),
      },
      target: {
        mimeType: 'application/xml',
        schema: parseXmlSample(
          '<ns1:OrderOut xmlns:ns1="http://example.com/order" id="123"><ns1:Total>50</ns1:Total></ns1:OrderOut>',
          'tgt',
        ),
      },
      mode: 'visual',
      mappings: [
        { id: 'm1', targetPath: 'ns1:OrderOut/@id', sourcePaths: ['orderId'] },
        { id: 'm2', targetPath: 'ns1:OrderOut/ns1:Total', sourcePaths: ['total'] },
      ],
    };

    const script = generateDataSonnet(mapping);
    expect(script).toContain('output application/xml');
    expect(script).toContain('"@xmlns": {');
    expect(script).toContain('ns1: "http://example.com/order"');
    expect(script).toContain('"@id": payload.orderId');
    expect(script).toContain('"ns1:Total": {\n      "$": std.toString(payload.total)\n    }');
  });

  it('compiles XML -> JSON array loops using _arr helper, loop variable scoping, and filter conditions', () => {
    const mapping: MappingDefinition = {
      version: '1.0',
      source: {
        mimeType: 'application/xml',
        schema: parseXmlSample(
          '<Order id="123"><Items><Item><Sku>A1</Sku><Qty>2</Qty></Item><Item><Sku>B2</Sku><Qty>5</Qty></Item></Items></Order>',
          'src',
        ),
      },
      target: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"orderId":"","lines":[{"code":"","quantity":0}]}', 'tgt'),
      },
      mode: 'visual',
      loops: [
        {
          id: 'l1',
          targetArrayPath: 'lines[]',
          sourceArrayPath: 'Order/Items/Item[]',
          itemVar: 'item',
          condition: '_num(item.Qty["$"]) > 0',
        },
      ],
      mappings: [
        { id: 'm1', targetPath: 'orderId', sourcePaths: ['Order/@id'] },
        { id: 'm2', targetPath: 'lines[]/code', sourcePaths: ['Order/Items/Item[]/Sku'] },
        { id: 'm3', targetPath: 'lines[]/quantity', sourcePaths: ['Order/Items/Item[]/Qty'] },
      ],
    };

    const script = generateDataSonnet(mapping);
    expect(script).toContain('local _arr(v) =');
    expect(script).toContain('for item in _arr(payload.Order.Items.Item) if _num(item.Qty["$"]) > 0');
    expect(script).toContain('code: item.Sku["$"]');
    expect(script).toContain('quantity: _num(item.Qty["$"])');
  });

  it('compiles N-to-1 transforms (concat, math, dateFormat), conditional guards, and inline expressions', () => {
    const mapping: MappingDefinition = {
      version: '1.0',
      source: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"first":"Jane","last":"Doe","price":10,"qty":3,"created":"2026-01-15T10:00:00Z"}', 'src'),
      },
      target: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"fullName":"","lineTotal":0,"date":"","custom":""}', 'tgt'),
      },
      mode: 'visual',
      mappings: [
        {
          id: 'm1',
          targetPath: 'fullName',
          sourcePaths: ['first', 'last'],
          transform: { kind: 'concat', params: { separator: ' ' } },
        },
        {
          id: 'm2',
          targetPath: 'lineTotal',
          sourcePaths: ['price', 'qty'],
          transform: { kind: 'math', params: { operator: '*' } },
          condition: 'payload.qty > 0',
        },
        {
          id: 'm3',
          targetPath: 'date',
          sourcePaths: ['created'],
          transform: { kind: 'dateFormat', params: { inputFormat: "yyyy-MM-dd'T'HH:mm:ss'Z'", outputFormat: 'yyyy-MM-dd' } },
        },
        {
          id: 'm4',
          targetPath: 'custom',
          sourcePaths: ['first'],
          expression: 'std.asciiUpper(payload.first)',
        },
      ],
    };

    const script = generateDataSonnet(mapping);
    expect(script).toContain('fullName: std.join(" ", [std.toString(payload.first), std.toString(payload.last)])');
    expect(script).toContain('[if payload.qty > 0 then "lineTotal"]: _num(payload.price) * _num(payload.qty)');
    expect(script).toContain(
      'date: ds.zoneddatetime.format(ds.datetime.parse(payload.created, "yyyy-MM-dd\'T\'HH:mm:ss\'Z\'").toISO(), "yyyy-MM-dd")',
    );
    expect(script).toContain('custom: std.asciiUpper(payload.first)');
  });

  it('compiles CSV -> JSON and JSON -> CSV top-level array comprehensions', () => {
    const csvToJson: MappingDefinition = {
      version: '1.0',
      source: {
        mimeType: 'application/csv',
        schema: parseCsvSample('sku,qty\nA1,2', 'src'),
      },
      target: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"rows":[{"code":"","count":0}]}', 'tgt'),
      },
      mode: 'visual',
      loops: [{ id: 'l1', targetArrayPath: 'rows[]', sourceArrayPath: '[]', itemVar: 'row' }],
      mappings: [
        { id: 'm1', targetPath: 'rows[]/code', sourcePaths: ['[]/sku'] },
        { id: 'm2', targetPath: 'rows[]/count', sourcePaths: ['[]/qty'] },
      ],
    };

    const script = generateDataSonnet(csvToJson);
    expect(script).toContain('for row in payload');
    expect(script).toContain('code: row.sku');
    expect(script).toContain('count: _num(row.qty)');
  });

  it('returns rawScript untouched when mode is code (eject to code)', () => {
    const mapping: MappingDefinition = {
      version: '1.0',
      source: { mimeType: 'application/json', schema: parseJsonSample('{}') },
      target: { mimeType: 'application/json', schema: parseJsonSample('{}') },
      mode: 'code',
      rawScript: '/** DataSonnet\nversion=2.0\noutput application/json\n*/\n{ ok: true }\n',
      mappings: [],
    };
    expect(generateDataSonnet(mapping)).toBe(mapping.rawScript);
  });
});
