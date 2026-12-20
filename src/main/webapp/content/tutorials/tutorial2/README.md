# Debugging a Flow

<!-- tutorial: {"id":"tutorial2","wiki":"tutorial6-debugging-a-flow","title":"Debugging a Flow","minutes":8,"track":"Flows on their own","fixtures":{"TestFlow":"TestFlow.xml"}} -->

**What you'll learn**

- Find out why a Flow does not start
- Find out why a message fails

**What you build**

_DebugFlow_ is a copy of _TestFlow_ with a mistake in it. You use it to practise finding errors.

It takes about 8 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- _TestFlow_ from [Your first Flow](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow). Do you not have _TestFlow_? Click **Add TestFlow** in the Tutorials panel. Or import [TestFlow.xml](https://github.com/assimbly/documentation/blob/master/tutorials/v6/tutorial2/TestFlow.xml) on the **Flows** page.
- Your messages folder has no folder with the name `out2`.

## Step 1: Clone TestFlow

<!-- step: {"check":"route:mode=clone"} -->

You clone _TestFlow_. To clone a Flow means to make a copy of it.

1. Go to **Flows**.
2. Check that _TestFlow_ is running. If it is stopped, click **▶** (Start) on its tile. <!-- show: [data-flow-name="TestFlow"] [aria-label="Start"] @ /flow -->
3. On the tile _TestFlow_, click **⋮** (_More actions_). <!-- show: [data-flow-name="TestFlow"] [aria-label="More actions"] @ /flow -->
4. Choose **Clone**.

The editor opens with a copy of _TestFlow_. The copy has no name yet.

![Clone the TestFlow](01-clone-flow.png)

> **Why must TestFlow run?** You need it in step 3. There you see what happens when two Flows read from the same folder.

## Step 2: Make the Sink fail

You give the copy a name. Then you change the Sink, so that it cannot write files.

1. In _Flow name_, at the top left, type `DebugFlow`. <!-- show: #field_flowName -->
2. Click the **Sink** on the canvas. <!-- show: .flow-step-sink -->
3. Change **Directory Name** to `@{messages}/out2`. <!-- show: [formcontrolname="uri"] -->
4. Under **Options**, choose **Auto Create**. <!-- show: .option-row -->
5. Turn **Auto Create** **Off**.

The Sink now writes to the folder `out2`. That folder does not exist.

![Configure the Sink](02-configure-sink.png)

> **Why does this fail?** Normally the File component creates a folder that is missing. With **Auto Create** off, it cannot do that. So the Sink cannot write its files.

## Step 3: Find out why a Flow does not start

<!-- step: {"check":"flowAlerts:DebugFlow:Failed to start"} -->

You run _DebugFlow_. It does not start, and you look up the reason.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:DebugFlow:test -->
3. Click the red **Error** badge at the top of the editor. <!-- show: [data-tour="flow-error-badge"] @ flow:DebugFlow -->

_DebugFlow_ does not start. The _Alerts_ panel shows the alert **Failed to start**.

![Error on start](06-start-error.png)

> **Why does it not start?** _TestFlow_ already reads from the folder `@{messages}/in`. Only one Flow at a time can read from a folder. The error says this in technical words: _Multiple consumers for the same endpoint is not allowed_.

> **Did DebugFlow start?** Then _TestFlow_ is not running. Click **■** (Stop) in the **Test** panel. Go to **Flows** and start _TestFlow_. Then open _DebugFlow_ and do this step again.

## Step 4: Stop TestFlow

<!-- step: {"check":"flowStatus:TestFlow:stopped"} -->

_DebugFlow_ cannot start while _TestFlow_ reads from the same folder. You stop _TestFlow_ and open _DebugFlow_ again.

1. Go to **Flows**.
2. On the tile _TestFlow_, click **■** (Stop). <!-- show: [data-flow-name="TestFlow"] [aria-label="Stop"] @ /flow -->
3. Click _DebugFlow_ to open it. <!-- show: [data-flow-name="DebugFlow"] a @ /flow -->

_TestFlow_ is stopped. The editor shows _DebugFlow_.

## Step 5: Run DebugFlow and see the message fail

<!-- step: {"check":"flowFailed:DebugFlow"} -->

You send one test message. **Run** starts _DebugFlow_ first. The Sink cannot write the message, and you look up the error.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:DebugFlow -->
2. Under **In**, in **Body**, type `Hello, Assimbly!`. <!-- show: [data-cy="test-in"] @ flow:DebugFlow:test -->
3. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:DebugFlow:test -->
4. Click the red **Sink** on the canvas. <!-- show: .flow-step-sink @ flow:DebugFlow:test -->
5. Click the **Alerts** badge at the top of the editor. <!-- show: [data-tour="flow-alert-badge"] @ flow:DebugFlow -->

This time _DebugFlow_ starts. The Tester shows **Failed**, with the error under **Out**. The newest alert is at the top: `Cannot store file: ...messages\out2\...`. The Sink cannot write to the folder `out2`.

![The Flow fails](03-flow-failed.png)

![Alert details](04-alert-details.png)

> **Where else do I see failed messages?** On the **Stats** tab, under **Failed**.

> **How do I remove the alerts?** Click **Clear** in the _Alerts_ panel.

## Summary

**Done!** You know where to look when a Flow does not start or a message fails.

| Where            | What it tells you                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------ |
| **Error** badge  | The Flow, or one of its Steps, did not start. Click it to see why.                         |
| **Tester**       | Sends a test message through the running Flow. It shows the error of the Step that failed. |
| **Stats** tab    | How many messages went through the Flow, and how many failed.                              |
| **Alerts** badge | The errors of this Flow, newest first. They stay until you clear them.                     |

**Clean up:**

1. Click **■** (Stop) in the **Test** panel of _DebugFlow_. <!-- show: [data-tour="flow-status-controls"] @ flow:DebugFlow:test -->

**Next:** The Advanced tutorials, starting with [Advanced tutorial 1: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker). Advanced tutorials 2 to 4 are for readers who know Apache Camel, or who want to learn it.
