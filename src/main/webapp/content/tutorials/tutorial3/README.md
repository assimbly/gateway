# Tutorial 1: Your first Integration

<!-- tutorial: {"id":"tutorial3","wiki":"tutorial6-your-first-integration","title":"Tutorial 1: Your first Integration","minutes":5,"track":"Get started"} -->

**What you'll learn**

- Create an Integration
- Add a Flow to it
- Send a message through it

**What you build**

The Integration _Invoice_. In Tutorials 1, 2 and 3 it grows into one process that takes in invoices, maps them to JSON and delivers them to another system:

**Invoices (API)** → **MapInvoice (Mapper)** → **SendInvoice (REST call)**

In this tutorial you build the first Flow: the API _Invoices_.

It takes about 5 minutes. You do not write code.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Step 1: Create the Integration

<!-- step: {"check":"integrationExists:Invoice"} -->

An Integration holds the Flows of one business process.

1. Go to **Integrations**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ /integrations -->
3. In **Name**, type `Invoice`. <!-- show: #field_name -->
4. Click **Save**.

The canvas of _Invoice_ opens. It is still empty.

> **What is an Integration?** A business process, such as _Invoice_ or _Order_. It has three levels: an Integration is made of Flows, and a Flow is made of Steps. You draw the Flows of an Integration on its canvas.

## Step 2: Add the API

<!-- step: {"check":"apiExists:Invoices"} -->

You add the first Flow. It is an API, so other systems can send invoices to it.

1. Click **Add the first Flow** in the middle of the canvas. <!-- show: [data-cy="canvas-add-first"] @ integration:Invoice -->
2. In **Name**, type `Invoices`. <!-- show: #add-flow-name -->
3. Under **Flow type**, choose **API**. <!-- show: [data-cy="add-flow-type-api"] -->
4. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->

The card _Invoices_ is on the canvas. Other systems can send invoices to `POST /invoices`.

> **What is a Source Flow?** Every Flow has a role in its Integration:
>
> - A **Source** Flow takes messages in from outside, here from the callers of an API.
> - An **Action** Flow receives from another Flow and sends to the next one.
> - A **Sink** Flow delivers the message to its final destination.
>
> The first Flow of an Integration is a Source Flow.

> **What did the Gateway create?** The API _Invoices_ with the address `/invoices`. To change it, click the card, then **⋮** (_More actions_) in the panel on the right, and choose **Open API Designer**.

## Step 3: Send an invoice

<!-- step: {"check":"flowCompleted:Invoices"} -->

You send one invoice into the Integration.

1. Click **Test** at the top of the canvas. <!-- show: [data-cy="mode-toggle"] @ integration:Invoice -->
2. In **Body**, paste this invoice: <!-- show: [data-cy="tester-message"] @ integration:Invoice:test -->

   ```xml
   <Invoice number="INV-1001">
     <Date>2026-12-15</Date>
     <Customer>
       <Name>Acme Corp</Name>
     </Customer>
     <Total>250.00</Total>
   </Invoice>
   ```

3. Click **Run**. <!-- show: [data-cy="tester-run"] @ integration:Invoice:test -->

**Run** starts the Flow first. The Tester shows **Passed**. **Out of Invoices** shows the invoice that you sent.

> **Why does it answer with the invoice?** _Invoices_ doesn't do anything with the invoice yet. It answers with the message as it came in. In Tutorial 2 you add a Flow that maps it to JSON.

## Summary

**Done!** You created an Integration, gave it an API and sent an invoice through it.

| What                   | Where                                | What it does                                               |
| ---------------------- | ------------------------------------ | ---------------------------------------------------------- |
| Integration _Invoice_  | **Integrations → Add**               | Holds the Flows of one business process, on its canvas.    |
| Source Flow _Invoices_ | **Add the first Flow**, type **API** | Takes invoices in through `POST /invoices`.                |
| **Test** and **Run**   | At the top of the canvas             | Sends a message into the Integration and shows the answer. |

**Clean up:** Nothing. Keep the Integration _Invoice_. Tutorial 2 builds on it.

**Next:** [Tutorial 2: Map the invoice](https://github.com/assimbly/gateway/wiki/tutorial6-map-the-invoice)
