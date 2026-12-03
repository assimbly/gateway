/**
 * Compact, zero-dependency pure-TypeScript XML parser for Node and browser environments.
 * Keeps @assimbly/mapper-core completely free of DOMParser or external runtime packages.
 */

export interface XmlElementNode {
  /** Full tag name including prefix if present, e.g. "ns1:Order" or "Order". */
  tagName: string;
  /** Local name without prefix, e.g. "Order". */
  localName: string;
  /** Namespace prefix if present, e.g. "ns1". */
  prefix?: string;
  /** Non-xmlns attributes (key -> value). */
  attributes: Record<string, string>;
  /** Namespace declarations on this element ("$" for default xmlns, prefix otherwise). */
  namespaces: Record<string, string>;
  /** Resolved namespace URI for this element, if any. */
  namespaceUri?: string;
  /** Direct trimmed text content (concatenated across text/CDATA nodes). */
  text: string;
  /** Child XML elements. */
  children: XmlElementNode[];
}

const ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isNaN(code) ? match : String.fromCodePoint(code);
    }
    return ENTITY_MAP[entity] ?? match;
  });
}

function splitTagName(tagName: string): { prefix?: string; localName: string } {
  const idx = tagName.indexOf(':');
  if (idx === -1) {
    return { localName: tagName };
  }
  return { prefix: tagName.slice(0, idx), localName: tagName.slice(idx + 1) };
}

class XmlParserCursor {
  private pos = 0;
  private readonly len: number;

  constructor(private readonly input: string) {
    this.len = input.length;
  }

  parseDocument(): XmlElementNode {
    this.skipMisc();
    if (this.pos >= this.len || this.input[this.pos] !== '<') {
      throw new Error('Invalid XML: expected root element.');
    }
    const root = this.parseElement({});
    this.skipMisc();
    return root;
  }

  private skipWhitespace(): void {
    while (this.pos < this.len && /\s/.test(this.input[this.pos])) {
      this.pos++;
    }
  }

  private skipMisc(): void {
    while (this.pos < this.len) {
      this.skipWhitespace();
      if (this.input.startsWith('<!--', this.pos)) {
        const end = this.input.indexOf('-->', this.pos + 4);
        if (end === -1) {
          throw new Error('Invalid XML: unterminated comment.');
        }
        this.pos = end + 3;
      } else if (this.input.startsWith('<?', this.pos)) {
        const end = this.input.indexOf('?>', this.pos + 2);
        if (end === -1) {
          throw new Error('Invalid XML: unterminated processing instruction.');
        }
        this.pos = end + 2;
      } else if (this.input.startsWith('<!DOCTYPE', this.pos)) {
        let depth = 0;
        this.pos += 9;
        while (this.pos < this.len) {
          const ch = this.input[this.pos++];
          if (ch === '[') {
            depth++;
          } else if (ch === ']') {
            depth--;
          } else if (ch === '>' && depth <= 0) {
            break;
          }
        }
      } else {
        break;
      }
    }
  }

  private readName(): string {
    const start = this.pos;
    while (this.pos < this.len && /[^\s=/>"'<]/.test(this.input[this.pos])) {
      this.pos++;
    }
    const name = this.input.slice(start, this.pos);
    if (!name) {
      throw new Error(`Invalid XML: expected identifier at position ${this.pos}.`);
    }
    return name;
  }

  private readAttrValue(): string {
    const quote = this.input[this.pos];
    if (quote !== '"' && quote !== "'") {
      throw new Error(`Invalid XML: expected quoted attribute value at position ${this.pos}.`);
    }
    this.pos++;
    const start = this.pos;
    const end = this.input.indexOf(quote, start);
    if (end === -1) {
      throw new Error(`Invalid XML: unterminated attribute value starting at position ${start}.`);
    }
    const raw = this.input.slice(start, end);
    this.pos = end + 1;
    return decodeXmlEntities(raw);
  }

  private parseElement(inheritedNs: Record<string, string>): XmlElementNode {
    if (this.input[this.pos] !== '<') {
      throw new Error(`Invalid XML: expected '<' at position ${this.pos}.`);
    }
    this.pos++; // consume '<'
    const tagName = this.readName();
    const { prefix, localName } = splitTagName(tagName);

    const attributes: Record<string, string> = {};
    const namespaces: Record<string, string> = {};

    while (this.pos < this.len) {
      this.skipWhitespace();
      if (this.input.startsWith('/>', this.pos) || this.input[this.pos] === '>') {
        break;
      }
      const attrName = this.readName();
      this.skipWhitespace();
      if (this.input[this.pos] !== '=') {
        throw new Error(`Invalid XML: expected '=' after attribute "${attrName}" at position ${this.pos}.`);
      }
      this.pos++;
      this.skipWhitespace();
      const attrVal = this.readAttrValue();

      if (attrName === 'xmlns') {
        namespaces['$'] = attrVal;
      } else if (attrName.startsWith('xmlns:')) {
        namespaces[attrName.slice(6)] = attrVal;
      } else {
        attributes[attrName] = attrVal;
      }
    }

    const activeNs: Record<string, string> = { ...inheritedNs, ...namespaces };
    const namespaceUri = prefix ? activeNs[prefix] : activeNs['$'];

    if (this.input.startsWith('/>', this.pos)) {
      this.pos += 2;
      return { tagName, localName, prefix, attributes, namespaces, namespaceUri, text: '', children: [] };
    }

    if (this.input[this.pos] !== '>') {
      throw new Error(`Invalid XML: expected '>' to close start tag <${tagName}>.`);
    }
    this.pos++; // consume '>'

    const textParts: string[] = [];
    const children: XmlElementNode[] = [];

    while (this.pos < this.len) {
      if (this.input.startsWith('</', this.pos)) {
        this.pos += 2;
        const closeTag = this.readName();
        this.skipWhitespace();
        if (this.input[this.pos] !== '>') {
          throw new Error(`Invalid XML: expected '>' in closing tag </${closeTag}>.`);
        }
        this.pos++;
        if (closeTag !== tagName) {
          throw new Error(`Invalid XML: mismatched closing tag </${closeTag}>, expected </${tagName}>.`);
        }
        return {
          tagName,
          localName,
          prefix,
          attributes,
          namespaces,
          namespaceUri,
          text: textParts.join('').trim(),
          children,
        };
      } else if (this.input.startsWith('<![CDATA[', this.pos)) {
        const end = this.input.indexOf(']]>', this.pos + 9);
        if (end === -1) {
          throw new Error('Invalid XML: unterminated CDATA section.');
        }
        textParts.push(this.input.slice(this.pos + 9, end));
        this.pos = end + 3;
      } else if (this.input.startsWith('<!--', this.pos)) {
        const end = this.input.indexOf('-->', this.pos + 4);
        if (end === -1) {
          throw new Error('Invalid XML: unterminated comment.');
        }
        this.pos = end + 3;
      } else if (this.input.startsWith('<?', this.pos)) {
        const end = this.input.indexOf('?>', this.pos + 2);
        if (end === -1) {
          throw new Error('Invalid XML: unterminated processing instruction.');
        }
        this.pos = end + 2;
      } else if (this.input[this.pos] === '<') {
        children.push(this.parseElement(activeNs));
      } else {
        const nextTag = this.input.indexOf('<', this.pos);
        if (nextTag === -1) {
          throw new Error(`Invalid XML: unexpected end of document inside <${tagName}>.`);
        }
        textParts.push(decodeXmlEntities(this.input.slice(this.pos, nextTag)));
        this.pos = nextTag;
      }
    }

    throw new Error(`Invalid XML: unclosed element <${tagName}>.`);
  }
}

export function parseXml(xml: string): XmlElementNode {
  const cleaned = xml.replace(/^\uFEFF/, '');
  return new XmlParserCursor(cleaned).parseDocument();
}
