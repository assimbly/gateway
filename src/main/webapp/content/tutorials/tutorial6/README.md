# Tutorial 6: Message Queueing

<!-- tutorial: {"id":"tutorial6","wiki":"tutorial6-message-queueing","title":"Tutorial 6: Message Queueing","minutes":15,"track":"Messaging","fixtures":{"TestFlow":"TestFlow.xml"}} -->

**What you'll learn**

- Send messages to a queue from a Flow
- Read them from the queue with another Flow
- See messages wait while no Flow reads them

**What you build**

Two Flows with a queue between them:

- _FileToQueue_ sends files to the queue _OrdersQueue_: **File** → **Artemis**
- _QueueToFile_ reads them from the queue and writes them as files: **Artemis** → **File**

It takes about 15 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- _TestFlow_ from [Tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow). Do you not have _TestFlow_? Click **Add TestFlow** in the Tutorials panel. Or import [TestFlow.xml](https://github.com/assimbly/documentation/blob/master/tutorials/v6/tutorial6/TestFlow.xml) on **Flows → Manage**.
- A running broker, such as the broker _default_. See [Tutorial 5](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker).

## Step 1: Clone TestFlow

<!-- step: {"check":"route:mode=clone"} -->

You make the first Flow, _FileToQueue_, from a copy of _TestFlow_.

1. Go to **Flows → Manage**.
2. In the row of _TestFlow_, click **⋮** (_More actions_). <!-- show: tr[data-flow-name="TestFlow"] [aria-label="More actions"] @ / -->
3. Choose **Clone**.
4. In _Flow name_, at the top left, type `FileToQueue`. <!-- show: #field_flowName -->
5. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
6. Change **Directory Name** to `@{messages}/orders`. <!-- show: [formcontrolname="uri"] -->

The Source of _FileToQueue_ now reads files from the `orders` folder.

> **Why another folder?** _TestFlow_ reads from the `in` folder. Two Flows cannot read from the same folder.

## Step 2: Send the files to a queue

You change the Sink. It no longer writes files. It sends each message to a queue.

1. Click the **Sink** on the canvas. <!-- show: .flow-step-sink -->
2. In **Component**, type `artemis`. <!-- show: [formcontrolname="componentType"] -->
3. Choose **Artemis**.
4. In **Destination Name**, type `OrdersQueue`. <!-- show: [formcontrolname="uri"] -->
5. Check that **Connection** says _Gateway broker_. <!-- show: [formcontrolname="connection"] -->

The Sink now sends its messages to the queue _OrdersQueue_.

> **Do I need to create the queue first?** No. The broker creates the queue the first time a Flow uses it.

> **What is the Connection for?** It tells the Artemis component which broker to use. The Gateway has a Connection to its built-in broker, with the name _Gateway broker_. When it is the only Connection, the Gateway chooses it for you.

## Step 3: Start the Flow and send three messages

<!-- step: {"check":"queueMessages:OrdersQueue"} -->

You start _FileToQueue_ and send three test messages through it.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **▶** (Start) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:FileToQueue:test -->
3. Under **In**, in **Body**, type `Order 1`. <!-- show: [data-cy="test-in"] @ flow:FileToQueue:test -->
4. Click **Test** in the Tester. <!-- show: [data-cy="test-run"] @ flow:FileToQueue:test -->
5. Change **Body** to `Order 2`.
6. Click **Test again**.
7. Change **Body** to `Order 3`.
8. Click **Test again**.
9. Click the **Visual flow** tab. <!-- show: [data-cy="test-view-flow"] @ flow:FileToQueue:test -->

The Sink shows a **3**. Three messages are now on the queue.

## Step 4: See the messages wait

<!-- step: {"check":"route:endpointName=OrdersQueue"} -->

No Flow reads from the queue yet. So the messages wait.

1. Go to **Broker → Queues & Topics**.
2. In the filter box, type `Orders`.
3. Click **OrdersQueue**. <!-- show: tr[data-endpoint-name="OrdersQueue"] td a @ /queue -->

_OrdersQueue_ has 3 messages and 0 consumers. A consumer is a receiver that reads from the queue. You see the three messages that wait.

![Three messages wait on the queue](05-messages-waiting.png)

> **How long do they wait?** Until a Flow reads them from the queue.

## Step 5: Build the Flow that reads from the queue

You make the second Flow, _QueueToFile_, from another copy of _TestFlow_.

1. Go to **Flows → Manage**.
2. In the row of _TestFlow_, click **⋮** (_More actions_). <!-- show: tr[data-flow-name="TestFlow"] [aria-label="More actions"] @ / -->
3. Choose **Clone**.
4. In _Flow name_, at the top left, type `QueueToFile`. <!-- show: #field_flowName -->
5. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
6. In **Component**, type `artemis`. <!-- show: [formcontrolname="componentType"] -->
7. Choose **Artemis**.
8. In **Destination Name**, type `OrdersQueue`. <!-- show: [formcontrolname="uri"] -->
9. Check that **Connection** says _Gateway broker_. <!-- show: [formcontrolname="connection"] -->

The Source now reads messages from _OrdersQueue_. The Sink still writes files to `@{messages}/out`, as in _TestFlow_.

![The Source takes messages off OrdersQueue](03-source-queue.png)

## Step 6: Start the Flow and see the queue empty

<!-- step: {"check":"flowCompleted:QueueToFile"} -->

You start _QueueToFile_. It reads the messages that wait on the queue.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **▶** (Start) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:QueueToFile:test -->
3. Go to **Broker → Queues & Topics**.

The Steps on the canvas show a **3**. _QueueToFile_ read the three waiting messages from the queue. The folder `@{messages}/out` now has three files, one for each order. On **Broker → Queues & Topics**, _OrdersQueue_ is empty and has 1 consumer: _QueueToFile_.

![The queue is empty](07-queue-empty.png)

> **Why use a queue?** The two Flows do not know each other. They only know the queue. So you can stop or change one Flow without changing the other. And when the receiver is stopped, the messages wait. They are not lost.

## Summary

**Done!** You connected two Flows with a queue.

| What                        | Where                                   | What it does                                                                                       |
| --------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Artemis** Sink            | _FileToQueue_                           | Sends every message to _OrdersQueue_.                                                              |
| **Artemis** Source          | _QueueToFile_                           | Reads every message from _OrdersQueue_.                                                            |
| Connection _Gateway broker_ | **Connection** field of an Artemis Step | Tells the Artemis component which broker to use. The Gateway comes with it. Every Flow can use it. |
| _OrdersQueue_               | **Broker → Queues & Topics**            | Keeps the messages until a Flow reads them.                                                        |

**Clean up:**

1. Go to **Flows → Manage**.
2. In the row of _FileToQueue_, click **■** (Stop). <!-- show: tr[data-flow-name="FileToQueue"] [aria-label="Stop"] @ / -->
3. In the row of _QueueToFile_, click **■** (Stop). <!-- show: tr[data-flow-name="QueueToFile"] [aria-label="Stop"] @ / -->

**Next:** [Tutorial 7: Create a simple route](https://github.com/assimbly/gateway/wiki/tutorial6-simple-route). Tutorials 7 to 9 are for readers who know Apache Camel, or who want to learn it.
