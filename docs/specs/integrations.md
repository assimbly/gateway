# Spec: Integrations

> Status: slices 1 to 24 were built, and then simplified to match `next-app` cohesion: one-whole/unfed/Camel-route rules are non-blocking warnings, Flow roles are derived visual badges, Integration runtime/lifecycle runs on the backend, and single-edge canvas channel editing replaces auto-fan-out and multi-sender bulk rewrites.
> Vocabulary follows the root `CONTEXT.md`. Architectural constraints: ADR 0001, "A Flow is a tree"; ADR 0003, "An Operation is the Source of its Handler Flow"; ADR 0006, "A Channel is held by its Flows"; ADR 0007, "An Integration is one whole".

## Problem Statement

The Gateway shows what runs one Flow at a time. That fits the integration specialist and the citizen developer. An enterprise architect, business analyst, process engineer or manager wants to see something else: which business processes run, which applications they touch and how the Flows of one process hang together. Today that can't be seen:

- **Nothing groups Flows into a process.** The Flows list is flat. "Order process" exists only in naming conventions.
- **How Flows hand messages to each other is hidden.** It is a Call Flow Step inside one Flow, or a queue name typed in two places.
- **Outside applications appear nowhere**, except as a host name in an Endpoint.
- **The level exists but is hidden.** DIL has three levels (integrations, flows, steps) and every Flow already belongs to an Integration, but the Gateway shows that as one row on **Administration → Gateways**.

## Solution

An **Integrations** page at the top of the sidebar, above Flows, APIs, Mapper and Broker, with a divider below it.

- **The overview** shows every Integration as a tile: name, description, Integration status with one main action, the number of Flows and Systems, and an Alert badge.
- **Opening a tile** shows the Integration's canvas: each Flow is a node, each Channel an arrow, and the Systems sit at the edges. Flows connect like a data flow, as in Apache NiFi or Node-RED: any Flow can send to any other, and several Flows can send to one.
- **A Channel is drawn, the Flows hold it** (ADR 0006). Drawing a Channel writes Steps into the two Flows; opening the canvas reads them back. The picture can't disagree with what runs.
- **Zooming in:** a click selects a Flow and shows it in a side panel, a double click opens its editor. From there everything works as today, down to a single Step.

## User Stories

### Slice 1: The overview

1. As an architect, I want **Integrations** at the top of the sidebar with a divider below it, on integration and full Gateways, so that the process view comes first.
2. As an architect, I want every Integration shown as a tile with its name and description, so that I can read which processes run here.
3. As an operator, I want each tile to show its **Integration status** (Running, Stopped, Paused, Error, or "3 of 5 running") with one main action that fits it, so that I can start or stop a whole process.
4. As an operator, I want an Integration with a Draft not to start, with Start naming its Drafts, so that a process never runs half-finished.
5. As an operator, I want a tile to show "5 Flows · 2 Systems" and an Alert badge when any of its Flows has Alerts, so that I see where to look.
6. As a user, I want to create an Integration with a name and a description, edit both, and export it, so that a process is something I can manage.
7. As a user, I want deleting an Integration that still has Flows to list those Flows and to say they must be moved or deleted first, and to offer deleting it with all its Flows (its APIs and their Handler Flows included) only once none of them is running or paused, so that I can't remove a process's Flows by accident, nor leave Flows running without their design.
8. As an administrator, I want **Gateways** under Administration to become **Gateway settings**: one form for stage, type, environment name and default components that holds for every Integration.
9. As a first-time user, I want an empty overview to show a **New Integration** card.

### Slice 2: The Flows list

10. As a user, I want the Flows list to show all Flows of the Gateway with an **Integration** column and a filter, so that I can work across processes.
11. As a user, I want New Flow to make a Standalone Flow, without asking for an Integration, so that a Flow of its own is quick to make (changed by slice 20; it used to ask for the Integration).
12. As a user, I want **Move to Integration** on a row, so that I can split today's single Integration into processes.

### Slice 3: The read-only canvas

13. As an architect, I want an Integration's Flows drawn as nodes with their name, editor type and Flow status, so that I see what the process is made of.
14. As an architect, I want a Handler Flow labelled with its Operation and API, such as `POST /orders`, so that I see where requests enter.
15. As an architect, I want every hand-over between two Flows drawn as a Channel with its kind (Sync, Async, Queue, Topic), so that I can follow a message through the process.
16. As an architect, I want a Channel from a Call Flow that waits for the answer drawn with a reply mark, so that I can tell a call from a hand-over.
17. As an architect, I want a Flow of another Integration that mine exchanges messages with drawn faded, with the name of its Integration, so that I see where processes touch.
18. As an architect, I want a Flow with several ends to show one named way out per end, so that I can see which messages a Channel carries.
19. As a user, I want a click on a Flow to open a side panel with its name, type, Flow status and **Open editor** (and **Open API** or **Open Mapper** where they apply), and a double click to open its editor, with a breadcrumb `Integrations / <Integration> / <Flow>` leading back.
20. As a user, I want Flows without saved positions laid out automatically from left to right.
21. As a user, I want a loop of Sync Channels marked with a warning, so that I notice a process that never ends.

### Slice 4: Editing the canvas

22. As a user, I want to drag Flows on the canvas and have their positions saved, so that my layout stays.
23. As a user, I want to add a new Flow (Visual by default, Script or Mapper; Camel route only in the Default Integration, since slice 19) or move an existing one in, so that I build a process on the canvas.
24. As an operator, I want Start and Stop for one Flow in the side panel, so that I don't have to leave the picture.
25. As a user, I want one Save and a warning before I leave with unsaved changes.

### Slice 5: Sync and Async Channels

26. As a user, I want to draw a Channel by dragging from one Flow to another, so that connecting Flows takes one gesture.
27. As a user, I want drawing a Channel to add a receiver and never replace what the Flow already does, so that every receiver gets every message.
28. As a user, I want the Channel kind set on the receiving Flow, and changing it to ask for confirmation naming every sender, because all Channels into one Flow share a kind.
29. As a user, I want deleting a Channel to leave the sending Flow with an open end, marked as a Draft, so that I know it needs a new end.
30. As a user, I want Save to store the Integration and every changed Flow together or not at all.
31. As an operator, I want changed Flows that are running marked "restart to apply", so that I know the change isn't live yet.

### Slice 6: Queue and Topic Channels

32. As a user, I want Queue and Topic offered when the Gateway has a Broker to use, and shown disabled with the reason when it doesn't.
33. As a user, I want to name a Topic, so that several Flows can listen to it.

### Slice 7: Systems

34. As an architect, I want to define a System once and place it on any Integration's canvas, so that "SAP" is one thing across processes.
35. As an architect, I want to draw a line with a direction between a System and any Flow, so that the picture shows who sends and who receives.

### Slice 8: Camel route Flows

36. As a Camel engineer, I want the canvas to read where my route receives from and sends to and draw its Channels, so that hand-written Flows are part of the picture.
37. As a Camel engineer, I want a Channel my route doesn't match flagged, with the Endpoint to use, so that I can fix the route myself.

### Slice 9: Export and import

38. As an operator, I want an Integration's export to carry its description, each Flow's position and its Systems, and its import to restore them.

### Slice 10: Editor type and Flow role

39. As an architect, I want a Flow's role (Source, Action or Sink) stored with the Flow and carried by its export, so that the process reads the same everywhere.
40. As a user, I want the editor a Flow is made in (Visual, Mapper, Script, Camel route, API) kept apart from its role, so that a Mapper or API Flow shows as such.

### Slice 11: Roles on the canvas

41. As an architect, I want every Flow card to show its role, and a Flow without one to show the role its Channels suggest, drawn dashed, so that I see where the process starts and ends.
42. As a user, I want to pick a Flow's role in the side panel and store it with Save.

### Slice 12: Adding Flows on the canvas

43. As a user, I want an empty Integration to show the canvas with a big +, so that I start building right away.
44. As a user, I want a + after a Source or Action Flow and before an Action or Sink Flow, offering the roles that fit there and the Channel kind, so that I build the process step by step.
45. As a user, I want a Flow I add to be created on the canvas at once, and only a double click to open its editor.

### Slice 13: Systems by role

46. As an architect, I want to add a source System to a Source Flow, an enrich System to an Action Flow and a destination System to a Sink Flow from the Flow itself, placed beside it, so that the outside world is part of the picture.

### Slice 14: The path everywhere

47. As a user, I want every Flow editor to show `Integrations / <Integration> / <Flow>`, also for a Flow in the `default` Integration, so that I can always navigate back.

### Slice 15: Canvas review

48. As a user, I want the Add a Flow dialog to ask the name first and offer the Flow types that fit the role, Visual Flow or API for a Source and Visual Flow or Mapper for an Action or Sink, with an API added on the canvas as the Handler Flow of its `POST /` Operation, so that I only see choices that make sense.
49. As a user, I want to rename a Flow from the canvas side panel, stored at once and checked like a new Flow's name, and see each Flow's editor type as an icon on its card and in the panel, so that I can fix a name where I see it and tell the Flow types apart at a glance.
50. As a user, I want opening a Flow's, API's or Mapper's editor from the canvas to save the canvas first instead of asking, staying on the canvas with the reason when that save fails, while leaving the canvas any other way still asks, so that I can edit a Flow without a question about the canvas.
51. As a user, I want Systems marked on the canvas and in their dialogs as illustration only, and a System's website url stored with it, carried in its export and opened in a new tab by a double click on its card, so that I know a System does nothing at runtime and can reach the application it stands for.
52. As a user, I want the Add a Flow dialog to suggest `<Integration> <Role> <n>` as the name, such as `Order Source 1` (`Source 1` in the default Integration), with the whole suggestion selected, so that a new Flow gets a clear free name and my first keystroke replaces it.
53. As a user, I want a Flow's side panel to say Edit flow, a Mapper Flow's to have Open mapper, which opens its Mapper or, when its Mapper Step has none, saves the canvas, creates a Mapper named `<Flow> Mapper`, attaches it and opens it, and an API Flow's to have Open API Designer, so that each button says where it takes me and a new Mapper Flow gets its Mapper in one click.
54. As a user, I want adding an API on the canvas to create it in the Integration with a `POST /` Operation and show that Operation's Handler Flow, named as the API, as a Source card, placed as a new Visual Flow is but not joined to another Flow, from which Edit flow opens the Handler Flow and Open API Designer opens the API, so that I see my API on the canvas first and design it from there.
55. As a user, I want a Channel drawn from an API's Response on the canvas, by dragging or by its + after, to call the next Flow over Sync or Async: the canvas puts a Call Flow that waits for the answer right before the Response, so the API answers with that Flow's result, and deleting that Channel takes the Call Flow out again, so that an API can hand its request to another Flow without the Flow editor.

### Slice 16: Demo feedback

56. As an architect, I want a Flow's notes shown on the canvas, on hover of its card and in its side panel, where an edit button turns them into a field with Save and Cancel (Ctrl+Enter saves, Escape cancels) that stores them at once, as a rename does, so that I can read and write what a Flow is for without opening it.
57. As a user, I want Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) to undo and redo the canvas edits that wait for Save (moves, roles, Channels, kinds, Systems and their lines, Flow deletes) and the Flows I add, each add with its kind change and Channel as one step, while other changes stored at once (a rename, notes, an attached Mapper, an added API, an edited System) are never undone, and Save, Refresh and opening another Integration clear the history, so that I can try things on the canvas without fear.
58. As a user, I want to delete a Flow of this Integration from the canvas with the Delete key or its panel's Delete button, when it is stopped, is not an API's Handler Flow and no Camel route sends to it, taking its Channels (the senders' hand-over Steps; a Topic sender keeps its Step while other listeners remain) and its System lines with it, waiting for Save and undoable until then, with Save refusing while it runs, so that I can clean up a process where I see it.
59. As an operator, I want a Design | Stats switch (`?view=stats`) whose read-only Stats view lists every Flow of the Integration in its sidebar with its status, completed, failed and pending messages and its last completed and failed time, where a click on a card or row selects the Flow and shows all its stats as the Flows list's stats popover does, with Open in Test mode and a way back to the list, and a double click on a card opens the Flow in the Flow editor's Test mode, saving unsaved canvas changes first, so that I can see how a process runs and test the Flow that needs it. (Slice 24 makes this the Stats tab of Test.)

### Slice 17: The Default Integration

60. As a user, I want the Gateway's first Integration shown as the first tile with a **Standalone Flows** badge and a line that says what it is for, so that I know where Flows live that are not part of a process.
61. As a user, I want the Default Integration's Delete disabled with the reason, so that the Standalone Flows always have a place.

### Slice 18: One whole

62. As an architect, I want an Integration whose Flows are not all joined to show **Not connected** on its tile and canvas, with the loose Flows named and marked, so that I see what doesn't belong or isn't finished.
63. As a user, I want Save on the canvas refused while a Flow is loose, naming those Flows and saying to draw a Channel or move them to the Default Integration, so that an Integration I save is one process.
64. As a user, I want an API with several Operations to count as one whole, so that an API fits in an Integration.
65. As a user, I want the Default Integration's canvas to save as before, so that Standalone Flows need no Channels.

### Slice 19: Camel route Flows are standalone

66. As a Camel engineer, I want Camel route offered only for a Standalone Flow, and a Camel route Flow refused in any other Integration with the reason, because the canvas can't keep a hand-written route joined.
67. As a user, I want a Camel route Flow that already sits in another Integration flagged on its canvas, with Save refused until it is moved to the Default Integration, so that I know what to fix.

### Slice 20: New Flow is a Standalone Flow

68. As a user, I want New Flow on the Flows list to offer one generic Flow (Visual) and the specialized ones (API, Mapper, Script, Camel route) apart, so that I see which is the normal way.
69. As a user, I want the Flows list to take `?editor=script` and show only Script Flows, so that scripts can be listed. (Replaced by the Scripts list of `docs/specs/scripts.md`.)

### Slice 21: The sidebar in three layers

70. As a user, I want the sidebar grouped by layer, with a divider between the groups: **Integrations**; **Flows**; **APIs**, **Mappers** and **Scripts**; then **Broker**, so that the menu reads as the three levels of DIL. (Changed by `docs/specs/steps.md`: the third group is **Steps**, with APIs, Mappers and Scripts nested under it.)
71. As a user, I want **Scripts** to open the Flows list showing only Script Flows, and only that entry highlighted there and in a Script Flow's editor. (Changed by `docs/specs/scripts.md`: Scripts opens the Scripts list.)

### Slice 22: The path in every editor

72. As a user, I want the API designer and the Mapper editor to show the path `Integrations / <Integration> / <Flow> /` before their name when I opened them from a Flow or from the canvas, each part a link, so that I can always zoom out a level.
73. As a user, I want the API designer opened from the APIs list to show `Integrations / <Integration> /`, and the Mapper editor opened from the Mapper list to show `Mappers /`, because a Mapper is Gateway-wide and belongs to no single Flow.

### Slice 23: Start and stop on the canvas

74. As an operator, I want the Integration status and its actions (Start, Stop, Pause, Resume, Restart) in the canvas header, as on the tile, disabled with "Save first" while the canvas has unsaved changes, so that I can run a process from its own page. (Slice 24 moves them to the Tester.)

### Slice 24: One top bar everywhere

75. As a user, I want every overview (Integrations, Flows, Scripts, Mappers, APIs) to end its top bar in **Menu | Add | Refresh**, where the Menu holds Variables and Connections, which always open the central pages, and the page's own Import and Send, or the Flow import and the message sender where a page has none, so that every list works the same way.
76. As a user, I want the canvas header to show `Integrations /` and the Integration's name in the editors' name field, a changed name waiting for Save as the canvas changes do, so that I rename an Integration where I see it, as I rename a Flow.
77. As a user, I want the canvas to have no Undo and Redo buttons, only Ctrl+Z and Ctrl+Y, as the editors have, so that its top bar matches theirs.
78. As an operator, I want a Design | Test toggle on the canvas (T switches, `?view=test`), Test being the read-only canvas with a **Tester** tab and a **Stats** tab (`&tab=stats`; the old `?view=stats` still opens it), switching to Test saving unsaved changes first, so that the canvas works as the Flow editor does.
79. As an operator, I want the Tester to switch between **Integration** and **Flow**: Integration with the Integration's Start, Stop and the rest and its Flows with their status and counts, Flow with the Flow editor's Tester and that Flow's own Start, Stop and the rest, while Design has none, so that running and testing live in one place.
80. As an operator, I want to send a test message into a Source Flow of the Integration from the Tester's Integration level, which starts the Flow first when needed, and see the counts of the Flows after it go up, so that I can test the whole process.

## Implementation Decisions

### Domain rules

- **An Integration is the existing `Integration`:** the entity, the REST resource and DIL's `<integration>`. No new aggregate and no second name.
- **Every Flow belongs to exactly one Integration.** Today's Flows stay in the Integration that exists, which becomes the first tile. A Flow is moved to another Integration or deleted; it is never in none.
- **The node on the canvas is a Flow**, of any editor type. A Handler Flow is a node of its own. A Mapper Flow is a Visual Flow that starts as Source → Mapper Step → Sink.
- **A Channel is Steps** (ADR 0006):

  | Kind  | Sending Flow's end                   | Receiving Flow's Source       |
  | ----- | ------------------------------------ | ----------------------------- |
  | Sync  | Call Flow Sink, sync                 | Call Flow Source              |
  | Async | Call Flow Sink, async                | Call Flow Source, async       |
  | Queue | queue Sink naming the receiving Flow | queue Source                  |
  | Topic | ActiveMQ Sink on a named topic       | ActiveMQ Source on that topic |

- **The receiving Flow sets the kind.** Every Channel into one Flow has the same kind. Changing it rewrites a single sender automatically; when multiple Flows send to the receiver or share its Topic, the canvas guides the user to the Flow editor so each sender is updated explicitly.
- **A Channel starts at one end of the sending Flow.** A Flow with one end has one way out. A Flow whose Router gives it several ends has one way out per end, named after the Branch.
- **Drawing a Channel** writes a hand-over Sink on an open end, a starter Sink, an unchosen Sink, an existing fan-out Router, or before an API Response. Dragging off an already-configured non-starter Sink refuses with a hint to open the Flow editor and add a Router or branch explicitly.
- **A Call Flow Action** (request and reply) is drawn as a Channel with a reply mark. It is made in the Flow editor, not drawn here.
- **Flow roles are derived visual badges.** The canvas derives a Flow's role badge (Source, Action or Sink) purely from its Channels and handler status (`roleOf`): no inbound Channel (or a Handler Flow, whose Source is its Operation) is a Source, no outbound Channel a Sink, anything else an Action. Roles are not edited or validated on save.
- **An Integration is a graph.** Several Flows may send to one, and loops are allowed. A loop made only of Sync Channels gets a warning.
- **Connectivity warnings** (ADR 0007): in non-Default Integrations, loose Flows (not joined to the largest connected group, where Handler Flows of one API count as joined) and unfed non-Source Flows are shown as non-blocking warnings on the canvas and tile, without refusing Save.
- **The Default Integration** (slice 17) is the Gateway's oldest Integration. It holds the **Standalone Flows**, shows no connectivity warnings, and can't be deleted. Camel route Flows can live in any Integration and their Channels are read from XML without rewriting the route.
- **Deleting a Channel** removes the sender's hand-over. If that leaves an open end, the Flow is a Draft. The receiver keeps its Source.
- **A Camel route Flow is read, never rewritten.**
- **Integration status is computed on the backend, never stored:** `GET /api/integrations/runtime` and `GET /api/integrations/{id}/runtime` return Flow statuses, alert counts, and outdated flags; `POST /api/integrations/{id}/{action}` orchestrates Start, Stop, Pause, Resume, and Restart in receiver-first order (stopped in reverse) directly in-process.
- **Start** starts every Flow, receivers before senders. **Stop** goes the other way. While any Flow is a Draft, the Integration can't start, resume or restart: Start is blocked and names the Drafts. Stop and Pause still work, Drafts included, and a single Flow that isn't a Draft can still be started on its own. With a loop there is no such order, and any order is used.
- **A System** has a name and an optional description. Its line to a Flow has a direction: the System sends to the Flow, the Flow sends to the System, or the Flow **enriches** from the System (asks it and carries on with its answer, drawn with two arrowheads). Neither is checked against the Flow's Steps. Added from a Flow, the role picks the direction: Source → sends to the Flow, Action → enrich, Sink → the Flow sends to it.
- **Gateway settings** (stage, type, environment name, default components) stay columns on each Integration. One form writes the same values to all of them, and a new Integration starts with them.
- **Variables, Mappers, Connections and APIs are Gateway-wide.** A new Handler Flow starts in the Integration its API points to.

### Backend

- **Integration:** a description; a delete guard that refuses while it has Flows or APIs, unless asked to delete them with it while none runs or is paused; its Mappers and environment variables, used Gateway-wide, move to the oldest Integration that remains; create copies the Gateway settings of the existing Integrations. Create and update ignore the Gateway settings they are sent, except for the very first Integration.
- **Gateway settings:** one update that writes to every Integration. Administrators only. It is the only way to change them, besides an import into a Gateway without another Integration.
- **Flow:** its position on the Integration canvas. Moving a Flow is an update of its Integration.
- **A new save endpoint** stores an Integration, its Flows' positions and the changed Steps and Links of several Flows in one transaction. The Flow designer saves through the existing Step and Link resources; that can't be all or nothing across Flows.
- **Systems:** CRUD, placement on an Integration's canvas, and lines to Flows.
- **A Flow added on the canvas** is created by its own endpoint (`POST /api/integrations/{id}/flows`) with its editor type (Visual or Mapper), position and first Steps, in one transaction. Its Channel is saved with the canvas Save.
- **An API added on the canvas** is created by its own endpoint (`POST /api/integrations/{id}/apis`) with its name, base path and position, in one transaction: the API, one `POST /` Operation and its Handler Flow, through the API designer's rules. The Handler Flow gets the API's name, which no other Flow may have, and the position, and is returned.
- **Roles:** any signed-in user may create and edit Integrations and Systems, as with Flows.
- **Deleting Flows on the canvas** (slice 16): the canvas save DTO gets an additive `deletedFlows` list of Flow ids. Save deletes them in the same transaction as the rest and refuses while one of them runs.
- **The Default Integration** (slice 17): an Integration is returned with an additive, read-only `standalone`, true for the oldest one. Delete refuses it. Nothing is stored for it.
- **Runtime summary & lifecycle** (`IntegrationRuntimeService`): `GET /api/integrations/runtime` and `GET /api/integrations/{id}/runtime` aggregate Flow statuses, alert totals, and outdated flags; `POST /api/integrations/{id}/{action}` executes start/stop/pause/resume/restart in topological `IntegrationChannels.startOrder(...)` order (reversed for stop).
- **Connectivity & Camel route Flows:** loose Flows, unfed Flows, and Camel route Flows inside non-Default Integrations are allowed on Save/Move/Import and surfaced as non-blocking warnings in the UI.

### Runtime mapping (no runtime change)

- **Sync and Async → `flowlink`.** The runtime addresses a hand-over by the receiving Flow's id (`transport:flowId`) on both ends, which is why the receiving Flow sets the kind.
- **Queue → the runtime's `queue` Source and Action**, which use a Broker queue named after the receiving Flow.
- **Topic → the `activemq` component with a topic path.** The runtime has no topic Kamelet.
- **Fan-out → the `link` Router**, which sends the message to all its outbound Links. The Gateway already knows it as a List Router without a Default branch.

### Frontend

- **Sidebar:** Integrations first, then a divider. `/` stays the Flows list.
- **Route:** the overview and canvas need their own path. `/integration` is the old Gateways page, and the sidebar marks every path that starts with it as Administration; both change in slice 1.
- **New module: the Integration graph model.** Plain TypeScript, next to the Flow graph model, with no Angular or Foblex dependency. It builds Flows and Channels from the Flows' Steps, applies the operations (draw, delete, change kind, move, add), answers the queries (status summary, start order, warnings) and returns the Flows that changed.
- **The canvas** is built on Foblex Flow, like the Flow designer. Unlike there, connectors are draggable.
- **Starting and stopping an Integration runs on the backend** via `POST /api/integrations/{id}/{action}`, passing the list of Draft Flow ids computed by the Flow graph model so Drafts are skipped/reported consistently.
- **A Flow's notes** (slice 16) show in a tooltip on its card, after a short delay and cut after about 500 characters, and in full in its side panel. The tooltip closes when the card is pressed, so it never covers a drag. Edited in the side panel, they are stored at once on the Flow read fresh, as a rename is, not with Save, so the canvas's unsaved changes stay unsaved and no undo brings back the old notes. A running Flow needs no restart for them.
- **Undo and redo** (slice 16) run in the UI only. Only edits that wait for Save are in the history, and the Flows added on the canvas. A change stored at once is not, and Save, Refresh and opening another Integration clear it.
- **An undone add** (slice 16) is a deleted Flow: the Flow is stored already, so until Save it is missing from the canvas, which shows unsaved changes, and Save deletes it as a Flow deleted on the canvas, after reading its status (a Flow never started is `unconfigured`, which counts as stopped). Redo before Save brings it back as stored. An added API is not undone, as its Handler Flow can't be deleted on the canvas.
- **Test** (slice 24, which replaced the Stats view of slice 16) is the same canvas, read-only, chosen by `?view=test` (Stats tab `&tab=stats`) so a link or a reload keeps it. A click selects a Flow; Escape, the back button or a click on the empty canvas deselects it. Opening a Flow from it saves the canvas first, as opening an editor does. The stats are read while the canvas is in Test, on either tab.
- **The Tester** (slice 24) is a component of its own beside the canvas component. Its Integration level sends into a Source Flow with the Flow test run the Flow editor uses; nothing runs a message across Flows on the server, the counts of the Flows after it show where it went.
- **The Menu** (slice 24) is one shared component; Variables and Connections are fixed, Import and Send are handed in by each overview.
- **Side panels** (slice 16): status on top, then name, notes and facts; one primary action and a More actions menu, as in the lists.
- **Loose Flows** (slice 18) are found by the Integration graph model, which the tile, the canvas warnings and Save all ask. The server check is the second line, for a client that skips the first.
- **The path** (slice 22) is one shared component, used by the Flow editor, the API designer and the Mapper editor. The Flow an editor was opened from is passed as a `flow` query parameter by every link that zooms in; an editor opened without it shows the path as far as it knows it.
- **Scripts in the sidebar** (slice 21) is the Flows list with `?editor=script`, not a page of its own. (`docs/specs/scripts.md` makes it the Scripts list.)

### Schema changes (Liquibase)

Each changeset is shown for approval before it goes in, with its slice.

- **Slice 1:** `integration` gets a description column.
- **Slice 4:** `flow` gets two nullable columns for its position on the Integration canvas.
- **Slice 7:** three tables: the System, its placement on an Integration's canvas, and its lines to Flows.
- **Slice 10:** `flow.type` is renamed to `editor_type` (values mapped to `visual`, `mapper`, `route`, `script`, `api`), and a new nullable `flow.type` holds the role.
- **Slice 15:** `external_system` gets a nullable `url` column, up to 2048 characters, for the System's website.

### DIL export and import

- **Description** is written as the integration's `notes`, **a Flow's position** as `coordinates` on the flow, and **Systems** in the integration's `properties`. The runtime's `dil.xsd` already allows all three at those levels.
- **Channels are not exported as such.** They are the Flows' Steps, which are exported as today. A Step or Camel route names the receiving Flow by its id, which can be another one after an import, so the import changes it for every Flow in the file. A Flow of another Integration is not in the file and keeps the id the file has.
- **A Flow's role** is written as the flow's `type`, its **editor type** under the flow's `options`. An old export, whose `type` is the editor type, still imports.
- **A System's website** is written as an optional `url` after its `description`. Import treats it as the description: a System that already exists keeps its own, and a url that is not an http or https one is skipped with a warning while the System is still imported. A new System whose name or description is too long is skipped with a warning.
- **Gateway settings** in the file are used only when the Gateway has no other Integration. Otherwise the Gateway keeps its own, so an import never gives one Integration other settings than the rest.
- **A Flow keeps exactly the Steps in the file.** Imported into another Integration than the one it is in, it leaves its position and its lines to Systems behind.

## Testing Decisions

- **What makes a good test here:** it checks behaviour visible at a seam: the Channels read from a set of Flows, the Flows returned after an operation, the rejection and its reason, the DIL an export produces. It never checks what Foblex renders.
- **Seam A: the Integration graph model (frontend, Jest).** The main seam:
  - reading Channels of every kind from Flows, including a Call Flow Action, a Flow with several ends, a Flow of another Integration and a Camel route Flow
  - drawing a Channel from an open end, from an end that already delivers (fan-out) and into a Flow that already has senders
  - changing the kind on a receiver with several senders
  - deleting a Channel, and the Draft that results
  - loops and their warning, start order, and the status summary with Drafts
- **Seam B: the save endpoint (backend, JUnit).** Several Flows change together; a failure in one leaves all of them as they were.
- **Seam C: Integration rules (backend, JUnit, service level).** The delete guard, Gateway settings written to every Integration, a new Integration taking them over.
- **One whole, at seams A and B** (slice 18): one group, two groups, an API with three Operations, two Flows joined only through a Flow of another Integration, no Flow, one Flow. Both seams get the same cases, so the two readers of Channels can't drift apart unnoticed.
- **Seam D: DIL round trip (backend, JUnit).** Export an Integration with a description, positioned Flows and Systems; import it again; all three are back.
- **Prior art:** `flow-graph.spec.ts` and the DIL round-trip tests. The old JHipster tests are not revived.

## Out of Scope

- Storing Channels on the Integration (ADR 0006).
- A Flow in several Integrations, or in none.
- Refusing a Flow editor save, a Flow move or an import that leaves an Integration with a loose Flow; that is shown, not refused (ADR 0007).
- Moving loose Flows to the Default Integration automatically, or a wizard that splits it into Integrations.
- Dropping `mapper`, `api` or `script` as editor types: the three layers are a matter of how the Gateway shows them.
- A Routes entry in the sidebar, or a Scripts page of its own (which `docs/specs/scripts.md` adds later).
- An API as one node. (Mapper is an editor type of its own, but it is built and edited as a Visual Flow.)
- A dedicated `topic` Kamelet, or any other runtime or schema change.
- Rewriting a Camel route's XML.
- Tying a System to a Connection or a Step, or checking its lines against what a Flow does.
- Message counts on Channels and other monitoring on the canvas beyond Flow status.
- Stats badges on the Flow cards; the Stats view shows the numbers in its sidebar only.
- One landscape picture across all Integrations and Systems.
- A settings table for the Gateway.
- Changing the start page.

## Further Notes

- These decisions come from a grilling session. Rounds 1, 2 and 3 were accepted as recommended. Round 2b reversed three round 1 decisions after a clarification: the Integration is DIL's integration level and not a new concept beside it, a Flow is in exactly one Integration, and the node is a Flow, not a "Block" that could also be an API.
- **To verify early, because the design leans on them:**
  - the exact Steps of a Sync and an Async hand-over. The catalogue has both `flowlink` with a `transport` option and a separate `flowlink-async`.
  - that the Gateway can offer the runtime's `queue` Source and Action, and which Broker connection they use. This decides when Queue and Topic are "available".
  - that each Branch of a `link` Router can end in a hand-over Sink, and that every receiver then gets the message.
  - that an `activemq` Source and Sink on the same topic work as a Topic Channel.
- **Decided while writing this down, not in the session:** Stop goes senders first; a System has an optional description; a Handler Flow is added to a canvas by moving it in, and new Operations are still made in the API editor.
