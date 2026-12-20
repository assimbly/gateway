# Tutorial 3: Deliver the invoice through a queue

<!-- tutorial: {"id":"tutorial5","wiki":"tutorial6-deliver-through-a-queue","title":"Tutorial 3: Deliver the invoice through a queue","minutes":10,"track":"Get started"} -->

**What you'll learn**

- Add a Flow that calls a REST API
- Join two Flows with a queue
- Run the whole Integration, and see an invoice wait on the queue

**What you build**

The Flow _SendInvoice_. It takes the mapped invoices off a queue and sends them to a REST API. With it, _Invoice_ is one Integration that you can call:

**Invoices (API)** → **MapInvoice (Mapper)** → _queue_ → **SendInvoice (REST call)**

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- The Integration _Invoice_ from [Tutorial 2](https://github.com/assimbly/gateway/wiki/tutorial6-map-the-invoice).
- Internet access. _SendInvoice_ sends the invoices to [httpbin.org](https://httpbin.org/), a free service that answers with what it got. You do not need an account.

## Step 1: Add the Sink Flow

<!-- step: {"check":"flowStep:MapInvoice:queue"} -->

You add the last Flow of the Integration. A queue joins it to _MapInvoice_.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: [data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **+** at the right of the card _MapInvoice_. <!-- show: [aria-label="Add a Flow that receives from MapInvoice"] @ integration:Invoice -->
3. In **Name**, type `SendInvoice`. <!-- show: #add-flow-name -->
4. Under **Role**, choose **Sink**. <!-- show: [data-cy="add-flow-role-sink"] -->
5. Under **Channel kind**, choose **Queue**. <!-- show: [data-cy="add-flow-kind-queue"] -->
6. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->
7. Click **Save** at the top of the canvas. <!-- show: [data-cy="canvas-save"] @ integration:Invoice -->

The card _SendInvoice_ is on the canvas, with a **Queue** line from _MapInvoice_ to it. The Sink **Log Data** of _MapInvoice_ is gone: it now sends every invoice to the queue.

> **Why a queue?** _MapInvoice_ puts each invoice on a queue, and _SendInvoice_ takes it off. When _SendInvoice_ is stopped, or the other system is down, the invoices wait on the queue. They are not lost.

> **Where is the queue?** On the broker that comes with the Gateway. The dialog chose the Connection to it, _Gateway broker_, under **Connection to a Broker**. [Advanced tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker) shows the broker and its queues.

## Step 2: Send the invoice to the REST API

<!-- step: {"check":"flowStep:SendInvoice:httpbin.org"} -->

A new Flow writes to the log. You change its Sink so it sends the invoice to the REST API.

1. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice -->
2. Click **Edit Flow** in the panel on the right. <!-- show: aside[aria-label="Flow SendInvoice"] [data-cy="panel-open-editor"] @ integration:Invoice -->
3. Click the **Sink** on the canvas. <!-- show: .flow-step-sink @ flow:SendInvoice -->
4. In **Component**, type `http` and choose **HTTP**. <!-- show: [formcontrolname="componentType"] -->
5. In **Http Uri**, type `https://httpbin.org/post`. <!-- show: [formcontrolname="uri"] -->
6. Click **Save** next to the name of the Flow. <!-- show: [data-tour="flow-save"] @ flow:SendInvoice -->

The Sink of _SendInvoice_ now sends each invoice to `https://httpbin.org/post`.

> **Is it a GET or a POST?** A POST. The message has a body, the invoice, so the HTTP component sends it with a POST.

## Step 3: Run the Integration

<!-- step: {"check":"flowCompleted:SendInvoice"} -->

You send an invoice into the Integration. It goes through all three Flows.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: [data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **Test** at the top of the canvas. <!-- show: [data-cy="mode-toggle"] @ integration:Invoice -->
3. In **Body**, paste the invoice: <!-- show: [data-cy="tester-message"] @ integration:Invoice:test -->

   ```xml
   <Invoice number="INV-1001">
     <Date>2026-12-15</Date>
     <Customer>
       <Name>Acme Corp</Name>
     </Customer>
     <Total>250.00</Total>
   </Invoice>
   ```

4. Click **Run**. <!-- show: [data-cy="tester-run"] @ integration:Invoice:test -->

**Run** starts all three Flows first. The Tester shows **Passed**. **Out of Invoices** shows the invoice as JSON. In the list below it, each of the three Flows has a completed message: _SendInvoice_ sent the invoice to httpbin.org.

> **Why is the answer there before SendInvoice is done?** _Invoices_ waits for _MapInvoice_, but _MapInvoice_ doesn't wait for _SendInvoice_: it puts the invoice on the queue and is done.

## Step 4: Let an invoice wait on the queue

<!-- step: {"check":"flowQueueMessages:SendInvoice"} -->

You stop _SendInvoice_, the way a system can go down, and send another invoice.

1. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice:test -->
2. Click **■** (Stop) in the Tester on the right. <!-- show: [data-cy="integration-test-panel"] [data-tour="flow-status-controls"] @ integration:Invoice:test -->
3. Click the card _Invoices_. <!-- show: [aria-label="Flow Invoices"] @ integration:Invoice:test -->
4. In **Body**, paste this invoice: <!-- show: [data-cy="test-in"] @ integration:Invoice:test -->

   ```xml
   <Invoice number="INV-1002">
     <Customer>
       <Name>Jane Doe</Name>
     </Customer>
     <Total>99.50</Total>
   </Invoice>
   ```

5. Click **Run again**. <!-- show: [data-cy="test-run"] @ integration:Invoice:test -->
6. Click **Integration** at the top of the Tester. <!-- show: [data-cy="test-level-integration"] @ integration:Invoice:test -->

The Integration still answers, with _INV-1002_ as JSON. In the list, _SendInvoice_ says **Stopped**. The invoice waits on the queue.

> **Where can I see the queue?** Click **Show all** at the bottom of the menu. Then go to **Manage → Broker → Queues & Topics**. One queue has 1 message. Its name is a number: the id of _SendInvoice_.

> **Why not Run for the Integration?** That **Run** starts every stopped Flow first, also _SendInvoice_. **Run again** in the Tester of one Flow starts only that Flow.

## Step 5: Deliver the waiting invoice

<!-- step: {"check":"flowStatus:SendInvoice:started"} -->

You start _SendInvoice_ again. It takes the waiting invoice off the queue.

1. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice:test -->
2. Click **▶** (Start) in the Tester on the right. <!-- show: [data-cy="integration-test-panel"] [data-tour="flow-status-controls"] @ integration:Invoice:test -->
3. Click **Integration** at the top of the Tester. <!-- show: [data-cy="test-level-integration"] @ integration:Invoice:test -->

_SendInvoice_ says **Running** and **Completed 1**: it took _INV-1002_ off the queue and sent it to httpbin.org.

## Summary

**Done!** _Invoice_ is one Integration: it takes invoices in, maps them and delivers them through a queue.

| What                 | Where                                       | What it does                                                    |
| -------------------- | ------------------------------------------- | --------------------------------------------------------------- |
| Flow _SendInvoice_   | **+** at the right of a card, role **Sink** | Sends every invoice to the REST API with its **HTTP** Sink.     |
| Channel **Queue**    | The line between two cards                  | Keeps the invoices on the queue until _SendInvoice_ takes them. |
| **Test** and **Run** | At the top of the canvas                    | Starts all Flows and sends an invoice through them.             |
| Start and Stop       | The Tester, after a click on a card         | Starts or stops one Flow.                                       |

**Clean up:**

1. Go to **Integrations**.
2. On the tile _Invoice_, click **■** (Stop). <!-- show: [data-integration-name="Invoice"] [aria-label="Stop"] @ /integrations -->

If you do not stop the Integration, the API keeps taking invoices in.

**Next:** [Quick start](https://github.com/assimbly/gateway/wiki/quick-start) shows a Flow on its own, outside an Integration. The Advanced tutorials start with [Advanced tutorial 1: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker).
