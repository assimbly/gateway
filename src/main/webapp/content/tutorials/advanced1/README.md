# Advanced tutorial 1: Manage the broker

<!-- tutorial: {"id":"advanced1","wiki":"tutorial6-create-a-new-broker","title":"Advanced tutorial 1: Manage the broker","minutes":10,"track":"Advanced"} -->

**What you'll learn**

- Check, stop and start the built-in broker
- Create a queue
- Send a message to the queue and read it

**What you build**

A queue with the name _HelloQueue_, with one message on it.

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- Use a Gateway for testing, not one that handles real messages. In this tutorial you stop the broker for a short time.

## Step 1: Look at the broker

<!-- step: {"check":"route:/broker"} -->

A broker is a server that keeps messages until a receiver picks them up. The Gateway has a broker built in.

1. Go to **Manage → Broker**.
2. Look at the buttons under **Status**. They are green when the broker runs. <!-- show: [aria-label="Stop"] @ /broker -->
3. Click **Stats**. <!-- show: [aria-label="Stats"] @ /broker -->

You see the broker _default_. The Gateway created it when it first started. **Stats** shows its version, how long it has been running, and its connections.

![The default broker](01-broker-manage.png)

> **What is a broker?** A message server. You do not send a message straight to another system. You put it on the broker. The broker keeps it until a receiver picks it up. So the sender and the receiver do not need to be online at the same time.
>
> - A **queue** is a place with a name, where messages wait. One receiver picks up each message.
> - A **topic** is like a queue, but every receiver gets its own copy of each message.

> **What do Consumers and Messages count?** **Consumers** is the number of receivers that are connected, such as running Flows that read from a queue. **Messages** is the number of messages that wait, in all queues together.

## Step 2: Stop and start the broker

<!-- step: {"check":"brokerStatus:stopped"} -->

You stop the broker and start it again.

1. Click **Stop** (the square). <!-- show: [aria-label="Stop"] @ /broker -->
2. Click **Start** (the triangle). <!-- show: [aria-label="Start"] @ /broker -->

After a few seconds the buttons are green again.

> **What happens while the broker is stopped?** Nobody can send messages to it or read messages from it. Flows that use a queue fail until the broker runs again. Messages that were waiting are not lost. The broker keeps them on disk.

> **What does Restart do?** **Restart** (the round arrows) stops and starts the broker with one click. You need it after you change the configuration of the broker.

## Step 3: Look at the broker file

The broker file holds the configuration of the broker. In this step you only look at it.

1. Click **Edit** in the row of _default_. <!-- show: [aria-label="Edit"] @ /broker -->
2. Look at **Configuration type**. It says _File_, so the broker uses the file below it. <!-- show: #field_configuration_type -->
3. Click **Cancel**. <!-- show: #cancel-save -->

You are back on the **Broker** page. Nothing has changed.

![The broker file](03-broker-file.png)

> **What is in the broker file?**
>
> - **Autostart** _Yes_: the broker starts together with the Gateway.
> - **Type** `Artemis`. The other choice is `ActiveMQ`.
> - The file is `broker.xml`, in the folder `~/.assimbly/broker/`.
> - In the file, `<acceptors>` sets the ports that clients connect to, such as `61616`. `<addresses>` lists the queues that always exist.

> **How do I change the broker?** Change the file and click **Save**. Then click **Restart** on the **Broker** page.

## Step 4: Create a queue

<!-- step: {"check":"queueExists:HelloQueue"} -->

You create a queue with the name _HelloQueue_.

1. Go to **Manage → Broker → Queues & Topics**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ /queue -->
3. In **Name**, type `HelloQueue`. <!-- show: #field_name -->
4. Click **Save**. <!-- show: #save-entity -->

_HelloQueue_ is in the list, with 0 messages.

![The queues on the broker](05-endpoints.png)

> **Tip: add several queues at once** Type their names with commas between them, such as `HelloQueue,OrdersQueue,InvoicesQueue`.

## Step 5: Send a message

<!-- step: {"check":"queueMessages:HelloQueue"} -->

You send one test message to the queue.

1. In the row of _HelloQueue_, click **Send**. <!-- show: tr[data-endpoint-name="HelloQueue"] [aria-label="Send"] @ /queue -->
2. In **Body**, type `Hello, Assimbly!`. <!-- show: .body-codemirror -->
3. Click **Send** at the top right. <!-- show: [title="Send (Ctrl+Enter)"] -->

A notification says: _Message sent to queue HelloQueue_.

![Send a message](06-send-message.png)

## Step 6: Browse the message

<!-- step: {"check":"route:endpointName=HelloQueue"} -->

To browse a queue means to look at its messages. The messages stay on the queue.

1. Go to **Manage → Broker → Queues & Topics**.
2. Click **HelloQueue**. <!-- show: tr[data-endpoint-name="HelloQueue"] td a @ /queue -->

_HelloQueue_ has 1 message. You see your message, with its body and its headers on the right.

![Browse the message](07-browse-message.png)

> **Is the message gone from the queue now?** No. The message stays on the queue until a receiver picks it up. In [Tutorial 3](https://github.com/assimbly/gateway/wiki/tutorial6-deliver-through-a-queue) a Flow picks up the messages of a queue.

## Summary

**Done!** You managed the broker, created a queue and sent a message to it.

| What        | Where                                           | What it does                                                                       |
| ----------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Broker      | **Manage → Broker**                             | The message server. Start, stop, restart and check it here.                        |
| Broker file | **Edit** on the **Broker** page                 | The configuration of the broker (`broker.xml`). Restart the broker after a change. |
| Queue       | **Broker → Queues & Topics**                    | A place with a name, where messages wait. Add, browse, clear or delete it here.    |
| Send        | **Broker → Send**, or **Send** in a queue's row | Sends a test message to a queue or topic.                                          |
| Browse      | Click a queue on **Broker → Queues & Topics**   | Shows the waiting messages. They stay on the queue.                                |

**Clean up:** You can keep _HelloQueue_. If you want to remove it:

1. Go to **Manage → Broker → Queues & Topics**.
2. In the row of _HelloQueue_, click **⋮**.
3. Choose **Delete**. To keep the queue and remove only its messages, choose **Clear**.

**Next:** [Advanced tutorial 2: Create a simple route](https://github.com/assimbly/gateway/wiki/tutorial6-simple-route). Advanced tutorials 2 to 4 are for readers who know Apache Camel, or who want to learn it.
