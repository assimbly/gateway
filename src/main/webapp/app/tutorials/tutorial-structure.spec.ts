import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SHOW = /<!--\s*show:[\s\S]*?-->/g;

/**
 * Every tutorial has the same shape, so a user always knows where the Show me is and when the tutorial is done (see
 * "Writing a tutorial" in ADR 0005). When this fails, fix the tutorial in the documentation repository, then
 * npm run tutorials:sync.
 */
describe('tutorial structure', () => {
  const folder = join(__dirname, '..', '..', 'content', 'tutorials');
  const tutorials = readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => ({ id: entry.name, text: readFileSync(join(folder, entry.name, 'README.md'), 'utf8').replace(/\r\n?/g, '\n') }));

  it('finds the tutorials', () => {
    expect(tutorials.length).toBeGreaterThan(10);
  });

  describe.each(tutorials)('$id', ({ text }) => {
    const lines = text.split('\n');
    const last = text.split(/^## /m).pop() ?? '';

    it('has a Show me only at the end of a numbered line, one per line', () => {
      const misplaced = lines.filter(line => {
        const shows = line.match(SHOW) ?? [];
        return shows.length > 1 || (shows.length === 1 && !(/^\d+\. /.test(line) && line.trimEnd().endsWith('-->')));
      });
      expect(misplaced).toEqual([]);
    });

    it('ends with a Summary that says Done, what to clean up and what is next', () => {
      expect(last.split('\n')[0].trim()).toBe('Summary');
      expect(last).toContain('**Done!**');
      expect(last).toContain('**Clean up:**');
      expect(last).toContain('**Next:**');
    });

    it('says Done only in its Summary', () => {
      expect(text.split('**Done!**').length - 1).toBe(1);
      expect(text).not.toMatch(/When you're done/i);
    });
  });
});
