import { languageOfFile } from 'app/entities/import/import-files';
import { SCRIPT_LANGUAGES, scriptFileExtension, scriptFileName } from './script-language';

describe('script-language', () => {
  it.each([
    ['datasonnet', 'Orders.ds'],
    ['groovy', 'Orders.groovy'],
    ['jactl', 'Orders.jactl'],
    ['javascript', 'Orders.js'],
    ['jslt', 'Orders.jslt'],
    ['python', 'Orders.py'],
    ['simple', 'Orders.txt'],
    ['xslt', 'Orders.xsl'],
  ])('names a %s Script %s', (language, fileName) => {
    expect(scriptFileName({ name: 'Orders', language })).toBe(fileName);
  });

  it('has an extension for every language, which Import reads as that language again (but Simple)', () => {
    for (const { value } of SCRIPT_LANGUAGES) {
      const fileName = scriptFileName({ name: 'x', language: value });
      expect(languageOfFile(fileName)).toBe(value === 'simple' ? undefined : value);
    }
  });

  it('makes a name with spaces and slashes safe for a file name', () => {
    expect(scriptFileName({ name: 'Orders / to JSON', language: 'groovy' })).toBe('Orders-to-JSON.groovy');
    expect(scriptFileName({ name: 'a\\b:c', language: 'python' })).toBe('a-b-c.py');
  });

  it('falls back to "script" and .txt for an empty name and an unknown language', () => {
    expect(scriptFileName({ name: '', language: 'cobol' })).toBe('script.txt');
    expect(scriptFileExtension(undefined)).toBe('.txt');
    expect(scriptFileExtension('GROOVY')).toBe('.groovy');
  });
});
