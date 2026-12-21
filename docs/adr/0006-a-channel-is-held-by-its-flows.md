# A Channel is held by its Flows

An Integration is DIL's integration level: an Integration is made of Flows, and a Flow of Steps. Its canvas shows Flows joined by Channels, but a Channel is not stored on the Integration. It is the Steps in the two Flows: the sending Flow's hand-over (a Call Flow, queue or topic Sink) and the receiving Flow's Source. We first planned a new entity next to `Integration`, with its own members and stored Channels that the Flows would be checked against. We rejected it because a stored Channel disagrees with what runs as soon as someone edits a Flow, because it gave "Integration" a second meaning next to the one in code, REST and DIL, and because DIL and the runtime already express every hand-over as Steps, so nothing new has to be exported or transpiled.

## Consequences

- The canvas reads Channels from the Flows when it opens and writes Steps when it saves. One Save can change several Flows, so it is all or nothing.
- Every Flow belongs to exactly one Integration. The Integration itself stores only what no Flow can hold: its name and description, where each Flow sits on the canvas, and its Systems.
- The receiving Flow's Source sets the Channel kind, because a Flow has one Source (ADR 0001). Every Channel into a Flow has the same kind. On the canvas, changing the kind rewrites a single sender automatically; when multiple Flows send to the receiver or share its Topic, the canvas guides the user to the Flow editor so each sender is updated explicitly.
- Drawing a Channel from an open end, a starter Sink, an unchosen Sink, an existing fan-out Router, or an API Response writes the hand-over Step directly. Drawing from an already-configured Sink is refused with a prompt to open the Flow editor and add a Router or branch explicitly, rather than silently synthesizing a hidden `link` Router.
- A Camel route Flow is hand-written, so the canvas reads where it receives from and sends to but never rewrites it. It shows the Endpoint to use and flags a mismatch.
- An API is not drawn as one thing. Each Handler Flow is a Flow of the Integration, with its Operation as its Source (ADR 0003), so nothing can send to it.
- Storing Channels on the Integration later would add a second source of truth and a rule for keeping both in step, in both directions.

## Addendum: Flow roles are derived visual badges

A Flow's role in its Integration (Source, Action or Sink) is derived purely from its Channels and handler status (`roleOf` in the graph model) and shown as a visual badge on the canvas. Storing and validating picked roles in `IntegrationCanvasDTO` / the side panel was removed so there is no second concept competing with actual Flow Steps and Channels. The legacy `flow.type` column remains untouched in the database schema for backwards-compatible DIL import/export.
