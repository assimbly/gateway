/** A tutorial as index.json lists it: enough to offer it in the panel without loading it. */
export interface TutorialSummary {
  id: string;
  title: string;
  minutes: number;
  /** The track the panel lists it under, such as `Get started`; tutorials of a track follow each other. */
  track?: string;
  /** The name of its page on the Gateway wiki, such as `tutorial6-debugging-a-flow`: a link there opens the tutorial in the panel. */
  wiki?: string;
  /** The Flows the tutorial starts from, by name, with the DIL file next to the tutorial that adds each one. */
  fixtures: Record<string, string>;
}

/**
 * A `##` section of a tutorial's Markdown, which the panel shows as a page, or its introduction: the first step, which
 * the panel folds in above the first numbered step instead.
 */
export interface TutorialStep {
  title: string;
  /** The section rendered as HTML, with a Show me button for each `<!-- show: selector -->`. */
  html: string;
  /** What ticks the step off, such as `flowStatus:ExampleFlow:started`; without one the user moves on themselves. */
  check?: string;
  /** The `## Summary` section: the page that says the tutorial is completed, after its numbered steps. */
  summary?: boolean;
}

export interface Tutorial extends TutorialSummary {
  steps: TutorialStep[];
}
