import { detectPastedFormat, renderSchemaModal } from './schema-modal';

describe('detectPastedFormat', () => {
  it('tells a JSON sample from a JSON Schema', () => {
    expect(detectPastedFormat('  {"orderId": "123", "total": 50}')).toEqual({ mimeType: 'application/json', format: 'sample-json' });
    expect(detectPastedFormat('[{"code": "A1"}]')).toEqual({ mimeType: 'application/json', format: 'sample-json' });
    expect(detectPastedFormat('{"$schema": "https://json-schema.org/draft/2020-12/schema"}')).toEqual({
      mimeType: 'application/json',
      format: 'json-schema',
    });
    expect(detectPastedFormat('{"type": "object", "properties": {"id": {"type": "string"}}}')).toEqual({
      mimeType: 'application/json',
      format: 'json-schema',
    });
    // A sample that merely has a "type" field is still a sample
    expect(detectPastedFormat('{"type": "invoice", "id": 1}')?.format).toBe('sample-json');
  });

  it('tells an XML sample from an XSD', () => {
    expect(detectPastedFormat('<?xml version="1.0"?>\n<Order id="1"><Total>5</Total></Order>')).toEqual({
      mimeType: 'application/xml',
      format: 'sample-xml',
    });
    expect(detectPastedFormat('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"></xs:schema>')?.format).toBe('xsd');
    expect(detectPastedFormat('<?xml version="1.0"?>\n<!-- order --><xsd:schema xmlns:xsd="x"/>')?.format).toBe('xsd');
    expect(detectPastedFormat('<schema xmlns="http://www.w3.org/2001/XMLSchema"><element name="a"/></schema>')?.format).toBe('xsd');
    // XMLSchema-instance is declared by plain samples too
    expect(detectPastedFormat('<schema xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><a/></schema>')?.format).toBe('sample-xml');
  });

  it('recognises CSV and YAML', () => {
    expect(detectPastedFormat('sku,name,price\nA1,Widget,15.00')).toEqual({ mimeType: 'application/csv', format: 'csv-headers' });
    expect(detectPastedFormat('sku;name;price')?.format).toBe('csv-headers');
    expect(detectPastedFormat('sku\tname\tprice')?.format).toBe('csv-headers');
    expect(detectPastedFormat('orderId: "123"\ncustomer:\n  name: Jane Doe')).toEqual({
      mimeType: 'application/x-yaml',
      format: 'sample-yaml',
    });
    // A YAML line that holds commas is not a CSV header
    expect(detectPastedFormat('tags: a, b, c')?.format).toBe('sample-yaml');
  });

  it('leaves unrecognised text undecided', () => {
    expect(detectPastedFormat('')).toBeUndefined();
    expect(detectPastedFormat('hello')).toBeUndefined();
    expect(detectPastedFormat('{"orderId": ')).toBeUndefined();
    expect(detectPastedFormat('see https://example.com')).toBeUndefined();
  });
});

describe('renderSchemaModal', () => {
  function open(onApply = jest.fn()) {
    const modal = renderSchemaModal('source', 'application/xml', onApply, jest.fn());
    document.body.appendChild(modal);
    const [formatSelect, pastedAsSelect] = Array.from(modal.querySelectorAll('select'));
    const textarea = modal.querySelector('textarea')!;
    const type = (text: string): void => {
      textarea.value = text;
      textarea.dispatchEvent(new Event('input'));
    };
    const button = (label: string): HTMLButtonElement => Array.from(modal.querySelectorAll('button')).find(b => b.textContent === label)!;
    return { modal, formatSelect, pastedAsSelect, textarea, type, button };
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('uses plain words and puts the text before the format choices', () => {
    const { modal, formatSelect, button } = open();
    expect(modal.querySelector('.modal-card__head')?.textContent).toContain('Load sample for Source');
    expect(button('Apply')).toBeDefined();
    const labels = Array.from(modal.querySelectorAll('.field-label')).map(l => l.textContent);
    expect(labels).toEqual(['Examples:', 'Paste a sample message, or a schema', 'Format', 'Pasted as']);
    expect(Array.from(formatSelect.options).map(o => o.textContent)).toEqual(['JSON', 'XML', 'CSV', 'YAML']);
  });

  it('sets both selects from pasted JSON', () => {
    const { formatSelect, pastedAsSelect, type } = open();
    type('{"orderId": "123"}');
    expect(formatSelect.value).toBe('application/json');
    expect(pastedAsSelect.value).toBe('sample-json');
  });

  it('keeps a select changed by hand until the text changes again', () => {
    const { formatSelect, pastedAsSelect, type } = open();
    type('{"orderId": "123"}');
    pastedAsSelect.value = 'json-schema';
    pastedAsSelect.dispatchEvent(new Event('change'));
    expect(pastedAsSelect.value).toBe('json-schema');

    type('{"$schema": "x"}');
    expect(pastedAsSelect.value).toBe('json-schema');
    type('<Order/>');
    expect(formatSelect.value).toBe('application/xml');
    expect(pastedAsSelect.value).toBe('sample-xml');
  });

  it('applies the pasted sample, and explains in plain words when it cannot be read', () => {
    const onApply = jest.fn();
    const { modal, type, button } = open(onApply);
    button('Apply').click();
    expect(modal.querySelector('.error-box')?.textContent).toBe('Paste a sample message first.');

    type('{"orderId": "123"}');
    button('Apply').click();
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'application/json', rawSample: '{"orderId": "123"}' }));

    // Hand-picked XML for JSON text cannot be read
    const pastedAs = modal.querySelectorAll('select')[1];
    pastedAs.value = 'sample-xml';
    button('Apply').click();
    expect(modal.querySelector('.error-box')?.textContent).toContain("This can't be read as Sample XML.");
  });
});
