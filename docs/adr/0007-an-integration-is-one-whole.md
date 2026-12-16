# An Integration is one whole

An Integration is Flows joined by Channels: from any of its Flows every other can be reached along Channels, in either direction. Flows that are not part of a process are Standalone Flows, and they live in the Default Integration, the Gateway's oldest one, which is the only Integration without this rule. Until now any Flow could be put in any Integration, so an Integration was a folder as much as a process. We changed it after a review of the Integrations pages, because a folder of unrelated Flows makes "start this Integration" and "what does this process do" questions without an answer, and because users read the canvas as one process anyway.

## What counts as joined

- A Channel between two Flows of the Integration, of any kind and in either direction.
- The Handler Flows of one API count as joined to each other. Nothing can send to a Handler Flow (ADR 0003), so Channels alone could never hold an API with several Operations together.
- A Channel to a Flow of another Integration does not join two Flows of this one, and neither does a line to a System.
- An Integration without Flows, or with one, is one whole.

## Consequences

- **The canvas Save refuses** an Integration that is not one whole, in the UI and on the server, and names the Flows that are not joined. So the server reads Channels from Steps too, for this check only; until now only the frontend did (ADR 0006).
- **Elsewhere it is shown, not refused.** A Flow editor save, a Flow moved in from the Flows list or an import can leave an Integration with a Flow that is not joined. Refusing there would make every one of those paths read all Flows of the Integration. The Integration then shows "Not connected" on its tile and canvas until the Flow is joined or moved to the Default Integration.
- **The Default Integration is the oldest Integration**, as the Gateway settings already take theirs from it. It is not stored as a flag: it can't be deleted, so which one it is never changes.
- **A Camel route Flow is always a Standalone Flow.** The canvas reads a route but never rewrites it (ADR 0006), so it can't keep a route joined. One that already sits in another Integration keeps running and is flagged until it is moved.
- **A Flow made on the Flows list is a Standalone Flow.** A Flow for a process is added on that Integration's canvas, where it gets its Channel.
- Starting or stopping an Integration now acts on one process. It is still done Flow by Flow, receivers first (the spec's start order), and "Not connected" does not block it.
- Nothing is stored for this rule and DIL does not change: whether an Integration is one whole is read from its Flows each time.
