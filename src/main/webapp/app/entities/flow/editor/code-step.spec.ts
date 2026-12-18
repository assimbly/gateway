import { CODE_STEP_LANGUAGES, codeStepComponent, codeStepLanguage, ownCodeLanguage, scriptIdOption, uniqueScriptName } from './code-step';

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

  it.each(['groovy', 'xslt', 'jslt', 'jolt'])('leaves a %s Step that holds its own code or a location as it is', language => {
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'body' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'file:/data/order.xsl' })).toBeUndefined();
  });

  it.each(['jactl', 'javascript', 'python', 'datasonnet'])('always makes a %s Action a code Step', language => {
    expect(codeStepLanguage('ACTION', { componentType: language, uri: 'body' })).toBe(language);
  });

  it('is no code Step for another Component', () => {
    expect(codeStepLanguage('ACTION', { componentType: 'mapper', uri: '' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', { componentType: 'setbody', uri: '', options: 'language=simple&expression=hi' })).toBeUndefined();
    expect(codeStepLanguage('ACTION', {})).toBeUndefined();
  });

  it('makes a Set body Action with a Script a Simple code Step', () => {
    expect(codeStepLanguage('ACTION', { componentType: 'setbody', uri: 'Greeting', options: 'scriptId=4' })).toBe('simple');
    expect(codeStepLanguage('ACTION', { componentType: 'SetBody', uri: '', options: 'scriptId=4' })).toBe('simple');
    expect(codeStepLanguage('SINK', { componentType: 'setbody', uri: 'Greeting', options: 'scriptId=4' })).toBeUndefined();
  });

  describe('holding its own code', () => {
    it.each(['groovy', 'xslt', 'jslt', 'jolt'])('is a %s Action with code in its path and no Script', language => {
      expect(ownCodeLanguage('ACTION', { componentType: language.toUpperCase(), uri: 'body' })).toBe(language);
      expect(ownCodeLanguage('ACTION', { componentType: language, uri: 'body', options: 'other=1' })).toBe(language);
    });

    it('is a JOLT Action with a specification, not one with its location or a Script', () => {
      const spec = '[{"operation":"shift","spec":{"name":"customer.name"}}]';
      expect(ownCodeLanguage('ACTION', { componentType: 'jolt', uri: spec })).toBe('jolt');
      expect(codeStepLanguage('ACTION', { componentType: 'jolt', uri: spec })).toBeUndefined();
      expect(ownCodeLanguage('ACTION', { componentType: 'jolt', uri: 'file:/data/customer.json' })).toBeUndefined();
      expect(codeStepLanguage('ACTION', { componentType: 'jolt', uri: 'file:/data/customer.json' })).toBeUndefined();
      expect(ownCodeLanguage('ACTION', { componentType: 'jolt', uri: 'Customer', options: 'scriptId=3' })).toBeUndefined();
      expect(codeStepLanguage('ACTION', { componentType: 'jolt', uri: 'Customer', options: 'scriptId=3' })).toBe('jolt');
    });

    it.each(['file:/data/order.xsl', ' https://host/order.xsl', 'classpath:order.xsl', 'ref:order'])(
      'is not a Step whose path is the location %s',
      uri => {
        expect(ownCodeLanguage('ACTION', { componentType: 'xslt', uri })).toBeUndefined();
        expect(codeStepLanguage('ACTION', { componentType: 'xslt', uri })).toBeUndefined();
      },
    );

    it('is not a Step that uses a Script, has no code, is no Action or is in another language', () => {
      expect(ownCodeLanguage('ACTION', { componentType: 'groovy', uri: 'Shout', options: 'scriptId=3' })).toBeUndefined();
      expect(ownCodeLanguage('ACTION', { componentType: 'groovy', uri: '  ' })).toBeUndefined();
      expect(ownCodeLanguage('SINK', { componentType: 'groovy', uri: 'body' })).toBeUndefined();
      expect(ownCodeLanguage('ACTION', { componentType: 'python', uri: 'body' })).toBeUndefined();
      expect(ownCodeLanguage('ACTION', { componentType: 'jsonata', uri: '$.name' })).toBeUndefined();
    });

    it.each(['simple', ...CODE_STEP_LANGUAGES])('is a Step of the old type SCRIPT in %s, whatever its path holds', language => {
      expect(ownCodeLanguage('SCRIPT', { componentType: language.toUpperCase(), uri: 'body' })).toBe(language);
      expect(ownCodeLanguage('SCRIPT', { componentType: language, uri: 'file:/data/script' })).toBe(language);
      expect(ownCodeLanguage('SCRIPT', { componentType: language, uri: '' })).toBe(language);
      expect(codeStepLanguage('SCRIPT', { componentType: language, uri: 'body' })).toBeUndefined();
    });

    it('is not a Step of the old type SCRIPT in a language that is no Script language', () => {
      expect(ownCodeLanguage('SCRIPT', { componentType: 'ruby', uri: "puts 'x'" })).toBeUndefined();
      expect(ownCodeLanguage('SCRIPT', {})).toBeUndefined();
    });
  });

  it('runs a Script in the code Step of its language, a Simple Script in a Set body Step', () => {
    expect(codeStepComponent('groovy')).toBe('groovy');
    expect(codeStepComponent('python')).toBe('python');
    expect(codeStepComponent('simple')).toBe('setbody');
  });

  it('numbers a Script name that is taken, whatever the case', () => {
    const scripts = [
      { name: 'Orders Groovy', language: 'groovy', content: '' },
      { name: 'orders groovy 2', language: 'python', content: '' },
    ];
    expect(uniqueScriptName('Orders Groovy', scripts)).toBe('Orders Groovy 3');
    expect(uniqueScriptName('Shout', scripts)).toBe('Shout');
  });
});
