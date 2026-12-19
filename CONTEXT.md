# Assimbly Gateway

The Gateway is where users design, configure and run integration Flows. This glossary covers the vocabulary of designing Flows, APIs and Integrations.

## Flows

**Flow**:
A unit of integration logic: a tree of Steps joined by Links, starting at exactly one Source, with Flow-level settings such as error handling. Branches never merge and never loop back.
_Avoid_: Route (a Route is a separate thing: a hand-written Camel route a Step can refer to)

**Editor type**:
How a Flow is built, chosen when the Flow is created. One is generic: **Visual** (Steps on the canvas, no code). The others are a Flow built around one specialized part, which has its own editor a level below the Flow: **Mapper** (a Visual Flow that starts as Source → Mapper Step → Sink), **Script** (a Visual Flow that starts as Source → code Step → Sink, low code), **API** (a Handler Flow, designed as a Visual Flow) and **Camel route** (a single Step that runs a hand-written Route, code). A Camel route Flow is always a Standalone Flow. Every Flow has exactly one editor type, and it never changes. Stored as `editorType`, in DIL under the flow's options.
_Avoid_: Flow type (DIL's flow `type` is the Flow's role); calling a Route-type Flow "a Route"; calling an API, Mapper or Script a kind of Flow (each is a part of a Flow)

**Flow status**:
The runtime state of a Flow: Running, Paused, Stopped or Error (it couldn't start, or it stopped because of a failure). A Draft has no Flow status, because it can't run.
_Avoid_: Failed (that word counts failed messages), Active, Inactive

**Alert**:
An error a Flow reported while running. It stays until someone clears it, and clearing it clears it for everyone.

**Test message**:
A message a user composes by hand and sends to an endpoint, usually a Flow's Source, to try the Flow out.
_Avoid_: Send, message sender

**Draft**:
A Flow that has been saved but is not yet complete enough to run: a Step has no Component yet or is missing a required part of its path, or a Branch doesn't end in a Sink yet. Missing required Options don't make a Flow a Draft.

**Example Flow**:
A small, ready-made Visual Flow a new Flow can start from, such as "Folder to folder". It opens in the editor as a new, unsaved Flow with the paths only the user can know left empty, and becomes an ordinary Flow once it is saved.
_Avoid_: Template (fine in code)

**Variable**:
A named value, such as a host name or a folder, kept outside the Flows that use it. A Step refers to it as `@{key}` in its path or Options, and the Gateway puts in its value when the Flow is deployed.
_Avoid_: Environment variable (the name in code), placeholder

**Open end**:
A Source or Action that has no next Step yet. A new Flow is a single open end: its Source.

**Step**:
One node in a Flow that does a single job: receiving, transforming, routing or delivering a message.
_Avoid_: Node (fine in canvas code, but not in domain language), block (in DIL, a part of a Step)

**Link**:
A directed connection that carries messages from one Step to another.
_Avoid_: Arrow, edge, wire, connection (Connection is a separate thing: reusable endpoint configuration)

**Link end**:
One side of a Link as seen from a Step: outbound on the sending Step, inbound on the receiving Step.
_Avoid_: Port, bound

**Branch**:
One outbound Link of a Router, together with every Step downstream of it. Every Branch ends in a Sink.

**Default branch**:
The Branch a Router uses when no other Branch applies, or to carry on after its other Branches are done. A Recipient list Router has none.
_Avoid_: Otherwise, else

**Condition**:
An expression, with its language, on a Router's outbound Link that decides whether a message takes that Branch.
_Avoid_: Rule (in DIL, `rule` is the Branch's name, not its condition), when-clause

## Step types

**Source**:
A Step where messages enter the Flow. It has no inbound Link and one outbound Link. Every Flow has exactly one.

**Action**:
A Step that processes a message on its way through. It has one inbound Link and one outbound Link.

**Router**:
A Step that sends each message to one or more of its Branches. It has one inbound Link.

**Fixed-slot Router**:
A Router whose Branches are set by its kind, for example if, split, enrich or wiretap: one named Branch plus the Default branch.

**List Router**:
A Router with any number of equal Branches that the user adds, for example recipient or content.

**Sink**:
A Step where messages leave the Flow. It has one inbound Link and no outbound Link.

**Error Step**:
The Flow-level error handler. It is part of the Flow's settings, not a node joined by Links.
_Avoid_: Error node

## APIs

**API**:
A REST interface that Assimbly serves, made up of Operations under one base path, with a name and a version label. It is designed in Assimbly, and its OpenAPI document is produced from it. An imported OpenAPI document becomes an API once, and from then on the API is what gets edited.
_Avoid_: Service, REST route

**Operation**:
One HTTP method on one path template within an API, for example `GET /customers/{id}`, together with its parameters and request and response schemas. Every Operation is handled by exactly one Handler Flow. No two Operations anywhere share the same method and full path.
_Avoid_: Endpoint (that is a Step's `component:path?options`), Route, Resource

**Declared response**:
One answer an Operation promises in its contract: a status code with a description and, optionally, a media type and schema. It describes what a caller can expect; the Response Sink is what actually answers.
_Avoid_: Response (that is the Sink)

**Handler Flow**:
The Flow that handles one Operation. Its Source is that Operation, so a request to the Operation is a message entering the Flow. Calling an existing Flow or a database from an Operation is done with Steps in its Handler Flow. A Handler Flow is designed on the canvas, as a Visual Flow, and it lives and dies with its Operation. A Script has Handler Flows too: the Flows with a Step that uses it. Those are ordinary Flows, which stay when the Script goes.
_Avoid_: Operation flow, API flow

**Response**:
A Sink that ends a request to an Operation and gives the caller its status code, headers and body. In a Handler Flow, every Branch that ends the request ends in a Response. A failure no Step handles answers the caller with `500` instead.
_Avoid_: Reply (fine in code), return

**API status**:
A summary of the Flow statuses of an API's Handler Flows, such as "3 of 4 Operations running". An API has no status of its own: starting or stopping it starts or stops its Handler Flows.

**Call Flow**:
A Step that sends the message to another Flow. As an Action it waits for that Flow's answer and carries on with it; as a Sink it hands the message over and the Flow ends there.
_Avoid_: Flow link (it isn't a Link), subflow

## Scripts

**Script**:
A piece of code in one language, such as Groovy or XSLT, with a name. It is kept outside the Flows that use it and edited in the Script editor. Any number of Flows can use one Script; a Step uses exactly one.
_Avoid_: Script Flow (that is a Flow started from a Script), Script Step (the old Step type that held its own code)

**Code Step**:
An Action that runs a Script on the message. Its Component is the Script's language, so a Groovy Step runs a Groovy Script.
_Avoid_: Script Step

## Integrations

**Integration**:
A business process, such as "Order process" or "Invoice process": Flows joined by Channels, with the Systems at its edges, a name and a description. It is the highest of three levels: an Integration is made of Flows, and a Flow of Steps. Every Flow belongs to exactly one Integration. An Integration is one whole: each of its Flows is joined to the others by Channels, where the Handler Flows of one API count as joined. The Default Integration is the one exception.
_Avoid_: Process (an Integration describes one), Gateway (older screens call an Integration that)

**Default Integration**:
The Integration that holds the Standalone Flows. It is the Gateway's oldest Integration, the one a new Gateway starts with. Its Flows need not be joined, and it can't be deleted.
_Avoid_: Standalone Integration (it is an Integration like the others, with one rule less)

**Standalone Flow**:
A Flow of the Default Integration: one that is not part of a process. A Flow made on the Flows list is one, and so is every Camel route Flow.
_Avoid_: Loose Flow (that is a Flow of another Integration that is not joined to the rest yet)

**Flow role**:
The part a Flow plays in its Integration, chosen by the user and stored as the Flow's `type`, as a Step's type is its part in a Flow. A **Source Flow** takes messages in from outside Assimbly, a schedule or an API, never from another Flow. An **Action Flow** receives from and sends to other Flows, and stays inside Assimbly, though it may enrich the message from a System. A **Sink Flow** receives from another Flow and delivers to the final destination. A Flow without a stored role is shown with the role its Channels suggest.
_Avoid_: Flow type (the old name of the editor type)

**Gateway**:
One running Assimbly Gateway with all its Integrations. Its stage, such as Test or Production, holds for all of them.
_Avoid_: Integration (a Gateway has many)

**Channel**:
A directed connection that carries messages from one Flow to another. It is made of Steps: the sending Flow hands its messages over and the receiving Flow's Source takes them in, so the Integration draws a Channel and the Flows hold it. Every receiver of the same end of a Flow gets every message.
_Avoid_: Link (that joins two Steps inside a Flow), Flow link, block (in DIL, a part of a Step)

**Channel kind**:
How a Channel carries a message: Sync (in the same thread), Async (through an in-memory queue), Queue (through a queue on the Broker) or Topic (through a named topic on the Broker, which any number of Flows can listen to). The receiving Flow sets the kind, so every Channel into one Flow has the same kind.
_Avoid_: Transport (fine in code), direct, seda

**System**:
An application outside Assimbly that sends data to an Integration or receives data from it, such as a webshop or an ERP. It is defined once, can be joined to any Flow of any Integration, and does nothing at runtime: it documents the landscape.
_Avoid_: Application, Endpoint (what a Step talks to), Connection

**Integration status**:
A summary of the Flow statuses of an Integration's Flows, such as "3 of 5 running". An Integration has no status of its own: starting or stopping it starts or stops its Flows.

## Endpoints

**Endpoint**:
What a Step talks to, written as a Component, a path and Options (`component:path?options`). Every Endpoint is edited the same way, whatever its Component.
_Avoid_: URI (fine in code), Connection (reusable settings an Endpoint can use)

**Component**:
The kind of system an Endpoint talks to, such as File, SFTP, HTTP or Kafka. Components come from Apache Camel, and every Component it offers is available.
_Avoid_: Connector, scheme

**Option**:
One key–value setting on an Endpoint, such as `delay` = `5000`.
_Avoid_: Parameter, property

## Steps

**Catalog**:
The page Steps opens: a tile for every Component and Router kind a Step can be, with its Options and the Steps that use it.
_Avoid_: Knowledge base, Steps list (it lists Components; a Step is one use of a Component in a Flow)

**Step editor**:
One Step of a Flow filling the page, with the path to its Flow. It is the Flow editor showing a single Step, so its changes are saved with the Flow.
_Avoid_: Step page, full view
