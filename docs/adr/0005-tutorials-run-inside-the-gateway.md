# Tutorials run inside the Gateway, from the written tutorials

The Quick start and the tutorials can be followed in a Tutorials panel docked next to the page, so users no longer switch between the docs and the Gateway at every step. The panel shows the written tutorial itself, one `##` section per step. Each step can have a **Show me** that points at the element it's about, and a check that ticks the step off once the Gateway shows it was done, such as a Flow that started or an error in its log. We considered popover tours (Shepherd, Intro.js, ngx-ui-tour), hosted tour services (Pendo, Appcues) and tour scripts written in code. Popover tours fit short onboarding, not 10-minute tasks with dialogs, page changes and steps outside the Gateway such as dropping a file in a folder. Hosted services add an outside script and send usage data from self-hosted Gateways. Scripts in code would make a second copy of every tutorial. We chose a panel that renders the Markdown, with Driver.js only for pointing at an element.

## Setup

- **One source.** A tutorial is plain Markdown: in the documentation repository (`tutorials/v6/<tutorial>/README.md`), or in this repository for the Quick start (`docs/quick-start.md`). HTML comments, which GitHub doesn't show, steer the panel:
  - `<!-- tutorial: {"id", "wiki", "title", "minutes", "track", "fixtures"} -->` under the title. `wiki` is the name of the tutorial's page on the Gateway wiki: a link to it in another tutorial, such as the next one, opens it in the panel, so the user stays in the Gateway. `track`, such as *Get started* or *Messaging*, is the heading the panel lists the tutorial under.
  - `<!-- step: {"check": "…"} -->` or `<!-- step: {"skip": true} -->` under a `##` heading
  - `<!-- show: <css selector> -->` at the end of a numbered line, which becomes a Show me button. The panel puts it in a column at the right of that line, apart from the text. With `@ <page>` after the selector (a route, `flow:<name>` or `api:<name>`) a click opens that page first when the user is somewhere else, and the button says so: *Go to Flows*. A route needs a name for that in `tutorial-pages.ts`; `tutorial-pages.spec.ts` fails when one is missing.
  - `<!-- web-only -->` before a block only the written tutorial needs.
- **One shape.** A tutorial is an overview, numbered steps and a `## Summary`. The panel shows the Summary as its Completed page: reaching it completes the tutorial.
- **A committed copy.** `npm run tutorials:sync` (`scripts/tutorials/sync.mjs`) copies each tutorial with its images and fixture Flows into `src/main/webapp/content/tutorials/` and lists them in `index.json`. The copy is committed, so a build doesn't need the documentation repository, and a Gateway shows the tutorials of its own version.
- **Kept apart from the app.** The feature lives in `app/tutorials/` and loads when the panel first opens, so marked and Driver.js stay out of the main bundle. The shell knows only whether the panel is open (`TutorialPanelState`).
- **Checks read the Gateway as it is.** A check is `kind:arguments` (`flowExists`, `flowStep`, `apiExists`, `connectionExists`, `flowStatus`, `flowCompleted`, `flowFailed`, `flowAlerts`, `flowLog`, `brokerStatus`, `queueExists`, `queueMessages`, `route`), asked every 3 seconds through the existing services, with errors kept out of the page's alerts. `flowAlerts` can take a text, as in `flowAlerts:DebugFlow:Failed to start`: it then passes only on a new alert with that text, so not when the Flow started and a message failed. A step without a check is ticked off when the user moves on. The panel says so (*Click Next when you are done*), so that a step without a *Done* doesn't look like one the Gateway missed.
- **Stable anchors.** Show me selectors use ids and labels that are already there, or inert `data-tour` attributes added to the templates for this. `tutorial-anchors.spec.ts` fails when a tutorial points at an anchor no template has any more.
- **Fixtures.** A tutorial can name the Flows it starts from with a DIL file next to it. The panel offers to import one the Gateway doesn't have, for example *ExampleFlow*.

## Writing a tutorial

Keep it simple:

- **Clear.** Few words, in the words of the screen. Explain only what the user needs for the next step. Readers are often not technical, and English is often not their first language:
  - One action per numbered line, with the verb first: **Go to** a menu, **Click** a button, **Choose** from a list, "In **Name**, type `x`", or "Change **Name** to `x`" when the field already has a value.
  - One idea per sentence, about 15 words at most. No sentences chained with a colon or brackets.
  - Everyday words, no idioms, and the same word for the same thing everywhere, such as **▶** (Start) and **■** (Stop).
  - A new term gets one short sentence where it first appears. Background goes in a folded quote (`> **Why …?** …`), two per step at most.
- **The same shape.** Each step says in one sentence what it's for, then the numbered actions, then in one short paragraph what the user now sees: after the list, never between its lines. A Show me only ends a numbered line, one per line: an action with two targets is two lines.
- **The same ending.** The last section is `## Summary`: `**Done!**` with what the user did in one sentence, a table of what they used, `**Clean up:**` with what to stop or keep, and `**Next:**` with the next tutorial. `tutorial-structure.spec.ts` checks the shape and the ending.
- **One capability at a time.** A tutorial shows one use case or capability of Assimbly, such as calling a web service or putting messages on a queue. What it only needs to start from, such as *TestFlow*, is a fixture, not a part of the tutorial.
- **5 to 15 minutes.** The Quick start takes 5, and uses only what a new Gateway already has (*ExampleFlow*). A tutorial that takes longer shows more than one thing: split it.
- Start where the user is: the Gateway is running and they're signed in. Installing and signing in are in `docs/install.md`, not in a tutorial.
- Give each step a check where the Gateway can tell it was done.

## Consequences

- A template change can break a Show me. Keep `data-tour` attributes when changing a template, or change the tutorial in the documentation repository and run `npm run tutorials:sync`.
- Changing a tutorial means syncing it here. Until then the Gateway shows the previous version.
- A check can only see what the Gateway exposes. A step whose result it can't read, such as a file the user opens on their own computer, stays one the user ticks off themselves.
- A Show me can't point into a dropdown menu: clicking the panel closes the menu.
- A `flowLog` check also passes on text from an earlier run of the same Flow.
