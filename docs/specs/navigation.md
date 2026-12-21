# Spec: Navigation

> Status: simplified after review — the breadcrumb path menus and the three-layer sidebar Menu are kept; the duplicate Explorer tree, Simple sidebar toggle, and Tiles|List ViewToggle were removed so each overview uses its natural view (Tiles for Integrations and Steps Catalog; Table/List for Flows, APIs, Mappers, and Scripts).
> Vocabulary follows the root `CONTEXT.md`. It builds on `docs/specs/integrations.md` and `docs/specs/steps.md`, which gave each of the three levels of DIL its pages.

## Problem Statement

Integrations, Flows and Steps each have an overview and an editor. Moving between the levels, and to one node, is still uneven:

- **The sidebar lists pages, not content.** It cannot show which Flows an Integration holds, or which Steps a Flow has.
- **Each overview has one fixed view.** Integrations and Steps are tiles; Flows, APIs, Mappers and Scripts are lists. A user who reads better in the other form has no choice.
- **The path only leads up.** `Integrations / <Integration> / <Flow> /` zooms out a level. To reach the Flow next to this one, a user goes up to the canvas and down again. Some pages have no path, and the import pages write their own.

## Solution

- **One natural view per overview.** Integrations and the Steps Catalog render as Tiles; Flows, APIs, Mappers and Scripts render as Tables/Lists (no Tiles|List toggle).
- **A path that leads down too.** Every part of the path stays a link a level up, and opens a menu of what is under it: the Integrations, the Flows of an Integration, the Steps of a Flow.
- **One clean three-layer sidebar Menu.** Always shows the three layers (**Integrations**, **Flows**, **Steps** with APIs/Mappers/Scripts) plus **Manage** and **Administration**, with no Explorer tree or "Simple sidebar / Show all" toggle.

## User Stories

### Slice 1: Tiles and List

1. As a user, I want a **Tiles | List** switch in the top bar of every overview, so that I choose how I read it.
2. As a user, I want every overview to open as Tiles until I choose otherwise, and each overview to remember its own choice in my browser.
3. As a user, I want a tile and a row of the same thing to show the same facts and offer the same actions, so that switching costs me nothing.
4. As a user, I want Integrations and Steps, which are tiles today, as a list too: one row each, with the columns a tile shows.
5. As a user, I want APIs, Mappers and Scripts, which are lists today, as tiles too.
6. As an operator, I want a Flow tile to show its Integration, Flow type and Flow status with Start and Stop, its Draft and Alert badges and its counts, as its row does.
7. As a user, I want the filter and the search to hold in both views.

### Slice 2: The path

8. As a user, I want each part of the path to open a menu of what is under it: **Integrations** lists the Integrations, an Integration its Flows, a Flow its Steps.
9. As a user, I want the page I am on to have that menu too, after its name, so that I can go a level down from where I am.
10. As a user, I want a choice from a menu to ask about my unsaved changes, as any other way out of an editor does.
11. As a user, I want the menu of **Steps**, **APIs**, **Mappers** and **Scripts** to list their records, so that I can go from one Script to the next.
12. As a keyboard user, I want to open a menu and choose from it without a mouse.
13. As a user, I want the same path on the pages one level below an overview that have none or their own: the import pages, Send, Variables, Connections, and Queues and Topics.

### Slice 3: The Explorer

14. As a user, I want a **Menu | Explorer** switch at the top of the sidebar, remembered in my browser.
15. As a user, I want the Explorer to list every Integration, the Default Integration first, each opening to its Flows and each Flow to its Steps.
16. As a user, I want the nodes I opened to stay open after a reload.
17. As a user, I want a click on a node to open it: the Integration's canvas, the Flow editor, the Step editor.
18. As a user, I want the node of the page I am on marked, with the nodes above it open, so that I see where I am.
19. As a keyboard user, I want the arrow keys, Home, End and Enter to work as in any tree.
20. As a user without the Admin role, I want to see the Integrations and the names of their Flows, without what I can't open.
21. As an Admin, I want a right-click on an Integration to offer Open, Edit, Export and Delete, and on a Flow Open, Rename, Move to Integration, Export and Delete, each doing what it does on the tile or the row.
22. As an Admin, I want to rename a Flow in place in the tree.
23. As an Admin, I want a right-click on a Step to offer Open, Rename and Delete, with the Steps around a deleted one joined as the Flow editor joins them.
24. As an Admin, I want an action that can't be done to say why: the Default Integration, a Handler Flow, a Source that is locked, a Flow that is open in the Flow editor.
25. As a user, I want the same menu from the keyboard and from a button on the node, so that it doesn't depend on a right-click.

### Slice 4: Tutorials and older documents

26. As a new user, I want the tutorials and the wiki to name the overviews, the path and the sidebar as they now are.

## Implementation Decisions

### Domain rules

- **Nothing changes in DIL or in what is stored.** These are three ways to look at and move through what exists.
- **The view of an overview is a preference of the browser,** per page, not of the user's account.
- **A menu and a tree node lead where a link already leads.** A Step opens in the Step editor, which is the Flow editor showing one Step.
- **A Step changed from the tree is saved as the Flow editor saves it:** the Flow, its Steps, the removed Steps and the links, in that order, by the same code.
- **The tree does not change a Flow that is open in the Flow editor.** The editor holds its own copy and would write over the change.
- **Only a Flow drawn on the canvas shows Steps.** A Camel route Flow is a leaf.

### Backend

- None. No endpoint, no schema change and no Liquibase changeset.

### Frontend

- **One switch component** for Tiles | List, next to the search toolbar's other parts; it stores the choice as the search toolbar stores its text.
- **A tile and a row draw their actions from one template,** so the two views can't drift.
- **The Flow row stays the one owner of a Flow's behaviour** (status, actions, Alerts) and draws itself as a row or as a tile.
- **The path component** gets the menus. A part says how to read what is under it; it is read when the menu opens.
- **The Explorer** reads a level when its node is first opened. It reads again when an Integration or a Flow changes anywhere in the app.
- **The sidebar collapsed to icons** shows the Menu's icons; the tree has no icon form.

## Testing Decisions

- **What makes a good test here:** behaviour at a seam: what a stored choice opens, what a menu lists, what a node does. Not what a tile looks like.
- **Seam A: the views (Jest).** The default, a stored choice, and the same items and actions in both views.
- **Seam B: the path (Jest).** What each part lists, read on open; empty and failed readings.
- **Seam C: the Explorer (Jest).** Levels read on open, remembered nodes, the node of the address, the keys, the menu per kind of node and per role.
- **Seam D: saving a Flow's graph (Jest).** A Step renamed or deleted outside the editor is stored as the editor stores it.
- **Prior art:** `search-toolbar.spec.ts`, `editor-path.spec.ts`, `navbar.spec.ts`, `integration-overview.component.spec.ts`, the Flow editor specs.

## Out of Scope

- APIs, Mappers and Scripts as nodes of the tree.
- Drag and drop in the tree. A Flow moves with **Move to Integration**.
- A path on the six overviews and on the Administration pages.
- The view of an overview kept on the server.
- A sort control on the tiles. They follow the order last chosen in the list.

## Further Notes

- **Decided with the user (2026-12-19):** the Explorer is a second mode of the sidebar, not a part of the Menu; every part of the path gets a menu; the view is remembered per page.
- **Changes** story 70 of `docs/specs/integrations.md` and slice 1 of `docs/specs/steps.md`: the sidebar they describe is the Menu.
- **Decided with the user (2026-12-20):** the Menu draws one line. Above it are the three levels, with no line between them. Under it is **Manage**, a group with Broker, Connections, Certificates, Gateway (the Gateway settings), Send and Variables, then Administration and the Gateway REST API. The overviews lose their Menu button and get **Import** in its place. Variables and Connections are pages of the sidebar now, so they have no path. This changes story 13 above, stories 70 and 75 of `docs/specs/integrations.md` and story 9 of `docs/specs/steps.md`.
- **To verify early:**
  - that a Flow read by its Integration carries its Steps, so the tree and the menus need no request per Flow;
  - which tutorial anchors point at a Flows row, before Flows opens as tiles.
