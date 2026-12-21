import { normalizeSchema, SchemaInputFormat, SchemaNode, SupportedMimeType } from '@assimbly/mapper-core';

export interface SchemaModalResult {
  mimeType: SupportedMimeType;
  schema: SchemaNode;
  rawSample?: string;
}

interface PresetSample {
  label: string;
  mimeType: SupportedMimeType;
  format: SchemaInputFormat;
  content: string;
}

const PRESETS: readonly PresetSample[] = [
  {
    label: 'Order XML',
    mimeType: 'application/xml',
    format: 'sample-xml',
    content: `<Order id="123">
  <Total>50.00</Total>
  <Customer>
    <FirstName>Jane</FirstName>
    <LastName>Doe</LastName>
  </Customer>
  <Items>
    <Item sku="A1"><Qty>2</Qty><Price>15.00</Price></Item>
    <Item sku="B2"><Qty>1</Qty><Price>20.00</Price></Item>
  </Items>
</Order>`,
  },
  {
    label: 'Order JSON',
    mimeType: 'application/json',
    format: 'sample-json',
    content: JSON.stringify(
      {
        orderId: '123',
        total: 50.0,
        customerName: 'Jane Doe',
        lines: [{ code: 'A1', quantity: 2, amount: 30.0 }],
      },
      null,
      2,
    ),
  },
  {
    label: 'Products CSV',
    mimeType: 'application/csv',
    format: 'csv-headers',
    content: 'sku,name,price,qty\nA1,Widget,15.00,2\nB2,Gadget,20.00,1',
  },
  {
    label: 'Order YAML',
    mimeType: 'application/x-yaml',
    format: 'sample-yaml',
    content: `orderId: "123"\ntotal: 50.0\ncustomer:\n  name: Jane Doe\nitems:\n  - sku: A1\n    qty: 2`,
  },
];

function defaultFormatForMime(mimeType: string): SchemaInputFormat {
  const lower = mimeType.toLowerCase();
  if (lower.includes('xml')) {
    return 'sample-xml';
  }
  if (lower.includes('csv')) {
    return 'csv-headers';
  }
  if (lower.includes('yaml') || lower.includes('yml')) {
    return 'sample-yaml';
  }
  return 'sample-json';
}

export interface DetectedFormat {
  mimeType: SupportedMimeType;
  format: SchemaInputFormat;
}

const XSD_NAMESPACE = 'http://www.w3.org/2001/XMLSchema';

/** A `key:` or `key: value` line, as in YAML; also tells a CSV header apart from a YAML line that holds commas. */
function isKeyLine(line: string): boolean {
  let text = line.trim();
  if (text.startsWith('- ')) {
    text = text.slice(2);
  }
  const colon = text.indexOf(':');
  return colon > 0 && !text.startsWith('#') && (colon === text.length - 1 || text[colon + 1] === ' ');
}

/** The start tag of the root element, after any XML declaration, comments and DOCTYPE. */
function xmlRootStartTag(xml: string): string | undefined {
  let rest = xml;
  while (rest.startsWith('<?') || rest.startsWith('<!')) {
    const closer = rest.startsWith('<!--') ? '-->' : '>';
    const end = rest.indexOf(closer);
    if (end < 0) {
      return undefined;
    }
    rest = rest.slice(end + closer.length).trimStart();
  }
  const end = rest.indexOf('>');
  return rest.startsWith('<') && end > 0 ? rest.slice(1, end) : undefined;
}

function isJsonSchema(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return '$schema' in value || ('type' in value && 'properties' in value);
}

function isXsd(xml: string): boolean {
  const startTag = xmlRootStartTag(xml);
  if (!startTag) {
    return false;
  }
  const name = startTag.split(/[\s/]/)[0];
  const colon = name.indexOf(':');
  if (name.slice(colon + 1) !== 'schema') {
    return false;
  }
  const prefix = colon > 0 ? name.slice(0, colon) : '';
  // The quote after the namespace keeps XMLSchema-instance, which plain samples declare, from counting
  return prefix === 'xs' || prefix === 'xsd' || startTag.includes(`${XSD_NAMESPACE}"`) || startTag.includes(`${XSD_NAMESPACE}'`);
}

/**
 * Tells from the pasted text which format it is, so a first-time user does not have to pick it before pasting.
 * Returns undefined when it cannot tell, which leaves the user's choice as it is.
 */
export function detectPastedFormat(text: string): DetectedFormat | undefined {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
    return { mimeType: 'application/json', format: isJsonSchema(parsed) ? 'json-schema' : 'sample-json' };
  }
  if (trimmed.startsWith('<')) {
    return { mimeType: 'application/xml', format: isXsd(trimmed) ? 'xsd' : 'sample-xml' };
  }
  const lines = trimmed.split('\n');
  const firstLine = lines[0];
  if ((firstLine.includes(',') || firstLine.includes(';') || firstLine.includes('\t')) && !isKeyLine(firstLine)) {
    return { mimeType: 'application/csv', format: 'csv-headers' };
  }
  if (lines.some(isKeyLine)) {
    return { mimeType: 'application/x-yaml', format: 'sample-yaml' };
  }
  return undefined;
}

export function renderSchemaModal(
  side: 'source' | 'target',
  currentMimeType: SupportedMimeType,
  onApply: (result: SchemaModalResult) => void,
  onCancel: () => void,
): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.addEventListener('click', ev => {
    if (ev.target === backdrop) {
      onCancel();
    }
  });

  const card = document.createElement('div');
  card.className = 'modal-card';

  const head = document.createElement('div');
  head.className = 'modal-card__head';
  head.innerHTML = `<span>Load sample for ${side === 'source' ? 'Source' : 'Target'}</span>`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'm-btn m-btn--sm';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.addEventListener('click', onCancel);
  head.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-card__body';

  // Quick presets row
  const presetRow = document.createElement('div');
  presetRow.className = 'mapper-bar__group';
  const presetLabel = document.createElement('span');
  presetLabel.className = 'field-label';
  presetLabel.textContent = 'Examples:';
  presetRow.appendChild(presetLabel);

  const controlsRow = document.createElement('div');
  controlsRow.className = 'modal-row';

  const mimeGroup = document.createElement('div');
  mimeGroup.className = 'field-group';
  mimeGroup.innerHTML = '<label class="field-label">Format</label>';
  const mimeSelect = document.createElement('select');
  mimeSelect.className = 'm-select';
  const mimes: { value: SupportedMimeType; label: string }[] = [
    { value: 'application/json', label: 'JSON' },
    { value: 'application/xml', label: 'XML' },
    { value: 'application/csv', label: 'CSV' },
    { value: 'application/x-yaml', label: 'YAML' },
  ];
  for (const m of mimes) {
    const opt = document.createElement('option');
    opt.value = m.value;
    opt.textContent = m.label;
    if (m.value === currentMimeType) {
      opt.selected = true;
    }
    mimeSelect.appendChild(opt);
  }
  mimeGroup.appendChild(mimeSelect);

  const formatGroup = document.createElement('div');
  formatGroup.className = 'field-group';
  formatGroup.innerHTML = '<label class="field-label">Pasted as</label>';
  const formatSelect = document.createElement('select');
  formatSelect.className = 'm-select';
  const formats: { value: SchemaInputFormat; label: string }[] = [
    { value: 'sample-json', label: 'Sample JSON' },
    { value: 'json-schema', label: 'JSON Schema' },
    { value: 'sample-xml', label: 'Sample XML' },
    { value: 'xsd', label: 'XML Schema (XSD)' },
    { value: 'csv-headers', label: 'Sample CSV (header line first)' },
    { value: 'sample-yaml', label: 'Sample YAML' },
  ];
  const initialFormat = defaultFormatForMime(currentMimeType);
  for (const f of formats) {
    const opt = document.createElement('option');
    opt.value = f.value;
    opt.textContent = f.label;
    if (f.value === initialFormat) {
      opt.selected = true;
    }
    formatSelect.appendChild(opt);
  }
  formatGroup.appendChild(formatSelect);

  mimeSelect.addEventListener('change', () => {
    formatSelect.value = defaultFormatForMime(mimeSelect.value);
  });

  controlsRow.appendChild(mimeGroup);
  controlsRow.appendChild(formatGroup);

  const textGroup = document.createElement('div');
  textGroup.className = 'field-group';
  const textHeader = document.createElement('div');
  textHeader.className = 'preview-col__head';
  textHeader.innerHTML = '<label class="field-label">Paste a sample message, or a schema</label>';

  const fileLabel = document.createElement('label');
  fileLabel.className = 'm-btn m-btn--sm';
  fileLabel.textContent = 'Upload File';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,.xml,.xsd,.csv,.yaml,.yml,.txt';
  fileInput.style.display = 'none';
  fileLabel.appendChild(fileInput);
  textHeader.appendChild(fileLabel);

  const textarea = document.createElement('textarea');
  textarea.className = 'm-textarea m-textarea--mono';
  textarea.rows = 10;
  textarea.placeholder = 'For example JSON, XML, CSV or YAML. A schema (JSON Schema or XSD) works too.';

  const errorEl = document.createElement('div');
  errorEl.className = 'error-box';
  errorEl.style.display = 'none';

  // Runs only when the text changes, so a select the user set by hand holds until then
  const followPastedText = (): void => {
    const detected = detectPastedFormat(textarea.value);
    if (detected) {
      mimeSelect.value = detected.mimeType;
      formatSelect.value = detected.format;
    }
    errorEl.style.display = 'none';
  };
  textarea.addEventListener('input', followPastedText);

  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'm-btn m-btn--sm';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      mimeSelect.value = preset.mimeType;
      formatSelect.value = preset.format;
      textarea.value = preset.content;
      errorEl.style.display = 'none';
    });
    presetRow.appendChild(btn);
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      textarea.value = typeof reader.result === 'string' ? reader.result : '';
      followPastedText();
    };
    reader.readAsText(file);
  });

  textGroup.appendChild(textHeader);
  textGroup.appendChild(textarea);

  body.appendChild(presetRow);
  body.appendChild(textGroup);
  // Below the text, as the selects now confirm what was detected rather than ask up front
  body.appendChild(controlsRow);
  body.appendChild(errorEl);

  const foot = document.createElement('div');
  foot.className = 'modal-card__foot';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'm-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onCancel);

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'm-btn m-btn--primary';
  applyBtn.textContent = 'Apply';
  applyBtn.addEventListener('click', () => {
    const raw = textarea.value.trim();
    if (!raw) {
      errorEl.textContent = 'Paste a sample message first.';
      errorEl.style.display = 'block';
      return;
    }
    try {
      const fmt = formatSelect.value as SchemaInputFormat;
      const mimeType = mimeSelect.value as SupportedMimeType;
      const idPrefix = side === 'source' ? 'src' : 'tgt';
      const schema = normalizeSchema(raw, fmt, idPrefix);
      const isSample = fmt === 'sample-json' || fmt === 'sample-xml' || fmt === 'csv-headers' || fmt === 'sample-yaml';
      onApply({ mimeType, schema, rawSample: isSample ? raw : undefined });
    } catch (err) {
      // The parser's own message stays below for whoever needs the detail
      const pastedAs = formatSelect.selectedOptions[0]?.textContent ?? formatSelect.value;
      const detail = err instanceof Error ? err.message : String(err);
      errorEl.textContent = `This can't be read as ${pastedAs}. Check the text, or the choices under it.\n${detail}`;
      errorEl.style.display = 'block';
    }
  });

  foot.appendChild(cancelBtn);
  foot.appendChild(applyBtn);

  card.appendChild(head);
  card.appendChild(body);
  card.appendChild(foot);
  backdrop.appendChild(card);
  return backdrop;
}
