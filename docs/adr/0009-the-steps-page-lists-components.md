# The Steps page lists Components

Steps is the third level of DIL, and its page in the Gateway is the Catalog: a tile for every Component and Router kind. A Step itself is listed only under a Component, as one of its uses. We wanted the three levels to work alike, and the first two list their own things: the Integrations overview lists Integrations and the Flows list lists Flows. A Step is different. It is not a thing on its own: it belongs to exactly one Flow, and what it is, is a Step type, a Component with a path, and Options. A list of every Step of every Flow would be a long table of "File" and "Log" rows that says nothing without its Flow. What users ask at this level is "what can a Step be" and "where is this one used", and both start from the Component.

## What follows from it

- **Three words stay apart.** A Component is the kind (File, SFTP, Kafka). A Step is one use of a Component in one Flow. An API, Mapper or Script is a record a Step uses (ADR 0008). The Catalog shows the first, Used in the second, and the nested sidebar entries the third.
- **Uses are read from the Steps each time,** as Channels (ADR 0006) and a Script's Handler Flows (ADR 0008) are. Nothing is stored for them, so the list can't disagree with the Flows.
- **The Catalog and the step picker show the same list** (ADR 0002). A Component the picker offers has a tile, and a tile can be picked.
- **A Step gets a page through its Flow.** The Step editor is the Flow editor showing one Step, at the Flow editor's address with the Step's id. The Step's changes wait for the Flow's Save, because a Flow is saved as a whole and its Draft rules read all its Steps.
- **DIL does not change** and nothing is stored: no table, no column.

## What we did not do

- **A list of all Steps as the overview.** It is what Used in gives per Component, where a row means something.
- **A Step editor with a Save of its own,** as the Mapper and Script editors have. A Mapper is a record; a Step is a part of a Flow, and saving one alone would let a Flow's Links and its Draft state disagree with its Steps.
- **A tab of Kamelets, as Karavan and Kaoto have.** DIL's Kamelets are the templates the runtime builds routes from. A user picks a Component and a Step type, never a Kamelet.
- **A fourth entry "Catalog" or "Others" beside APIs, Mappers and Scripts.** Steps would then open nothing, while Integrations and Flows open their overview.
