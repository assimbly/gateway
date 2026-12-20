import { parseTutorial } from './tutorial-parser';

const MARKDOWN = `# Quick start

<!-- tutorial: {"id":"quick-start","title":"Quick start","minutes":10,"fixtures":{"ExampleFlow":"ExampleFlow.xml"}} -->

Welcome to the Gateway.

<!-- web-only -->
> You can also follow this guide inside the Gateway.

## Prerequisites

<!-- step: {"skip":true} -->

You need Java.

## 3. Meet ExampleFlow

<!-- step: {"check":"flowExists:ExampleFlow"} -->

1. Find it on **Flows → Manage**. <!-- show: tr[data-flow-name="ExampleFlow"] -->

![The list](01-list.png)

See the [user guide](https://github.com/assimbly/gateway/wiki/user-guide).

## Step 4: Open it

Click it. <!-- show: [data-cy="mode-toggle"] @ flow:ExampleFlow:test -->
`;

describe('parseTutorial', () => {
  const tutorial = parseTutorial(MARKDOWN.replace(/\n/g, '\r\n'));

  it('reads the tutorial from its header comment', () => {
    expect(tutorial).toMatchObject({ id: 'quick-start', title: 'Quick start', minutes: 10, fixtures: { ExampleFlow: 'ExampleFlow.xml' } });
  });

  it('makes the introduction and each section that is not skipped a step', () => {
    expect(tutorial.steps.map(step => step.title)).toEqual(['Quick start', 'Meet ExampleFlow', 'Open it']);
    expect(tutorial.steps[0].html).toContain('Welcome to the Gateway.');
    expect(tutorial.steps[0].html).not.toContain('<h1');
  });

  it('leaves out what only the written tutorial needs', () => {
    expect(tutorial.steps[0].html).not.toContain('follow this guide');
    expect(tutorial.steps.map(step => step.html).join()).not.toContain('<!--');
  });

  it('leaves it out too when a blank line follows the comment, as Prettier formats it', () => {
    const steps = parseTutorial(MARKDOWN.replace('<!-- web-only -->\n', '<!-- web-only -->\n\n')).steps;
    expect(steps[0].html).not.toContain('follow this guide');
    expect(steps[0].html).toContain('Welcome to the Gateway.');
  });

  it('reads the check of a step', () => {
    expect(tutorial.steps[1].check).toBe('flowExists:ExampleFlow');
    expect(tutorial.steps[2].check).toBeUndefined();
  });

  it('turns a show comment into a Show me button with the selector', () => {
    const button = htmlOf(tutorial.steps[1].html).querySelector<HTMLButtonElement>('button.tutorial-show');
    expect(button?.textContent).toBe('Show me');
    expect(button?.dataset['tourShow']).toBe('tr[data-flow-name="ExampleFlow"]');
  });

  it('names the page a Show me is on, after its selector', () => {
    const [plain] = Array.from(htmlOf(tutorial.steps[1].html).querySelectorAll<HTMLButtonElement>('button.tutorial-show'));
    const [paged] = Array.from(htmlOf(tutorial.steps[2].html).querySelectorAll<HTMLButtonElement>('button.tutorial-show'));
    expect(plain.dataset['tourPage']).toBeUndefined();
    expect(paged.dataset['tourShow']).toBe('[data-cy="mode-toggle"]');
    expect(paged.dataset['tourPage']).toBe('flow:ExampleFlow:test');
  });

  it('puts the Show me of a line in a slot at its right, apart from the text', () => {
    const item = htmlOf(tutorial.steps[1].html).querySelector('li')!;
    expect(item.querySelector(':scope > .tutorial-line > .tutorial-line__text')?.textContent?.trim()).toBe('Find it on Flows → Manage.');
    expect(item.querySelector(':scope > .tutorial-line > .tutorial-line__show > button.tutorial-show')).not.toBeNull();

    const paragraph = htmlOf(tutorial.steps[2].html).querySelector('p.tutorial-line')!;
    expect(paragraph.querySelector(':scope > .tutorial-line__text')?.textContent?.trim()).toBe('Click it.');
    expect(paragraph.querySelector(':scope > .tutorial-line__show > button.tutorial-show')).not.toBeNull();
  });

  it('keeps two Show me buttons of one line together, and a code block under the line at full width', () => {
    const markdown = `${MARKDOWN}\n1. Click **Test**, <!-- show: #a --> then **Start**: <!-- show: #b -->\n\n   \`\`\`\n   code\n   \`\`\`\n`;
    const item = htmlOf(parseTutorial(markdown).steps[2].html).querySelector('li')!;
    expect(item.querySelector('.tutorial-line__text')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Click Test, then Start:');
    const shows = Array.from(item.querySelectorAll<HTMLElement>('.tutorial-line__show button'));
    expect(shows.map(button => button.dataset['tourShow'])).toEqual(['#a', '#b']);
    expect(item.querySelector('.tutorial-line .tutorial-code')).toBeNull();
    expect(item.querySelector('.tutorial-code')).not.toBeNull();
  });

  it('marks the Summary section as the page that completes the tutorial', () => {
    const steps = parseTutorial(`${MARKDOWN}\n## Summary\n\n**Done!** You opened a Flow.\n`).steps;
    expect(steps.map(step => step.summary ?? false)).toEqual([false, false, false, true]);
  });

  it('makes code copyable', () => {
    const html = htmlOf(parseTutorial(`${MARKDOWN}\nSet **Path** to \`www.dneonline.com\`.\n\n\`\`\`xml\n<a/>\n\`\`\`\n`).steps[2].html);
    const value = html.querySelector('p code');
    expect(value?.hasAttribute('data-tour-copy')).toBe(true);
    // the keyboard reaches a value and copies it as a button
    expect(value?.getAttribute('tabindex')).toBe('0');
    expect(value?.getAttribute('role')).toBe('button');
    const block = html.querySelector('.tutorial-code');
    expect(block?.querySelector('button')?.hasAttribute('data-tour-copy')).toBe(true);
    expect(block?.querySelector('pre code')?.hasAttribute('data-tour-copy')).toBe(false);
  });

  it('serves images from next to the tutorial and opens other pages in a new tab', () => {
    const html = htmlOf(tutorial.steps[1].html);
    expect(html.querySelector('img')?.getAttribute('src')).toBe('content/tutorials/quick-start/01-list.png');
    // a screenshot is enlarged with a click, or Enter from the keyboard
    expect(html.querySelector('img')?.getAttribute('tabindex')).toBe('0');
    expect(html.querySelector('img')?.getAttribute('title')).toBe('Click to enlarge');
    expect(html.querySelector('a')?.getAttribute('target')).toBe('_blank');
  });

  it('folds Before you start in next to the introduction, collapsed', () => {
    const markdown = MARKDOWN.replace(
      '## Prerequisites',
      '## Before you start\n\n<!-- step: {"check":"flowExists:TestFlow"} -->\n\n* *TestFlow*\n\n## Prerequisites',
    );
    const steps = parseTutorial(markdown).steps;
    expect(steps.map(step => step.title)).toEqual(['Quick start', 'Meet ExampleFlow', 'Open it']);
    const details = htmlOf(steps[0].html).querySelector('details.tutorial-prerequisites');
    // beside the introduction rather than in it, so it isn't hidden twice
    expect(details?.parentElement?.matches('details')).toBe(false);
    expect(details?.previousElementSibling?.matches('details.tutorial-intro')).toBe(true);
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('Before you start');
    expect(details?.querySelector('li')?.textContent).toBe('TestFlow');
  });

  it('folds a quote with a bold title under that title, collapsed', () => {
    const markdown = `${MARKDOWN}\n> **Why?** The \`in\` folder.\n>\n> More.\n\n> **Tip: several at once.**\n>\n> * Use commas <!-- show: #field_name -->\n\n> A plain quote.\n`;
    const html = htmlOf(parseTutorial(markdown).steps[2].html);
    const [why, tip] = Array.from(html.querySelectorAll('details.tutorial-more'));
    expect(why.hasAttribute('open')).toBe(false);
    expect(why.querySelector('summary')?.textContent).toBe('Why?');
    expect(Array.from(why.querySelectorAll('p')).map(p => p.textContent)).toEqual(['The in folder.', 'More.']);
    expect(why.querySelector('p code')?.hasAttribute('data-tour-copy')).toBe(true);
    expect(tip.classList).toContain('tutorial-more--tip');
    expect(tip.querySelector('summary')?.textContent).toBe('Tip: several at once');
    expect(tip.querySelector('li button.tutorial-show')).not.toBeNull();
    expect(html.querySelector('blockquote')?.textContent?.trim()).toBe('A plain quote.');
  });

  it("folds the introduction under What you'll learn, collapsed, instead of the label the written tutorial has", () => {
    const html = parseTutorial(MARKDOWN.replace('Welcome to the Gateway.', "**What you'll learn**\n\n* Build a Flow")).steps[0].html;
    const intro = htmlOf(html).querySelector('details.tutorial-more.tutorial-intro');
    expect(intro?.hasAttribute('open')).toBe(false);
    expect(intro?.querySelector('summary')?.textContent).toBe("What you'll learn");
    expect(intro?.querySelector('li')?.textContent).toBe('Build a Flow');
    expect(html.match(/What you/g)).toHaveLength(1);
  });

  it('needs the header comment', () => {
    expect(() => parseTutorial('# No header\n\n## Step')).toThrow();
  });
});

function htmlOf(html: string): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element;
}
