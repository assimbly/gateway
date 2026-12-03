import type { Driver } from 'driver.js';

/** How long to wait for an element on a page that just opened and is still being rendered. */
export const WAIT_MS = 5000;
/** How long to wait on a page that didn't change: the time a panel or a list takes to show, so the user isn't kept waiting. */
export const SETTLE_MS = 800;
const POLL_MS = 150;

let active: Driver | undefined;

/**
 * Points at the first visible element that matches the selector, with the text of the step next to it. Resolves to
 * false when there is no such element on this page after the wait, so the panel can say where to go first.
 */
export async function highlight(selector: string, text: string, wait: number): Promise<boolean> {
  const element = await waitForVisible(selector, wait);
  if (!element) {
    return false;
  }
  const { driver } = await import('driver.js');
  active?.destroy();
  active = driver({
    popoverClass: 'tutorial-popover',
    overlayOpacity: 0.35,
    stagePadding: 4,
    stageRadius: 4,
    showButtons: ['close'],
    onDestroyed: () => (active = undefined),
  });
  active.highlight({ element, popover: text ? { description: text, side: 'bottom', align: 'start' } : undefined });
  // doing what the step says ends the pointing
  element.addEventListener('click', () => active?.destroy(), { once: true });
  return true;
}

/** Whether the selector matches a visible element on this page right now, without waiting for one. */
export function isVisible(selector: string): boolean {
  return findVisible(selector) !== undefined;
}

/** Whether a Show me is pointing at an element right now. */
export function isHighlighting(): boolean {
  return active !== undefined;
}

export function clearHighlight(): void {
  active?.destroy();
}

async function waitForVisible(selector: string, wait: number): Promise<HTMLElement | undefined> {
  const deadline = Date.now() + wait;
  for (;;) {
    const element = findVisible(selector);
    if (element || Date.now() >= deadline) {
      return element;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}

function findVisible(selector: string): HTMLElement | undefined {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(element => element.getClientRects().length > 0);
  } catch {
    // a selector the browser doesn't understand finds nothing
    return undefined;
  }
}
