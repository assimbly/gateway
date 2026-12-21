import { MappingDefinition, parseJsonSample, parseXmlSample } from '@assimbly/mapper-core';

import {
  ASSIMBLY_DATA_MAPPER_TAG,
  AssimblyDataMapperElement,
  MappingChangeDetail,
  registerAssimblyDataMapper,
} from './assimbly-data-mapper';

describe('<assimbly-data-mapper> Web Component', () => {
  beforeAll(() => {
    registerAssimblyDataMapper();
  });

  function createSampleMapping(): MappingDefinition {
    return {
      version: '1.0',
      source: {
        mimeType: 'application/xml',
        schema: parseXmlSample('<Order id="123"><Total>50.00</Total></Order>', 'src'),
      },
      target: {
        mimeType: 'application/json',
        schema: parseJsonSample('{"orderId":"","total":0}', 'tgt'),
      },
      mode: 'visual',
      loops: [],
      mappings: [{ id: 'm1', targetPath: 'orderId', sourcePaths: ['Order/@id'] }],
    };
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('registers the custom element and renders source and target trees without BadgerFish "$"', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    const shadow = el.shadowRoot!;
    const sourceRows = shadow.querySelectorAll('.tree-row[data-side="source"]');
    const targetRows = shadow.querySelectorAll('.tree-row[data-side="target"]');

    expect(sourceRows.length).toBeGreaterThanOrEqual(3); // Order, @id, Total
    expect(targetRows.length).toBe(2); // orderId, total
    expect(shadow.textContent).not.toContain('["$"]');
    expect(shadow.textContent).toContain('@id');
    expect(shadow.textContent).toContain('Total');
  });

  it('renders the Link Editor tab with aligned Input -> Transform / Expression -> Output stages and keeps cursor focus while typing', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    // Reflect mapping-change right back into el.mapping as Angular does
    el.addEventListener('mapping-change', ev => {
      const detail = (ev as CustomEvent<MappingChangeDetail>).detail;
      el.mapping = detail.mapping;
    });

    const shadow = el.shadowRoot!;
    const tabLabels = Array.from(shadow.querySelectorAll('.inspector__tab')).map(b => b.textContent);
    expect(tabLabels).toContain('Link Editor');
    expect(tabLabels).not.toContain('Properties & Expression');

    // Select target row 'orderId'
    const targetRow = shadow.querySelector<HTMLElement>('.tree-row[data-side="target"][data-path="orderId"]');
    targetRow!.click();

    expect(shadow.querySelector('.link-stage--input')).not.toBeNull();
    expect(shadow.querySelector('.link-stage--transform')).not.toBeNull();
    expect(shadow.querySelector('.link-stage--output')).not.toBeNull();
    expect(shadow.querySelectorAll('.link-arrow')).toHaveLength(2);

    const exprInput = shadow.querySelector<HTMLInputElement>('input[data-field="inline-expression"]');
    expect(exprInput).not.toBeNull();
    exprInput!.focus();
    exprInput!.value = 'std.asciiUpper(payload.Order["@id"])';
    exprInput!.dispatchEvent(new Event('input', { bubbles: true }));

    // Same DOM input instance stays mounted (not destroyed by parent echo), preserving cursor/focus
    expect(shadow.querySelector('input[data-field="inline-expression"]')).toBe(exprInput);
    expect(el.mapping.mappings.find(m => m.targetPath === 'orderId')?.expression).toBe('std.asciiUpper(payload.Order["@id"])');
  });

  it('starts with the drawer closed, opens it on the Link Editor when a line is selected, and keeps it closed once the user closes it', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    const shadow = el.shadowRoot!;
    expect(shadow.querySelector('.inspector--collapsed')).not.toBeNull();
    expect(shadow.querySelector('.inspector__body')).toBeNull();
    expect(shadow.querySelector('.inspector__tab--active')).toBeNull();

    shadow.querySelector<HTMLElement>('.tree-row[data-side="target"][data-path="orderId"]')!.click();
    expect(shadow.querySelector('.inspector--collapsed')).toBeNull();
    expect(shadow.querySelector('.inspector__tab--active')?.textContent).toBe('Link Editor');

    Array.from(shadow.querySelectorAll<HTMLButtonElement>('.inspector button'))
      .find(b => b.textContent?.includes('Collapse'))!
      .click();
    expect(shadow.querySelector('.inspector--collapsed')).not.toBeNull();
    el.mapping = { ...createSampleMapping(), mappings: [] };
    expect(shadow.querySelector('.inspector--collapsed')).not.toBeNull();
  });

  it('labels the load button and the empty trees in plain words', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);

    const shadow = el.shadowRoot!;
    expect(shadow.querySelector('[data-action="load-source"]')?.textContent).toBe('Load sample');
    const empties = Array.from(shadow.querySelectorAll('.tree-empty')).map(e => e.textContent);
    expect(empties).toHaveLength(2);
    expect(empties[0]).toContain('a message that comes in');
    expect(empties[1]).toContain('the message you want to send out');
  });

  it('clears a selected mapping with the Delete key, but ignores Delete while typing in an input', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    const shadow = el.shadowRoot!;
    const targetRow = shadow.querySelector<HTMLElement>('.tree-row[data-side="target"][data-path="orderId"]');
    targetRow!.click();

    // Delete inside an input should NOT clear the mapping
    const exprInput = shadow.querySelector<HTMLInputElement>('input[data-field="inline-expression"]')!;
    exprInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, composed: true }));
    expect(el.mapping.mappings).toHaveLength(1);

    // Delete on window outside editable fields clears the selected mapping
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(el.mapping.mappings).toHaveLength(0);
  });

  it('detaches a connected target port into a green editable link: clears on empty release or relinks to another target', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    const shadow = el.shadowRoot!;
    const orderPort = shadow.querySelector<HTMLElement>('[data-port-side="target"][data-port-path="orderId"]')!;
    expect(orderPort.classList.contains('tree-row__port--detachable')).toBe(true);

    // Mock bounding rects on target rows so drop hit-testing works in JSDOM
    const totalRow = shadow.querySelector<HTMLElement>('.tree-row[data-side="target"][data-path="total"]')!;
    totalRow.getBoundingClientRect = () =>
      ({ left: 300, right: 500, top: 80, bottom: 110, width: 200, height: 30, x: 300, y: 80, toJSON: () => ({}) }) as DOMRect;

    // 1) Grab target port -> green draft curve appears; drop onto 'total' -> moves link & keeps 'total' selected
    orderPort.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(shadow.querySelector('path.bezier-edge--draft')).not.toBeNull();

    const dropOnTotal = new Event('pointerup', { bubbles: true }) as PointerEvent;
    Object.defineProperty(dropOnTotal, 'clientX', { value: 350 });
    Object.defineProperty(dropOnTotal, 'clientY', { value: 95 });
    window.dispatchEvent(dropOnTotal);

    expect(el.mapping.mappings).toHaveLength(1);
    expect(el.mapping.mappings[0].targetPath).toBe('total');
    expect(el.mapping.mappings[0].sourcePaths).toEqual(['Order/@id']);
    expect(shadow.querySelector('.tree-row--selected')?.getAttribute('data-path')).toBe('total');

    // 2) Grab the newly linked 'total' port and release in empty space -> clears mapping
    const totalPort = shadow.querySelector<HTMLElement>('[data-port-side="target"][data-port-path="total"]')!;
    totalPort.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(shadow.querySelector('path.bezier-edge--draft')).not.toBeNull();

    const dropEmpty = new Event('pointerup', { bubbles: true }) as PointerEvent;
    Object.defineProperty(dropEmpty, 'clientX', { value: 10 });
    Object.defineProperty(dropEmpty, 'clientY', { value: 500 });
    window.dispatchEvent(dropEmpty);

    expect(el.mapping.mappings).toHaveLength(0);
  });

  it('invokes previewHandler when clicking Run Preview and displays formatted output', async () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();
    el.sampleInput = '<Order id="123"><Total>50.00</Total></Order>';

    const handler = jest.fn().mockResolvedValue({
      output: '{"orderId":"123"}',
      executionTimeMs: 7,
      error: null,
    });
    el.previewHandler = handler;

    const runBtn = Array.from(el.shadowRoot!.querySelectorAll('button')).find(b => b.textContent?.includes('Run Preview'));
    expect(runBtn).toBeDefined();
    runBtn!.click();

    await new Promise(resolve => setTimeout(resolve, 0));

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].inputMimeType).toBe('application/xml');
    expect(handler.mock.calls[0][0].outputMimeType).toBe('application/json');
    expect(el.shadowRoot!.textContent).toContain('{"orderId":"123"}');
    expect(el.shadowRoot!.textContent).toContain('7 ms');
  });

  it('ejects one-way to Code mode, emits events, and locks the visual canvas', () => {
    const el = document.createElement(ASSIMBLY_DATA_MAPPER_TAG) as AssimblyDataMapperElement;
    document.body.appendChild(el);
    el.mapping = createSampleMapping();

    const ejectSpy = jest.fn();
    const changeSpy = jest.fn();
    el.addEventListener('eject-code', ejectSpy);
    el.addEventListener('mapping-change', changeSpy);

    el.ejectToCode();

    expect(el.mapping.mode).toBe('code');
    expect(el.mapping.rawScript).toContain('payload.Order["@id"]');
    expect(ejectSpy).toHaveBeenCalledTimes(1);
    expect(changeSpy).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector('.mapper-canvas-grid')).toBeNull();
    expect(el.shadowRoot!.querySelector('.code-editor__input')).not.toBeNull();
  });
});
