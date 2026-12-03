import {
  generateSampleFromSchema,
  normalizeSchema,
  parseCsvSample,
  parseJsonSample,
  parseJsonSchema,
  parseXmlSample,
  parseXsdSchema,
  parseYamlSample,
} from './schema-normalizer';
import { findNodeByPath } from '../path-utils';

describe('schema-normalizer', () => {
  it('normalizes sample JSON with nested objects and merged array item shapes', () => {
    const sample = JSON.stringify({
      orderId: 'ORD-1',
      total: 49.95,
      paid: true,
      customer: { name: 'Acme' },
      items: [
        { sku: 'A1', qty: 2 },
        { sku: 'B2', qty: 1, discount: 5 },
      ],
    });

    const root = parseJsonSample(sample, 'src');
    expect(root.type).toBe('object');
    expect(findNodeByPath(root, 'orderId')?.type).toBe('string');
    expect(findNodeByPath(root, 'total')?.type).toBe('number');
    expect(findNodeByPath(root, 'paid')?.type).toBe('boolean');
    expect(findNodeByPath(root, 'customer/name')?.type).toBe('string');
    expect(findNodeByPath(root, 'items[]')?.type).toBe('array');
    expect(findNodeByPath(root, 'items[]/sku')?.type).toBe('string');
    expect(findNodeByPath(root, 'items[]/discount')?.type).toBe('number');
  });

  it('normalizes JSON Schema with $ref and required flags', () => {
    const schema = JSON.stringify({
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', example: '123' },
        customer: { $ref: '#/$defs/Customer' },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sku: { type: 'string' },
              qty: { type: 'integer' },
            },
          },
        },
      },
      $defs: {
        Customer: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string' },
          },
        },
      },
    });

    const root = parseJsonSchema(schema, 'tgt');
    expect(findNodeByPath(root, 'id')?.required).toBe(true);
    expect(findNodeByPath(root, 'id')?.sampleValue).toBe('123');
    expect(findNodeByPath(root, 'customer/name')?.required).toBe(true);
    expect(findNodeByPath(root, 'lines[]/qty')?.type).toBe('number');
  });

  it('normalizes sample XML into a BadgerFish-free tree with attributes, namespaces, and repeated elements', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <ns1:Order xmlns:ns1="http://example.com/order" id="123">
        <!-- sample comment -->
        <ns1:Total>50.00</ns1:Total>
        <ns1:Items>
          <ns1:Item sku="A1"><ns1:Qty>2</ns1:Qty></ns1:Item>
          <ns1:Item sku="B2"><ns1:Qty>3</ns1:Qty></ns1:Item>
        </ns1:Items>
      </ns1:Order>`;

    const root = parseXmlSample(xml, 'src');
    const order = findNodeByPath(root, 'ns1:Order');
    expect(order?.kind).toBe('element');
    expect(order?.namespace).toBe('http://example.com/order');
    expect(order?.namespaces).toEqual({ ns1: 'http://example.com/order' });

    const idAttr = findNodeByPath(root, 'ns1:Order/@id');
    expect(idAttr?.kind).toBe('attribute');
    expect(idAttr?.sampleValue).toBe('123');

    const total = findNodeByPath(root, 'ns1:Order/ns1:Total');
    expect(total?.kind).toBe('element');
    expect(total?.type).toBe('number');

    const items = findNodeByPath(root, 'ns1:Order/ns1:Items/ns1:Item[]');
    expect(items?.type).toBe('array');
    expect(findNodeByPath(root, 'ns1:Order/ns1:Items/ns1:Item[]/@sku')?.kind).toBe('attribute');
    expect(findNodeByPath(root, 'ns1:Order/ns1:Items/ns1:Item[]/ns1:Qty')?.type).toBe('number');
  });

  it('normalizes XSD with complexType references, attributes, and maxOccurs unbounded', () => {
    const xsd = `
      <xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="http://example.com/inv">
        <xs:element name="Invoice" type="InvoiceType"/>
        <xs:complexType name="InvoiceType">
          <xs:sequence>
            <xs:element name="Amount" type="xs:decimal"/>
            <xs:element name="Line" maxOccurs="unbounded">
              <xs:complexType>
                <xs:sequence>
                  <xs:element name="Code" type="xs:string"/>
                </xs:sequence>
              </xs:complexType>
            </xs:element>
          </xs:sequence>
          <xs:attribute name="currency" type="xs:string" use="required"/>
        </xs:complexType>
      </xs:schema>`;

    const root = parseXsdSchema(xsd, 'src');
    const invoice = findNodeByPath(root, 'Invoice');
    expect(invoice?.namespaces).toEqual({ $: 'http://example.com/inv' });
    expect(findNodeByPath(root, 'Invoice/@currency')?.kind).toBe('attribute');
    expect(findNodeByPath(root, 'Invoice/@currency')?.required).toBe(true);
    expect(findNodeByPath(root, 'Invoice/Amount')?.type).toBe('number');
    expect(findNodeByPath(root, 'Invoice/Line[]/Code')?.type).toBe('string');
  });

  it('normalizes CSV headers and sample row', () => {
    const csv = 'id,name,amount,active\n101,Widget,19.99,true';
    const root = parseCsvSample(csv, 'src');
    expect(root.path).toBe('[]');
    expect(root.type).toBe('array');
    expect(findNodeByPath(root, '[]/id')?.type).toBe('number');
    expect(findNodeByPath(root, '[]/name')?.type).toBe('string');
    expect(findNodeByPath(root, '[]/amount')?.type).toBe('number');
    expect(findNodeByPath(root, '[]/active')?.type).toBe('boolean');
  });

  it('normalizes YAML samples via normalizeSchema', () => {
    const yaml = `
orderId: ORD-9
total: 120.5
items:
  - sku: X1
    qty: 4
`;
    const root = normalizeSchema(yaml, 'sample-yaml', 'src');
    expect(findNodeByPath(root, 'orderId')?.sampleValue).toBe('ORD-9');
    expect(findNodeByPath(root, 'total')?.type).toBe('number');
    expect(findNodeByPath(root, 'items[]/sku')?.sampleValue).toBe('X1');
    expect(findNodeByPath(root, 'items[]/qty')?.type).toBe('number');
  });

  it('generates sample payloads for JSON, XML, CSV, and YAML from normalized schemas', () => {
    const xmlSchema = parseXmlSample('<Order id="123"><Total>50</Total></Order>');
    const xmlOut = generateSampleFromSchema(xmlSchema, 'application/xml');
    expect(xmlOut).toContain('<Order id="123">');
    expect(xmlOut).toContain('<Total>50</Total>');

    const csvSchema = parseCsvSample('sku,qty\nA1,2');
    expect(generateSampleFromSchema(csvSchema, 'application/csv')).toBe('sku,qty\nA1,2');

    const yamlSchema = parseYamlSample('id: 1\nname: test');
    expect(generateSampleFromSchema(yamlSchema, 'application/x-yaml')).toContain('id: 1');
  });
});
