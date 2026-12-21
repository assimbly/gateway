# Spec: Scripts

> Status: slices 1 to 8 are built; slice 1 was this spec. Slice 7 was built as 7a (the code Step's side panel) and 7b (Move to a Script, and a Simple Script in Set body), slice 8 as 8a (Script Flows on the canvas), 8b (DIL import of script Steps), 8c (the form editor removed) and 8d (a script file imported as a Script). Slice 10 brings the tutorial and the older documents up to date. JOLT is built in the Gateway (slice 9) and in the runtime (slice R); a JOLT Script runs once the Gateway uses a runtime build that has slice R.
> Vocabulary follows the root `CONTEXT.md`. Architectural constraints: ADR 0001, "A Flow is a tree"; ADR 0002, "Every Endpoint is edited the same way"; ADR 0008, "A Script is used by a Step".

## Problem Statement

DIL has three levels: Integrations, Flows and Steps. Code sits between two of them:

- **A Script Flow is a Flow and a script editor in one.** It opens in a form editor of its own, with any number of Scripts in a list and tabs for "Source & result", "Error handler" and "Notes": things every Flow has, edited here in a second way.
- **A Script is not a thing.** It is a Step with the language as its Component and the code as its path. It can't be listed, named, tested apart from its Flow, or used by two Flows.
- **There are two ways to write code.** A Visual Flow has Groovy, XSLT, JSLT and JOLT Steps with a code box in the side panel, and Set body with an expression. They cover part of the same languages, and run through other Kamelets than a Script Flow's Scripts.
- **"Scripts" in the sidebar is a filter on the Flows list**, while APIs and Mappers next to it are pages of their own.

## Solution

A **Script** becomes a thing of its own at the Step level, as an API and a Mapper are: it has a name, a language and its code, it is edited in the **Script editor**, and a Step uses exactly one.

- **The Scripts list** in the sidebar shows every Script with its language and the number of Flows that use it.
- **The Script editor** has the code and nothing of a Flow: no Source, no Sink, no Error handler, no Notes. **Test** runs the Script once on a sample body.
- **A code Step** is an Action on the canvas whose Component is the language (Groovy, Python, …), so the picture says which language runs there. Its side panel shows the Script it uses and opens the Script editor, as a Mapper Step does for its Mapper.
- **A Script knows its Handler Flows:** the Flows that have a Step using it. One Script can serve many.
- **The Script Flow's form editor goes.** A Script Flow is a Visual Flow that starts as Source → code Step → Sink, as a Mapper Flow starts with a Mapper Step.

## Languages

| Language   | Step's Component | Runtime Kamelet           |
| ---------- | ---------------- | ------------------------- |
| Simple     | `setbody`        | `simple-script`           |
| Groovy     | `groovy`         | `groovy-script`           |
| Jactl      | `jactl`          | `jactl-script`            |
| JavaScript | `javascript`     | `javascript-script`       |
| Python     | `python`         | `python-script`           |
| XSLT       | `xslt`           | `xslt-script`             |
| JSLT       | `jslt`           | `jslt-script`             |
| JOLT       | `jolt`           | `jolt-script` (slice R)   |
| DataSonnet | `datasonnet`     | `datasonnet-script`       |

## User Stories

### Slice 2: The Script (backend)

1. As a user, I want a Script to have a name, a description, a language and its code, so that it is something I can find and manage.
2. As a user, I want two Scripts never to have the same name, whatever the case, so that a name says which one I mean.
3. As a user, I want to ask a Script for its Handler Flows, so that I know what a change touches.
4. As a user, I want deleting a Script that a Flow uses refused, naming those Flows, so that I can't break a Flow from another page.
5. As a user, I want changing the language of a Script that a Flow uses refused, because the Step shows the language.
6. As a user, I want the Scripts of an Integration I delete to stay, as its Mappers do.

### Slice 3: DIL export and import

7. As an operator, I want a Flow started or exported with its Scripts' code in it, so that the runtime and another Gateway get everything the Flow needs.
8. As an operator, I want an imported Flow's code Steps to use a Script again: the one that already has that language and code, or else a new one named after the Step, so that an export comes back whole.
9. As a user with an export of an old Script Flow, I want it to import with a Script per script.
10. As a user, I want a script that starts with `/`, such as a comment, to keep its first characters through an export and import.
11. As a user, I want **Import → Script** to make a Script from my file and open it in the Script editor.

### Slice 4: The Scripts list

12. As a user, I want **Scripts** in the sidebar to open a list of all Scripts with their name, language, number of Handler Flows and when they last changed.
13. As a user, I want that list to work as the Mappers list does: search, Menu | Add | Refresh, and Edit, Test, Export and Delete on a row.
14. As a user, I want Add to ask for the language first, so that a new Script opens with a small working example in it.

### Slice 5: The Script editor, Design

15. As a user, I want the Script editor to have the editors' top bar: the path, the name, Save and Design | Test.
16. As a user, I want the path to read `Integrations / <Integration> / <Flow> /` when I came from a Flow and `Scripts /` when I came from the list, so that I can zoom out.
17. As a user, I want the code in an editor that fills the page and colours the language, with one line saying how a script in this language reads the message.
18. As a user, I want a **Handler Flows** tab that lists the Flows using this Script, each a link to its editor.
19. As a user, I want a **Settings** tab with the description, the language and Delete.
20. As a user, I want to be asked before I leave with unsaved changes, and Ctrl+S to save.

### Slice 6: The Script editor, Test

21. As a user, I want Test to run my Script once on a sample body and show the resulting body, or the error the language reported.
22. As a user, I want the sample body kept with the Script, so that I don't type it again.
23. As a user, I want Test to say that a running Flow keeps the old code until it is restarted.

### Slice 7: The code Step

24. As a user, I want Groovy, Jactl, JavaScript, Python, XSLT, JSLT and DataSonnet in the step picker as Actions, so that I choose a language as I choose any Step.
25. As a user, I want a code Step's side panel to show the Script it uses, let me pick another of the same language, and offer **New script** and **Open Script editor**.
26. As a user, I want **New script** to make a Script named after the Flow and the language, with the starter example, and select it.
27. As a user, I want a code Step without a Script to make the Flow a Draft, with "Choose a script for this Step".
28. As a user, I want the Step on the canvas to show its Script's name.
29. As a user, I want Set body with the language Simple to offer a Simple Script in place of its expression, while a short expression typed in the Step keeps working.
30. As a user with a Step that still holds its code itself, I want it to keep running, and its side panel to show the code with **Move to a Script**.
31. As a user, I want an XSLT, JSLT or JOLT Step that points to a location (`file:`, `https:`, …) to keep its Path.

### Slice 8: Script Flows on the canvas

32. As a user, I want **New Flow → Script** to open the canvas with a Source, a Groovy Step and a Log Sink.
33. As a user with an old Script Flow, I want it to open on the canvas with its Scripts as Steps in a row, and to run as before.
34. As a user, I want the Flow's Source, Sink, Error handler and Notes edited where every Flow has them.

### Slice R: JOLT in the runtime

35. As a user, I want the runtime to run an inline JOLT specification and to try one on a sample body, as it does for JSLT.

### Slice 9: JOLT in the Gateway

36. As a user, I want JOLT among the Script languages, in the list, the editor, Test and the JOLT Step.

### Slice 10: Tutorial and older documents

37. As a new user, I want the "Running scripts" tutorial to follow the Script editor.

## Implementation Decisions

### Domain rules

- **A Script is Gateway-wide**, as a Mapper is. It belongs to no Flow.
- **A Step uses exactly one Script, and a Script one language.** Several scripts in a row are several Steps.
- **A code Step is an Action** whose Component is its language (see the table). A Script is never a Source or a Sink.
- **The Step points to the Script as a Mapper Step points to its Mapper:** the Script's name in its path and `scriptId` in its Options. A renamed Script is still found by its id.
- **Handler Flows are read from the Steps**, not stored: the Flows with a Step whose Options hold this `scriptId`.
- **A Script in use** can't be deleted and keeps its language. Its name, description and code can change; a running Flow gets the new code when it is restarted.
- **Deleting a Flow leaves its Scripts.** Cloning a Flow gives the clone the same Scripts.
- **Old code keeps running.** A Step of the old type `SCRIPT`, and a Groovy, XSLT, JSLT or JOLT Step with its code in its path, are exported as before. Nothing is converted at upgrade; **Move to a Script** converts one Step when the user asks.
- **Set body stays a Step of its own** for its other languages (constant, header, xpath, …). Only with a Script does it run as a Simple script.
- **The other content Steps** (JSONata, Velocity, Mustache, the validators) are not Scripts and don't change.

### Backend

- **Script:** a table of its own, shaped like the Mapper's. The changeset is shown for approval before it goes in.
- **REST:** `GET` and `POST /api/scripts`, `GET`, `PUT` and `DELETE /api/scripts/{id}`, and `GET /api/scripts/{id}/flows` for the Handler Flows (each with its id, name and Integration). All additive.
- **Roles** as for Mappers.
- **Deleting an Integration** moves its Scripts to the oldest Integration that remains, as it moves Mappers.

### Runtime mapping (no DIL format change)

- **A Step with a Script is written as DIL's `script` Step:** `<type>script</type>` with `<language>:<code>` as its uri, as a Script Flow's Scripts were. The runtime runs it with the `<language>-script` Kamelet in any Flow.
- **`scriptId` is not written.** It means nothing to the runtime or to another Gateway.
- **Try and run agree.** The runtime's script trial imitates the same Kamelets.
- **The runtime changes once,** for JOLT (slice R): an inline Kamelet and the trial. That is a change in the `runtime` repository with its own pull request; slices 2 to 8 don't wait for it.

### Frontend

- **The Script pages follow the Mapper pages:** a list and an editor under `/scripts`, built from the shared overview parts and the shared editor header, path and Design | Test toggle.
- **The languages** (label, editor mode, starter, hint) move from the Flow editor to the Script pages, and the Flow editor reads them from there.
- **The code Step's side panel** is a component of its own beside the Mapper Step's, chosen by the Step's Component.
- **The step picker's component list** gets JavaScript, Python and DataSonnet. The list is a copy of what the runtime reports, with Assimbly's own Steps added by hand as before.
- **The Script Flow's form editor is removed:** its Scripts list, the three tabs, the per-Script test results and the `?editor=script` filter of the Flows list. The Route editor, which shares the list code, stays.
- **Editor type `script` stays,** as `mapper` does: it says how the Flow was started and gives it its label and icon.

### Decided while building

- **An old Script Flow that ends in its last script is not a Draft,** though it has no Sink, so it keeps running as before (8a).
- **A Step of the old type `SCRIPT`** shows on the canvas as an Action named by its language, with "Script" under it. Its side panel shows the code read-only with **Move to a Script** (8a).
- **Set body offers a Simple Script under its expression** ("Or run a Simple Script in place of the expression"). With a Script it runs as the Simple code Step (7b).
- **Choosing a Script replaces all of a Step's options:** the Step keeps only `scriptId`, so a Set body Step that drops its Script starts again from an empty expression (7b).
- **DIL import** reuses the Script with the same language and content. Otherwise it makes one named after the Step, or `<Flow> <Language>` when the Step has no name, with ` 2`, ` 3`, … added while the name is taken (8b).
- **Importing a single script file makes a Script,** not a Flow around it: named as asked or after its language, numbered while the name is taken, and opened in the Script editor (8d).
- **JOLT is a Script language** (slice 9): its code is a JOLT specification, a JSON list of operations. Import does not guess JOLT from a `.json` file; the user chooses the language. A specification is sent to the runtime as it is, so it runs and can be tried only with a runtime build that has `jolt-script` (slice R).

### Schema changes (Liquibase)

- **Slice 2:** a new table `script`: id, name (unique), description, language, content, sample input, last modified, Integration. No other table changes.

## Testing Decisions

- **What makes a good test here:** behaviour at a seam: the rule and its reason, the Flows a Script reports, the DIL an export produces and what an import makes of it. Not what CodeMirror renders.
- **Seam A: Script rules (backend, JUnit, service level).** Unique name, known language, delete and language change refused while in use, Handler Flows found exactly (`scriptId=1` is not `scriptId=12`).
- **Seam B: DIL round trip (backend, JUnit).** A Flow with a code Step per language is exported, deleted and imported: the Steps and their Scripts are back. An old Script Flow export imports as Scripts. Old Steps that hold their code are exported as before.
- **Seam C: the Script pages and the Step panel (frontend, Jest).** The list, save and leave in the editor, a trial's result and error, picking and making a Script in a Step, Move to a Script, the Draft problem.
- **Prior art:** `ContentStepDilExportIntTest`, `FlowImportServiceIntTest`, `mapper-detail.component.spec.ts`, `mapper-step-editor.component.spec.ts`.

## Out of Scope

- Converting old Script Flows or old code Steps at upgrade.
- A Handler Flows list for a Mapper.
- Adding a Script Flow on the Integration canvas.
- Sample headers in Test, and running a Script against a real message of a Flow.
- Versions of a Script, or a Script that differs per stage.
- Scripts as Conditions on a Router or as expressions in an Option.
- JSONata, Velocity, Mustache and the validators as Script languages.

## Further Notes

- **Decided with the user (2026-12-17):** old Script Flows are not converted; the per-language Steps stay in the picker and call the Script editor; JOLT goes into the runtime first.
- **To verify early:**
  - that a DIL `script` Step runs between an Action and a Sink of a Visual Flow as it does in a Script Flow;
  - that Jactl, JavaScript and Python are served by the runtime build the Gateway uses;
  - the template header of Camel's JOLT component, for slice R.
