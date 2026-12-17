import { CODE_STEP_LANGUAGES, codeStepLanguage, scriptIdOption } from './code-step';

describe('code Step', () => {
  it('reads scriptId from the options as the backend does', () => {
    expect(scriptIdOption('scriptId=12')).toBe('12');
    expect(scriptIdOption('a=1&scriptId= 7 ')).toBe('7');
    // Only an & before the next key= starts an option, so this & is part of a's value.
    expect(scriptIdOption('a=x&y&scriptId=5')).toBe('5');
    expect(scriptIdOption('a=x&scriptId')).toBeUndefined();
    expect(scriptIdOption('scriptId=abc')).toBeUndefined();
    expect(scriptIdOption('scriptId=')).toBeUndefined();
    expect(scriptIdOption('scriptId=1234567890123456789')).toBeUndefined();
    expect(scriptIdOption('myscriptId=3')).toBeUndefined();
    expect(scriptIdOption('')).toBeUndefined();
    expect(scriptIdOption(null)).toBeUndefined();
  });

  it.each(CODE_STEP_LANGUAGES)('makes a %s Action without code of its own a code Step', language => {
    expect(codeStepLanguage('ACTION', { componentType: language, uri: '' })).toBe(language);
    expect(codeStepLanguage('ACTION', { componentType: language.toUpperCase(), uri: 'Orders', options: 'scriptId=3' })).toBe(language);
    expect(codeStepLanguage('SINK', { componentType: language, uri: '' })).toBeUndefined();
  });

  it.each(['groovy', 'xslt', 'jslt'])('leaves a %s Step that holds its own code or a location as it is', language => {
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'body' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'file:/data/order.xsl' })).toBeUndefined();
  });

  it.each(['jactl', 'javascript', 'python', 'datasonnet'])('always makes a %s Action a code Step', language => {
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'body' })).toBe(language);
  });

  it('is no code Step for another Component', () => {
    expect(codeStepLanguage('ACTION', { componentType: 'mapper', uri: '' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', { componentType: 'setbody', uri: '' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', {})).toBeUndefined();
  });
});
