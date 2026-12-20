# Tutorial 5: Deliver the invoice through a queue

<!-- tutorial: {"id":"tutorial5","wiki":"tutorial6-deliver-through-a-queue","title":"Tutorial 5: Deliver the invoice through a queue","minutes":15,"track":"Integrate systems"} -->

**What you'll learn**

- Add a Sink Flow that calls a REST API
- Join two Flows with a Queue Channel
- Run the whole Integration, and see an invoice wait on the queue

**What you build**

The Sink Flow _SendInvoice_. It takes the mapped invoices off a queue and sends them to a REST API. With it, _Invoice_ is one Integration that you can call:

**Invoices (API)** → **MapInvoice (Mapper)** → _queue_ → **SendInvoice (REST call)**

It takes about 15 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- The Integration _Invoice_ from [Tutorial 4](https://github.com/assimbly/gateway/wiki/tutorial6-map-the-invoice).
- Internet access. _SendInvoice_ sends the invoices to [httpbin.org](https://httpbin.org/), a free service that answers with what it got. You do not need an account.
- A running broker, such as the broker _default_. [Advanced tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker) shows how to check it.

## Step 1: Add the Sink Flow

<!-- step: {"check":"flowStep:MapInvoice:queue"} -->

You add the last Flow of the Integration. A queue joins it to _MapInvoice_.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: [data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **+** at the right of the card _MapInvoice_. <!-- show: [aria-label="Add a Flow that receives from MapInvoice"] @ integration:Invoice -->
3. In **Name**, type `SendInvoice`. <!-- show: #add-flow-name -->
4. Under **Role**, choose **Sink**. <!-- show: [data-cy="add-flow-role-sink"] -->
5. Under **Flow type**, leave **Visual Flow**.
6. Under **Channel kind**, choose **Queue**. <!-- show: [data-cy="add-flow-kind-queue"] -->
7. Check that **Connection to a Broker** says _Gateway broker_.
8. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->
9. Click **Save** at the top of the canvas. <!-- show: [data-cy="canvas-save"] @ integration:Invoice -->

The card _SendInvoice_ is on the canvas, with a **Queue** line from _MapInvoice_ to it. _MapInvoice_ is no longer a Draft: it now sends every invoice to the queue.

> **Why a queue?** _MapInvoice_ puts each invoice on a queue on the broker, and _SendInvoice_ takes it off. When _SendInvoice_ is stopped, or the other system is down, the invoices wait on the queue. They are not lost.

> **What is the Connection for?** It tells the Flows which broker to use. The Gateway comes with a Connection to its built-in broker, with the name _Gateway broker_.

## Step 2: Send the invoice to the REST API

<!-- step: {"check":"flowStep:SendInvoice:httpbin.org"} -->

A new Visual Flow writes to the log. You change its Sink so it sends the invoice to the REST API.

1. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice -->
2. Click **Edit flow** in the panel on the right. <!-- show: aside[aria-label="Flow SendInvoice"] [data-cy="panel-open-editor"] @ integration:Invoice -->
3. Click the **Sink** on the canvas. <!-- show: .flow-step-sink @ flow:SendInvoice -->
4. In **Component**, type `http` and choose **HTTP**. <!-- show: [formcontrolname="componentType"] -->
5. In **Http Uri**, type `https://httpbin.org/post`. <!-- show: [formcontrolname="uri"] -->
6. Click **Save** next to the name of the Flow. <!-- show: [data-tour="flow-save"] @ flow:SendInvoice -->

The Sink of _SendInvoice_ now sends each invoice to `https://httpbin.org/post`.

> **Is it a GET or a POST?** A POST. The message has a body, the invoice, so the HTTP component sends it with a POST.

## Step 3: Start the Integration

<!-- step: {"check":"flowStatus:SendInvoice:started"} -->

You start all three Flows with one click.

1. Go to **Integrations**.
2. On the tile _Invoice_, click **▶** (Start). <!-- show: [data-integration-name="Invoice"] [aria-label="Start"] @ /integrations -->

The tile says **Running**: all three Flows run.

> **Was a Flow already running?** A running Flow keeps the design it had when it started. Start restarts every Flow that was saved after it started, such as _Invoices_ when it still ran from Tutorial 3, so all three Flows run the design that you see on the canvas.

## Step 4: Call the Integration

<!-- step: {"check":"flowCompleted:SendInvoice"} -->

You send an invoice to the API. It goes through all three Flows.

1. Go to **APIs** and click **Invoices**.
2. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ api:Invoices -->
3. In **Body**, type the invoice of Tutorial 3: <!-- show: #try-body @ api:Invoices:test -->

   ```xml
   <Invoice number="INV-1001">
     <Date>2026-12-15</Date>
     <Customer>
       <Name>Acme Corp</Name>
     </Customer>
     <Total>250.00</Total>
   </Invoice>
   ```

4. Click **Send**. <!-- show: [data-tour="api-try-send"] @ api:Invoices:test -->
5. Go to **Integrations**, click **Invoice** and click **Test** at the top of the canvas. <!-- show: [data-cy="mode-toggle"] @ integration:Invoice -->
6. Click the **Stats** tab. <!-- show: [data-cy="test-view-stats"] @ integration:Invoice:test -->

The answer of the API is the invoice as JSON:

```json
{ "invoiceNumber": "INV-1001", "customer": "Acme Corp", "amount": 250 }
```

On **Stats**, each of the three Flows has completed messages and no failed ones. _SendInvoice_ sent the invoice to httpbin.org.

> **Did you get _Unable to evaluate DataSonnet expression_?** Then the body was not an XML invoice, such as _Hello, Assimbly!_, the body that a Tester starts with. The mapping of _MapInvoice_ reads XML. Send the invoice above.

> **Why does the API answer before SendInvoice is done?** _Invoices_ waits for _MapInvoice_ (Sync), but _MapInvoice_ doesn't wait for _SendInvoice_: it puts the invoice on the queue and is done.

## Step 5: Let an invoice wait on the queue

<!-- step: {"check":"flowQueueMessages:SendInvoice"} -->

You stop _SendInvoice_, the way a system can go down, and send another invoice.

1. Click the **Tester** tab. <!-- show: [data-cy="test-view-tester"] @ integration:Invoice:test -->
2. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice:test -->
3. Click **■** (Stop) in the Tester on the right. <!-- show: [data-cy="integration-test-panel"] [data-tour="flow-status-controls"] @ integration:Invoice:test -->
4. Go to **APIs**, click **Invoices** and click **Test**. <!-- show: [data-cy="mode-toggle"] @ api:Invoices -->
5. In **Body**, type this invoice: <!-- show: #try-body @ api:Invoices:test -->

   ```xml
   <Invoice number="INV-1002">
     <Customer>
       <Name>Jane Doe</Name>
     </Customer>
     <Total>99.50</Total>
   </Invoice>
   ```

6. Click **Send**. <!-- show: [data-tour="api-try-send"] @ api:Invoices:test -->
7. Go to **Manage → Broker → Queues & Topics**.

The API still answers, with _INV-1002_ as JSON. On **Queues & Topics**, one queue has 1 message and 0 consumers. Its name is a number: the id of _SendInvoice_.

> **Why is the queue named with a number?** The Gateway names the queue of a Queue Channel after the Flow that receives from it, so two Integrations never share a queue by accident.

## Step 6: Deliver the waiting invoice

<!-- step: {"check":"flowStatus:SendInvoice:started"} -->

You start _SendInvoice_ again. It takes the waiting invoice off the queue.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: [data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **Test** at the top of the canvas. <!-- show: [data-cy="mode-toggle"] @ integration:Invoice -->
3. Click the card _SendInvoice_. <!-- show: [aria-label="Flow SendInvoice"] @ integration:Invoice:test -->
4. Click **▶** (Start) in the Tester on the right. <!-- show: [data-cy="integration-test-panel"] [data-tour="flow-status-controls"] @ integration:Invoice:test -->
5. Go to **Manage → Broker → Queues & Topics**.

The queue of _SendInvoice_ has 0 messages and 1 consumer: _SendInvoice_. It sent _INV-1002_ to httpbin.org.

## Summary

**Done!** _Invoice_ is one Integration: it takes invoices in, maps them and delivers them through a queue.

| What                    | Where                                       | What it does                                                     |
| ----------------------- | ------------------------------------------- | ---------------------------------------------------------------- |
| Sink Flow _SendInvoice_ | **+** at the right of a card, role **Sink** | Sends every invoice to the REST API with its **HTTP** Sink.      |
| Channel **Queue**       | The line between two cards                  | Keeps the invoices on the broker until _SendInvoice_ takes them. |
| Start and Stop          | The tile on **Integrations**, or the Tester | Starts or stops all Flows of the Integration, or one Flow.       |
| **Stats**               | A tab of the canvas in **Test**             | Shows the completed and failed messages of each Flow.            |

**Clean up:**

1. Go to **Integrations**.
2. On the tile _Invoice_, click **■** (Stop). <!-- show: [data-integration-name="Invoice"] [aria-label="Stop"] @ /integrations -->

If you do not stop the Integration, the API keeps taking invoices in.

**Next:** The Advanced tutorials, starting with [Advanced tutorial 1: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker). Advanced tutorials 2 to 4 are for readers who know Apache Camel, or who want to learn it.
