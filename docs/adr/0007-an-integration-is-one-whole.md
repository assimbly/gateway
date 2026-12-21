# An Integration is one whole

An Integration is Flows joined by Channels: from any of its Flows every other can be reached along Channels, in either direction. Flows that are not part of a process are Standalone Flows, and they live in the Default Integration, the Gateway's oldest one, which is the only Integration without this rule. Until now any Flow could be put in any Integration, so an Integration was a folder as much as a process. We changed it after a review of the Integrations pages, because a folder of unrelated Flows makes "start this Integration" and "what does this process do" questions without an answer, and because users read the canvas as one process anyway.

## What counts as joined

- A Channel between two Flows of the Integration, of any kind and in either direction.
- The Handler Flows of one API count as joined to each other. Nothing can send to a Handler Flow (ADR 0003), so Channels alone could never hold an API with several Operations together.
- A Channel to a Flow of another Integration does not join two Flows of this one, and neither does a line to a System.
- An Integration without Flows, or with one, is one whole.

## Consequences

- **Shown as non-blocking warnings, never refused.** An Integration with loose Flows (or an unfed Flow, or a Camel route Flow) shows a clear warning on its canvas and tile so the user sees what is disconnected, while still allowing incremental Save, Move, and Import.
- **The Default Integration is the oldest Integration**, as the Gateway settings already take theirs from it. It is not stored as a flag: it can't be deleted, so which one it is never changes, and it shows no connectivity warnings.
- **A Camel route Flow** can live in any Integration and its Channels are read from its XML without rewriting the route (ADR 0006).
- **A Flow made on the Flows list starts in the Default Integration.** A Flow for a process can also be added directly on that Integration's canvas, where it gets its Channel.
- Starting or stopping an Integration runs on the backend (`POST /api/integrations/{id}/{action}`) in receiver-first order (stopped in reverse), and connectivity warnings do not block it.
- Nothing is stored for this rule and DIL does not change: whether an Integration is one whole is read from its Flows each time.
