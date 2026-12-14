# A Channel is held by its Flows

An Integration is DIL's integration level: an Integration is made of Flows, and a Flow of Steps. Its canvas shows Flows joined by Channels, but a Channel is not stored on the Integration. It is the Steps in the two Flows: the sending Flow's hand-over (a Call Flow, queue or topic Sink) and the receiving Flow's Source. We first planned a new entity next to `Integration`, with its own members and stored Channels that the Flows would be checked against. We rejected it because a stored Channel disagrees with what runs as soon as someone edits a Flow, because it gave "Integration" a second meaning next to the one in code, REST and DIL, and because DIL and the runtime already express every hand-over as Steps, so nothing new has to be exported or transpiled.

## Consequences

- The canvas reads Channels from the Flows when it opens and writes Steps when it saves. One Save can change several Flows, so it is all or nothing.
- Every Flow belongs to exactly one Integration. The Integration itself stores only what no Flow can hold: its name and description, where each Flow sits on the canvas, and its Systems.
- The receiving Flow's Source sets the Channel kind, because a Flow has one Source (ADR 0001). Every Channel into a Flow has the same kind, and changing it rewrites the end of every sender.
- Drawing a second Channel from the same end of a Flow turns that end into a fan-out: every receiver gets every message. Choosing which message goes where is an integration pattern and stays inside a Flow.
- A Camel route Flow is hand-written, so the canvas reads where it receives from and sends to but never rewrites it. It shows the Endpoint to use and flags a mismatch.
- An API is not drawn as one thing. Each Handler Flow is a Flow of the Integration, with its Operation as its Source (ADR 0003), so nothing can send to it.
- Storing Channels on the Integration later would add a second source of truth and a rule for keeping both in step, in both directions.

## Addendum: a Flow's role is stored

A Flow's role in its Integration (Source, Action or Sink) was first read from the picture. It is now stored as the Flow's `type`, the same field DIL uses for a Step's part in a Flow, and the Flow's old type became its editor type, under the flow's options. The role is what the designer means the Flow to be, not what runs: it decides a new Flow's starting Steps and where the canvas offers to add the next Flow, while the Channels are still read from the Steps. So it does not bring back a second source of truth for what runs, and a Flow whose Steps no longer match its role is shown as it is, not rewritten.
