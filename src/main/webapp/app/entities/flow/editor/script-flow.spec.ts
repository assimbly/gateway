import { CONTENT_STEPS, contentStep, isContentLocation } from './script-flow';

describe('content Steps', () => {
  it('names what each content Step holds', () => {
    expect(CONTENT_STEPS.map(step => [step.value, step.label])).toEqual([
      ['groovy', 'Script'],
      ['xslt', 'Stylesheet'],
      ['jolt', 'Specification'],
      ['jslt', 'Stylesheet'],
      ['jsonata', 'Expression'],
      ['velocity', 'Template'],
      ['mustache', 'Template'],
      ['schematron', 'Schema'],
      ['xmlvalidator', 'Schema'],
      ['jsonvalidator', 'Schema'],
    ]);
  });

  it('finds a content Step whatever its case, and no other component', () => {
    expect(contentStep('XSLT')?.label).toBe('Stylesheet');
    expect(contentStep('file')).toBeUndefined();
    expect(contentStep(undefined)).toBeUndefined();
  });

  it('reads a path with a known scheme as a location', () => {
    ['ref:order', 'bean:order', 'classpath:order.xsl', 'file:/data/order.xsl', 'http://example.com/a', ' HTTPS://example.com/a'].forEach(
      path => expect(isContentLocation(path)).toBe(true),
    );
  });

  it('reads anything else as the content itself', () => {
    ['order.xsl', '<xsl:stylesheet version="3.0"/>', "'Hello ' + body", 'files: none', ''].forEach(path =>
      expect(isContentLocation(path)).toBe(false),
    );
  });
});
