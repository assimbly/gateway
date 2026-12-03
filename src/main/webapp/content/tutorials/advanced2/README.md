# Advanced tutorial 2: A route with queues and a split

<!-- tutorial: {"id":"advanced2","wiki":"tutorial6-routes-with-split","title":"Advanced tutorial 2: A route with queues and a split","minutes":15,"track":"Advanced"} -->

**What you'll learn**

- Put three routes in one Flow
- Read from a queue and send to a queue in a route
- Split one message into several messages

**What you build**

The Flow _SplitNames_ reads a list of names from a queue. It splits the list into one message for each name. Then it sends each name to another queue. The Flow has three routes:

- **InboundXML:** queue _NamesIn_ → `direct:split`
- **SplitXML:** `direct:split` → one message for each `<name>` → `direct:outbound`
- **OutboundXML:** `direct:outbound` → queue _NamesOut_

> **What is `direct:`?** An endpoint that connects routes inside the same Gateway. One route sends a message to it, and another route reads from it.

> **Why three routes and not one?** Each route stays small. And you can use a route, such as _SplitXML_, from other routes too.

It takes about 15 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- [Advanced tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-simple-route). It shows how the route editor works.
- The built-in broker is running. Its Connection has the name _Gateway broker_.

## Step 1: Create the Flow

<!-- step: {"check":"route:editor=route"} -->

You create a Camel route Flow and give the Flow and its first route a name.

1. Go to **Flows**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ / -->
3. Choose **Camel route**. <!-- show: a.flow-type-choice[href*="editor=route"] -->
4. In _Flow name_, at the top left, type `SplitNames`. <!-- show: #field_flowName -->
5. In **Route name**, type `InboundXML`. <!-- show: [formcontrolname="routeName"] -->

The route editor shows one route, with the name _InboundXML_.

## Step 2: Write the inbound route

The first route reads each message from the queue _NamesIn_. It passes the message on to `direct:split`.

1. In the **Camel route** field, replace the example with this route: <!-- show: [data-tour="route-content"] -->

   ```xml
   <route>
       <from uri="sjms:NamesIn"/>
       <log message="Received a list of names"/>
       <to uri="direct:split"/>
   </route>
   ```

2. Click **+ Connection** under the route. <!-- show: [data-tour="step-add-connection"] -->
3. In **Connection**, choose _Gateway broker_. <!-- show: [formcontrolname="connection"] -->

The route now has a Connection to the broker.

![The inbound route](02-inbound-route.png)

> **Which endpoints use the Connection?** The JMS endpoints of the route: `sjms:`, `sjms2:`, `jms:` and `activemq:`. Does an endpoint need another Connection? Then name it in the URI, with `connectionFactory=#<id>`. The **Edit connection** icon above the **Connection** field shows the id of a Connection.

## Step 3: Write the split route

The second route splits the list into one message for each name.

1. Click **Add route** under _InboundXML_. <!-- show: [data-tour="step-add"] -->
2. In **Route name** of the new route, type `SplitXML`.
3. In its **Camel route** field, paste this route:

   ```xml
   <route>
       <from uri="direct:split"/>
       <split>
           <xpath>//names/name</xpath>
           <to uri="direct:outbound"/>
       </split>
   </route>
   ```

The Flow now has two routes.

> **How does the split work?** The [XPath](https://camel.apache.org/components/latest/languages/xpath-language.html) expression `//names/name` finds every `<name>` element in the message. Each element becomes a message of its own. That message goes to `direct:outbound`.

## Step 4: Write the outbound route

<!-- step: {"check":"flowStatus:SplitNames:started"} -->

The third route sends each name to the queue _NamesOut_. Then you run the Flow with an empty list of names.

1. Click **Add route** under _SplitXML_.
2. In **Route name** of the new route, type `OutboundXML`.
3. In its **Camel route** field, paste this route:

   ```xml
   <route>
       <from uri="direct:outbound"/>
       <log message="Sending one name"/>
       <to uri="sjms:NamesOut"/>
   </route>
   ```

4. Click **+ Connection** under _OutboundXML_.
5. In **Connection**, choose _Gateway broker_.
6. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
7. Under **In**, in **Body**, type `<names/>`. <!-- show: [data-cy="test-in"] @ flow:SplitNames:test -->
8. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:SplitNames:test -->

The Flow has three routes, and it is running. The Tester shows **Passed**. The test message is a list without names, so no name goes to _NamesOut_ yet.

![The split and outbound routes](03-split-outbound.png)

> **Do I need to create the queues?** No. The broker creates _NamesIn_ and _NamesOut_ the first time a route uses them.

## Step 5: Send a list of names

<!-- step: {"check":"queueMessages:NamesOut"} -->

You send one message with three names to the queue _NamesIn_.

1. Go to **Broker → Queues & Topics**.
2. In the row of _NamesIn_, click **Send**. <!-- show: tr[data-endpoint-name="NamesIn"] [aria-label="Send"] @ /queue -->
3. In **Body**, paste this XML: <!-- show: .body-codemirror -->

   ```xml
   <names>
       <name>
          <firstname>John</firstname>
          <lastname>Doe</lastname>
       </name>
       <name>
          <firstname>Michael</firstname>
          <lastname>Kay</lastname>
       </name>
       <name>
          <firstname>Jane</firstname>
          <lastname>Smith</lastname>
       </name>
   </names>
   ```

4. Click **Send** at the top right. <!-- show: [title="Send (Ctrl+Enter)"] -->

A notification says: _Message sent to queue NamesIn_.

![Send the list of names](04-send-names.png)

> **Tip: is NamesIn not in the list?** The filter box keeps the text that you typed before, such as `Orders` from Tutorial 7. Click **×** to clear it.

## Step 6: See the result

<!-- step: {"check":"route:endpointName=NamesOut"} -->

You look at the two queues to see what the Flow did.

1. Go to **Broker → Queues & Topics**.
2. In the filter box, type `Names`.
3. Click **NamesOut**. <!-- show: tr[data-endpoint-name="NamesOut"] td a @ /queue -->

Your message is gone from _NamesIn_. _NamesOut_ has 3 new messages, one for each name. Each message holds one `<name>`.

![One message in, three messages out](05-queues.png)

![The split messages](06-browse-names.png)

## Summary

**Done!** You built a Flow with three routes, two queues and a split.

| Route         | Reads from        | Does                     | Writes to                        |
| ------------- | ----------------- | ------------------------ | -------------------------------- |
| _InboundXML_  | queue _NamesIn_   | Logs a line              | `direct:split`                   |
| _SplitXML_    | `direct:split`    | Splits on `//names/name` | `direct:outbound`, once per name |
| _OutboundXML_ | `direct:outbound` | Logs a line              | queue _NamesOut_                 |

**Clean up:**

1. Go to **Flows**.
2. In the row of _SplitNames_, click **■** (Stop). <!-- show: tr[data-flow-name="SplitNames"] [aria-label="Stop"] @ / -->
3. Go to **Broker → Queues & Topics**.
4. In the row of _NamesOut_, click **⋮**.
5. Choose **Clear**. This removes the test messages.

**Next:** [Advanced tutorial 3: Running scripts](https://github.com/assimbly/gateway/wiki/tutorial6-running-scripts)
