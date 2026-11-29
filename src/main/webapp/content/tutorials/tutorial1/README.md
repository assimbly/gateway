# Tutorial 1: Your first Flow

<!-- tutorial: {"id":"tutorial1","wiki":"tutorial6-your-first-flow","title":"Tutorial 1: Your first Flow","minutes":5,"track":"Get started"} -->

**What you'll learn**

- Build a Flow on the canvas
- Start the Flow and send a message to it
- See the message arrive

**What you build**

_TestFlow_ moves files from one folder to another folder: **File (Source)** → **File (Sink)**

It takes about 5 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- The Gateway is running and you are signed in. See the [Quick start](https://github.com/assimbly/gateway/wiki/quick-start).

## Step 1: Create TestFlow

You create a new Flow and give it a name.

1. Go to **Flows → Manage**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ / -->
3. Choose **Visual**. <!-- show: a.flow-type-choice -->
4. In _Flow name_, at the top left, type `TestFlow`. <!-- show: #field_flowName -->

The canvas shows two Steps: a **Source** and a **Sink**.

> **Why a Source and a Sink?** The Source receives messages. The Sink delivers them. Every Flow has at least these two Steps.

## Step 2: Set up the Source and the Sink

You tell the Source which folder to read from. Then you tell the Sink which folder to write to.

1. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
2. In **Component**, choose **File**. <!-- show: [formcontrolname="componentType"] -->
3. In **Directory Name**, type `@{messages}/in`. <!-- show: [formcontrolname="uri"] -->
4. Click the **Sink** on the canvas. <!-- show: .flow-step-sink -->
5. In **Component**, choose **File**. <!-- show: [formcontrolname="componentType"] -->
6. In **Directory Name**, type `@{messages}/out`. <!-- show: [formcontrolname="uri"] -->

The Source now reads files from the `in` folder. The Sink writes them to the `out` folder.

> **What is `@{messages}`?** A **Variable**. It points to the folder `messages` in your home folder. You find it under **Flows → Variables**. You do not need to create the folders. The File component creates them when the Flow starts.

## Step 3: Start and test the Flow

<!-- step: {"check":"flowCompleted:TestFlow"} -->

You start the Flow. Then you send one test message through it.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:TestFlow -->
2. Click **▶** (Start) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:TestFlow:test -->
3. Under **In**, in **Body**, type `Hello, Assimbly!`. <!-- show: [data-cy="test-in"] @ flow:TestFlow:test -->
4. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:TestFlow:test -->
5. Click the **Sink** on the canvas. <!-- show: .flow-step-sink @ flow:TestFlow:test -->

The Tester shows **Passed**, and the Sink shows a **1**. The Tester also shows what the Sink received, under **In**, and what it sent, under **Out**. Your message is now a file in the folder `@{messages}/out`.

> **When is the Flow saved?** When you click **Test** at the top of the editor. The Gateway saves the Flow and opens the **Test** panel next to the canvas.

## Summary

**Done!** You built your first Flow and tested it.

| What       | Where                                       | What it does                                                       |
| ---------- | ------------------------------------------- | ------------------------------------------------------------------ |
| **Source** | The first Step on the canvas                | Reads files from the `in` folder.                                  |
| **Sink**   | The last Step on the canvas                 | Writes each file to the `out` folder.                              |
| **Test**   | At the top of the editor                    | Saves the Flow. Here you start, stop and test it.                  |
| **Run**    | In the Tester, and at the top of the editor | Saves the Flow, starts it when needed, and sends the test message. |

**Clean up:** Nothing. Keep _TestFlow_ running. Tutorial 2 uses it.

**Next:** [Tutorial 2: Debugging a Flow](https://github.com/assimbly/gateway/wiki/tutorial6-debugging-a-flow)
