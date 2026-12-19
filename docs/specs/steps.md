# Spec: Steps

> Status: slice 0 is this spec. Nothing is built yet.
> Vocabulary follows the root `CONTEXT.md`. Architectural constraints: ADR 0002, "Every Endpoint is edited the same way"; ADR 0008, "A Script is used by a Step"; ADR 0009, "The Steps page lists Components".

## Problem Statement

DIL has three levels: Integrations, Flows and Steps. The first two each have an overview and an editor that fills the page, with the path to zoom out. The third does not:

- **A Step has no page.** It is edited in a side panel of the Flow editor. A double-click makes the panel fill the page, but that view has no address, no path and no way back but the panel's own buttons.
- **There is no place to see what a Step can be.** The Components show only in the step picker, while a Step is being added. Their Options show only once a Step exists.
- **Nobody can ask where a Component is used.** "Which Flows read files?" and "where is File used with `autoCreate=true`?" are answered by opening Flows one by one.
- **The third layer of the sidebar is three special cases.** APIs, Mappers and Scripts are parts a Step uses; the level they belong to has no entry of its own.

## Solution

**Steps** becomes an entry in the sidebar, as Integrations and Flows are, with APIs, Mappers and Scripts under it.

- **The Catalog** is what Steps opens: a tile for every Component and Router kind, with search, the Step types as tabs and the catalogue's categories as chips. Each tile says how many Steps use it.
- **A Component's page** shows its Options, as a knowledge base, and **Used in**: every Step that uses it, with its Flow and Integration, narrowed by an Option and its value when asked.
- **The Step editor** is one Step filling the page, with the path `Integrations / <Integration> / <Flow> /` and Design | Test. A double-click on a Step opens it, and so does a row of Used in.

## User Stories

### Slice 1: The sidebar

1. As a user, I want **Steps** in the sidebar under Flows, with **APIs**, **Mappers** and **Scripts** nested under it, so that the menu names all three levels of DIL. (Changes slice 21 of `docs/specs/integrations.md`.)
2. As a user, I want Steps to open the Catalog, as Integrations and Flows open their overviews.
3. As a user, I want the three nested entries indented under Steps with the sidebar open, and as icons of their own under the Steps icon with the sidebar collapsed, so that each stays one click away.
4. As a user, I want only the entry of the page I am on highlighted: Steps on the Catalog and a Component's page, Mappers on the Mapper pages.

### Slice 2: The Catalog

5. As a user, I want a tile for every Component and Router kind, with its title, its id small and muted, the Step types it can be, its support level, a description of at most three lines and its labels.
6. As a user, I want search to cover title, id and description, as the step picker's does.
7. As a user, I want the tabs **All | Source | Action | Router | Sink**, so that I see what can start a Flow, what can end one and what comes between.
8. As a user, I want the step picker's category chips, the long tail behind "More".
9. As a user, I want the top bar to end in **Menu | Refresh**. There is no Add: a Component is not made in the Gateway.

### Slice 3: A Component's page

10. As a user, I want a tile to open a page of its own with the path `Steps /`, so that I can link to it and go back.
11. As a user, I want an **Options** tab with the path syntax and every Option under Common, Advanced or Security: its name, type, default, whether it is required and its description.
12. As a user, I want to switch that tab between **Source** and **Sink** where the Component can be both, because some Options hold for one only.
13. As a user, I want links to the Component's page in the Camel documentation and in the wiki.
14. As a user, I want a Router kind's page to show its description and what its Branches are.

### Slice 4: Uses (backend)

15. As a user, I want to ask for the Steps that use a Component, each with its Flow and Integration, so that I know where it runs.
16. As a user with imported Flows, I want a Step that keeps its Component in its path found too.

### Slice 5: Used in

17. As a user, I want a **Used in** tab that lists those Steps: Integration, Flow, Step, Step type and path.
18. As a user, I want to narrow the list by an Option, and by its value, so that I find every File Step with `autoCreate=true`.
19. As a user, I want the tab and the Option kept in the address, so that I can send the search to a colleague.
20. As an Admin, I want a row to open that Step in the Step editor. As a user without the Admin role, I want to see the rows without a link, as I can't open the Flow editor.
21. As a user, I want each tile to say "Used by n Steps in m Flows", and an **In use** chip that shows only those tiles.

### Slice 6: The Step editor

22. As a user, I want a double-click on a Step to open the Step editor: that Step's editor filling the page, at an address of its own.
23. As a user, I want the path to read `Integrations / <Integration> / <Flow> /` with the Step's name after it, each part a link, so that I can zoom out a level.
24. As a user, I want the back button, Escape and the Flow's name in the path to take me back to the canvas with my unsaved changes kept.
25. As a user, I want the enlarge button of the side panel to open the same page, so that there is one large view and not two.
26. As a user, I want a single click to open the side panel as before.
27. As a user, I want Steps with an editor of their own (an Operation, Call Flow, a Mapper Step, a code Step) to open that editor on a double-click, as before.
28. As a user, I want Save in the Step editor to save the Flow, as Save on the canvas does.

### Slice 7: Test in the Step editor

29. As a user, I want Design | Test in the Step editor, as in the Flow editor.
30. As a user, I want Test to send a test message in at this Step and show this Step's input, output and time.
31. As a user, I want Test to say that the Steps after this one run too, so that I know a Sink may deliver.

### Slice 8: Tutorial and older documents

32. As a new user, I want the tutorials and the wiki to name the sidebar and the double-click as they now are.

## Implementation Decisions

### Domain rules

- **The Catalog lists Components and Router kinds** (ADR 0009). A Step is one use of one of them in one Flow; it is listed under Used in, never as a tile.
- **APIs, Mappers and Scripts stay what they are:** records a Step uses (ADR 0008), each with its list and editor.
- **Uses are read from the Steps**, not stored, as a Script's Handler Flows are.
- **A Step's Component** is its stored Component, or else the part of its path before the first `:`.
- **An Option matches** when the Step holds that key and, if a value is asked for, exactly that value. `autoCreate=true` does not match `autoCreate=true2`.
- **The Step editor edits a Step of the Flow that is open.** It is the Flow editor showing one Step, so its changes wait for the Flow's Save, and the Draft rules are the Flow's.
- **A Step not saved yet** opens the Step editor without an address of its own until Save gives it an id.

### Backend

- **REST:** `GET /api/steps/uses`, with an optional `component`, returns for each Step its id, name, Step type, Component, path, Options, Flow (id and name) and Integration (id and name). Additive and read-only, for any signed-in user.
- **No schema change** and no Liquibase changeset.

### Runtime mapping

- None. DIL does not change, and the runtime is not asked anything new: the Option schemas and the test run are the calls the Flow editor already makes.

### Frontend

- **The sidebar** gets nested entries: a category may have children.
- **The Catalog's data** is the component list and the Router kinds the step picker uses, with its search and chips (ADR 0002). No icons: the catalogue has none.
- **The tiles** share their grid and card with the Integrations overview.
- **Options are matched in the UI,** with the Option parser the Flow editor uses, so the rules of `key=value&key2=…` live in one place. The Catalog asks for all uses once, for the counts and the In use chip.
- **The Step editor's address** is the Flow editor's with `?step=<id>`. The Flow editor stays loaded while the parameter comes and goes, which is what keeps unsaved changes.
- **The path** is the shared path component, with the Flow as its last link when a Step is open.

## Testing Decisions

- **What makes a good test here:** behaviour at a seam: which Steps a Component reports, which an Option keeps, what the address opens. Not what a tile looks like.
- **Seam A: uses (backend, JUnit).** A Flow with a File Step is reported with its Flow and Integration; a Step with its Component in its path is found; another Component's Steps are not.
- **Seam B: the Catalog and a Component's page (frontend, Jest).** Search, tabs and chips; Option matching by key and by value; the address keeps the tab and the Option; a row has a link for an Admin only.
- **Seam C: the Step editor (frontend, Jest).** `?step=<id>` opens that Step; removing it returns to the canvas with the form's changes kept; a double-click on a Mapper Step still opens the Mapper editor.
- **Prior art:** `ScriptService`'s Handler Flows test, `step-picker.component.spec.ts`, `navbar.spec.ts`, the Flow editor specs.

## Out of Scope

- A tab of Kamelets. DIL's Kamelets are the runtime's own templates and say too little to show.
- Icons, data formats and languages in the Catalog.
- Reading the component list from the runtime each time, in place of the copy in the Gateway.
- Running one Step alone. The runtime can start a test run at a Step, not stop after it.
- A Step editor outside the Flow editor, with a Save of its own.
- A Used in list for a Mapper.
- Adding a Step to a Flow from the Catalog.

## Further Notes

- **Decided with the user (2026-12-19):** Steps opens the Catalog, with APIs, Mappers and Scripts nested under it; the Step editor is a page of the Flow editor; Test there is a Flow test run from that Step.
- **Compared with Karavan's Knowledgebase and Kaoto's Catalog (2026-12-19):** both are read-only catalogs of tiles with an Options table, and both edit a step in a side panel. Neither showed where a component is used. The Catalog brings the Gateway level with them; Used in is what they don't have, and the Gateway can have it because it holds every Flow in one database.
- **To verify early:**
  - what else reads the Flow editor's old `stepid` parameter, before `step` replaces it;
  - that the test run's entry Step can be any Step of a running Flow, a Step after a Router included;
  - what the Option schema returns for a Router kind.
