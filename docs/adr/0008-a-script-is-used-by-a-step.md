# A Script is used by a Step

A Script is a record of its own: a name, a language and its code. It is edited in the Script editor, and a Step of a Flow uses exactly one. Until now a Script was a Step of a Script Flow, a Flow with its own form editor that held any number of Scripts and edited its Source, Sink, Error handler and Notes in tabs. We changed it because that put a script at two levels at once. DIL has Integrations, Flows and Steps; an API and a Mapper are parts a Step uses, each with an editor a level below the Flow, and a Script now is too.

## What follows from it

- **One Script per Step.** Two scripts in a row are two Steps, and the Flow says in which order they run.
- **The Step's Component is the language.** A Groovy Step and a Python Step stay apart in the step picker and on the canvas, so the picture says what runs where. So a Script that a Flow uses keeps its language.
- **A Script can serve many Flows.** Its Handler Flows are read from the Steps each time, as Channels are read from Steps (ADR 0006). Nothing is stored for it, so the list can't disagree with the Flows.
- **A Script in use can't be deleted.** A Mapper can, which leaves its Step pointing at nothing; that is not copied.
- **The Step points to the Script by id in its Options,** as a Mapper Step does. The `step` table does not change.
- **DIL does not change.** A Step with a Script is written as DIL's `script` Step with the code in it, which is what a Script Flow wrote. The runtime sees no Script, only code, and an export needs no Script on the other side: the import finds or makes one.
- **Source, Sink, Error handler and Notes are the Flow's.** The Script editor has none of them, and the Script Flow's form editor is removed. A Script Flow is a Visual Flow that starts as Source → code Step → Sink.

## What we did not do

- **One "Script" Step for every language.** It would be one entry in the picker, but the canvas would no longer show the language.
- **Convert old Script Flows and old code Steps at upgrade.** They keep running as they are stored. A Step that holds its code itself is moved to a Script when the user asks. The Groovy Step ran in the sandbox component and a Script runs as the language's expression, so a silent conversion could change what a Flow does.
- **Keep code editable in the Step.** Two places to write code is what this replaces (and where ADR 0002's "every Endpoint is edited the same way" had already been left for the code box).
