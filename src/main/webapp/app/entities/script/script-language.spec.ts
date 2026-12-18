import { languageOfFile } from 'app/entities/import/import-files';
import {
  SCRIPT_LANGUAGES,
  isStarterScript,
  scriptEditorMode,
  scriptFileExtension,
  scriptFileName,
  scriptHint,
  scriptTrialError,
  scriptTrialRequest,
  scriptTrialResult,
  starterScript,
} from './script-language';

describe('script-language', () => {
  it('offers the languages by name, in alphabetical order', () => {
    expect(SCRIPT_LANGUAGES.map(language => language.label)).toEqual([
      'DataSonnet',
      'Groovy',
      'Jactl',
      'JavaScript',
      'JOLT',
      'JSLT',
      'Python',
      'Simple',
      'XSLT',
    ]);
  });

  it('starts every language with an example and a hint', () => {
    SCRIPT_LANGUAGES.forEach(language => {
      expect(starterScript(language.value)).not.toBe('');
      expect(scriptHint(language.value)).not.toBe('');
    });
  });

  it('has no starter for an unknown language', () => {
    expect(starterScript('cobol')).toBe('');
    expect(starterScript(undefined)).toBe('');
  });

  it('lets another language replace an empty script or a starter', () => {
    expect(isStarterScript('')).toBe(true);
    expect(isStarterScript(null)).toBe(true);
    expect(isStarterScript(starterScript('python'))).toBe(true);
  });

  it('keeps a script the user wrote', () => {
    expect(isStarterScript('println body')).toBe(false);
  });

  it('shows each content in a mode the editor has', () => {
    expect(scriptEditorMode('xmlvalidator')).toBe('application/xml');
    expect(scriptEditorMode('jsonvalidator')).toBe('application/json');
    expect(scriptEditorMode('velocity')).toBe('text');
    expect(scriptEditorMode('jolt')).toBe('application/json');
  });

  it('starts a JOLT Script with a specification: a JSON list of operations', () => {
    const spec = JSON.parse(starterScript('jolt')) as { operation: string }[];
    expect(spec.map(step => step.operation)).toEqual(['shift']);
  });

  it.each([
    ['datasonnet', 'Orders.ds'],
    ['groovy', 'Orders.groovy'],
    ['jactl', 'Orders.jactl'],
    ['javascript', 'Orders.js'],
    ['jolt', 'Orders.json'],
    ['jslt', 'Orders.jslt'],
    ['python', 'Orders.py'],
    ['simple', 'Orders.txt'],
    ['xslt', 'Orders.xsl'],
  ])('names a %s Script %s', (language, fileName) => {
    expect(scriptFileName({ name: 'Orders', language })).toBe(fileName);
  });

  it('has an extension for every language, which Import reads as that language again (but Simple and JOLT)', () => {
    for (const { value } of SCRIPT_LANGUAGES) {
      const fileName = scriptFileName({ name: 'x', language: value });
      expect(languageOfFile(fileName)).toBe(value === 'simple' || value === 'jolt' ? undefined : value);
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

  describe('trying a script', () => {
    it('sends no body for an empty sample, as a scheduler does', () => {
      expect(scriptTrialRequest('groovy', "'Hello'", '')).toEqual({
        exchange: { headers: {}, properties: {}, body: null },
        script: { language: 'groovy', script: "'Hello'" },
      });
    });

    it('sends the sample body as it is typed', () => {
      expect(scriptTrialRequest('jslt', '.name', ' {"name":"World"} ')).toMatchObject({ exchange: { body: ' {"name":"World"} ' } });
    });

    it('shows the new body of a script that ran', () => {
      expect(scriptTrialResult('{"exchange":{"body":"Hello world"},"result":"Hello world","code":1}')).toEqual({
        ok: true,
        body: 'Hello world',
      });
      expect(scriptTrialResult('{"exchange":{},"result":null,"code":1}')).toEqual({ ok: true, body: null });
    });

    it('does not take an unreadable answer for a result', () => {
      expect(scriptTrialResult('')).toEqual({ ok: false, error: 'The runtime gave no result.' });
      expect(scriptTrialResult('<html>')).toEqual({ ok: false, error: 'The runtime gave no result.' });
    });

    it("shows a broken script's error from the runtime", () => {
      expect(scriptTrialError({ status: 400, error: '{"message":"ReferenceError: foo is not defined"}' })).toEqual({
        ok: false,
        error: 'ReferenceError: foo is not defined',
      });
      expect(scriptTrialError({ status: 400, error: 'Unsupported scripting language' })).toEqual({
        ok: false,
        error: 'Unsupported scripting language',
      });
      expect(scriptTrialError({ status: 400, error: '' })).toEqual({ ok: false, error: 'The script failed without a message.' });
    });

    it('tells a runtime that cannot be reached from a broken script', () => {
      expect(scriptTrialError({ status: 0 })).toEqual({ ok: false, error: "The runtime can't be reached." });
      expect(scriptTrialError({ status: 401 })).toEqual({ ok: false, error: 'Log in again to try the script.' });
      expect(scriptTrialError({ status: 500, statusText: 'Server Error' })).toEqual({
        ok: false,
        error: "The runtime couldn't run the script (500 Server Error).",
      });
    });
  });
});
