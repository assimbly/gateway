# Tutorial 7: Create a simple route

<!-- tutorial: {"id":"tutorial7","wiki":"tutorial6-simple-route","title":"Tutorial 7: Create a simple route","minutes":10,"track":"For Camel developers"} -->

**What you'll learn**

- Write a Camel route in XML
- Run the route as a Flow
- Find its message in the log

**What you build**

The Gateway runs every Flow as an [Apache Camel](https://camel.apache.org/) route. You can also write a route yourself. In this tutorial you write this route:

```xml
<route>
    <from uri="file:@{messages}/route"/>
    <log message="Received: ${body}"/>
    <to uri="file:@{messages}/out"/>
</route>
```

It moves files from the `route` folder to the `out` folder. It writes the content of each file to the log.

> **What does each line do?**
>
> - `<from>` reads files from the `route` folder, like a Source.
> - `<log>` writes a line to the log. The content of the message replaces `${body}`.
> - `<to>` writes the file to the `out` folder, like a Sink.
>
> `@{messages}` is the Variable for your messages folder. You find it under **Flows → Variables**.

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- It helps when you know Camel, but you do not need to. The page [Camel routes](https://camel.apache.org/manual/routes.html) is a good start.

## Step 1: Create a Camel route Flow

<!-- step: {"check":"route:editor=route"} -->

You create a Flow of the type **Camel route**.

1. Go to **Flows → Manage**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ / -->
3. Choose **Camel route**. <!-- show: a.flow-type-choice[href*="editor=route"] -->

The route editor opens. It has a field where you write the route. The field already holds a small example route.

![Add a Camel route Flow](01-add-flow.png)

## Step 2: Write the route

You give the Flow and the route a name. Then you replace the example with your own route.

1. In _Flow name_, at the top left, type `SimpleRoute`. <!-- show: #field_flowName -->
2. In **Route name**, type `MoveFiles`. <!-- show: [formcontrolname="routeName"] -->
3. In the **Camel route** field, replace the example with this route: <!-- show: [data-tour="route-content"] -->

   ```xml
   <route>
       <from uri="file:@{messages}/route"/>
       <log message="Received: ${body}"/>
       <to uri="file:@{messages}/out"/>
   </route>
   ```

The field now holds your route.

![The route](02-route.png)

## Step 3: Run the route and send it a message

<!-- step: {"check":"flowCompleted:SimpleRoute"} -->

You start the Flow. Then you send one test message through the route.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:SimpleRoute -->
2. Click **▶** (Start) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:SimpleRoute:test -->
3. Under **In**, in **Body**, type `Hello, Assimbly!`. <!-- show: [data-cy="test-in"] @ flow:SimpleRoute:test -->
4. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:SimpleRoute:test -->

The Tester shows **Passed** under **Out**. Your message is now a file in the folder `@{messages}/out`.

![The route is running](03-route-running.png)

> **When is the Flow saved?** When you click **Test** at the top of the editor. The Gateway saves the Flow and opens the **Test** panel next to the routes.

## Step 4: Find the log message

<!-- step: {"check":"flowLog:SimpleRoute:Received"} -->

Your route has a `<log>` line. You look for what it wrote.

1. Click the **Log** tab. <!-- show: [data-cy="test-view-log"] @ flow:SimpleRoute:test -->
2. In the filter box, type `Received`. <!-- show: #flowLogSearchText -->

The log shows the line `Received: Hello, Assimbly!`. The `<log>` line of your route wrote it.

> **Tip: see the route as Camel runs it** Click the **Camel route** tab. It shows the route that the Gateway built, with the real folder in place of `@{messages}`.

## Summary

**Done!** You wrote your first Camel route and ran it.

| What             | Where                                       | What it does                                                       |
| ---------------- | ------------------------------------------- | ------------------------------------------------------------------ |
| Camel route Flow | **Flows → Manage → Add → Camel route**      | A Flow that you write as a Camel route in XML.                     |
| **Test**         | At the top of the editor                    | Saves the Flow. Here you start, stop and test it.                  |
| **Run**          | In the Tester, and at the top of the editor | Saves the Flow, starts it when needed, and sends the test message. |
| **Log** tab      | In **Test**                                 | Shows what the `<log>` lines of your route wrote.                  |

**Clean up:**

1. Click the **Routes** tab.
2. Click **■** (Stop) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:SimpleRoute:test -->

**Next:** [Tutorial 8: A route with queues and a split](https://github.com/assimbly/gateway/wiki/tutorial6-routes-with-split)
