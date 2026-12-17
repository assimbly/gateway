# Tutorial 3: Your first Integration

<!-- tutorial: {"id":"tutorial3","wiki":"tutorial6-your-first-integration","title":"Tutorial 3: Your first Integration","minutes":10,"track":"Integrate systems"} -->

**What you'll learn**

- Create an Integration and open its canvas
- Add an API as the Source Flow of the Integration
- Call the API with an invoice

**What you build**

The Integration _Invoice_. In Tutorials 3, 4 and 5 it grows into one process that takes in invoices, maps them to JSON and delivers them to another system:

**Invoices (API)** → **MapInvoice (Mapper)** → **SendInvoice (REST call)**

In this tutorial you build the first Flow: the API _Invoices_.

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Step 1: Create the Integration

<!-- step: {"check":"integrationExists:Invoice"} -->

An Integration holds the Flows of one business process.

1. Go to **Integrations**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ /integrations -->
3. In **Name**, type `Invoice`. <!-- show: #field_name -->
4. Click **Save**.

The Integration _Invoice_ is on the page, as a tile.

> **What is an Integration?** A business process, such as _Invoice_ or _Order_. It has three levels: an Integration is made of Flows, and a Flow is made of Steps. You draw the Flows of an Integration on its canvas.

## Step 2: Add the API

<!-- step: {"check":"apiExists:Invoices"} -->

You add the first Flow to the Integration. It is an API, so other systems can send invoices to it.

1. Click **Invoice** on its tile. <!-- show: li[data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **Add a Flow** in the middle of the canvas. <!-- show: [data-cy="canvas-add-first"] @ integration:Invoice -->
3. In **Name**, type `Invoices`. <!-- show: #add-flow-name -->
4. Under **Role**, leave **Source**.
5. Under **Flow type**, choose **API**. <!-- show: [data-cy="add-flow-type-api"] -->
6. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->

The card _Invoices_ is on the canvas. It is a **Source** Flow of the type **API**, and it serves `POST /invoices`.

> **What is a Source Flow?** Every Flow has a role in its Integration:
>
> - A **Source** Flow takes messages in from outside, here from the callers of an API.
> - An **Action** Flow receives from another Flow and sends to the next one.
> - A **Sink** Flow delivers the message to its final destination.

> **What did the Gateway create?** The API _Invoices_ with the base path `/invoices`, and one Operation, `POST /`. The card on the canvas is the Handler Flow of that Operation: the Flow that answers each request.

## Step 3: Call the API

<!-- step: {"check":"flowCompleted:Invoices"} -->

You send an invoice to the API from its Test panel.

1. Click the card _Invoices_. <!-- show: [aria-label="Flow Invoices"] @ integration:Invoice -->
2. In the panel on the right, click **⋮** (_More actions_). <!-- show: aside[aria-label="Flow Invoices"] [aria-label="More actions"] @ integration:Invoice -->
3. Choose **Open API Designer**.
4. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ api:Invoices -->
5. In **Body**, type this invoice: <!-- show: #try-body @ api:Invoices:test -->

   ```xml
   <Invoice number="INV-1001">
     <Date>2026-12-15</Date>
     <Customer>
       <Name>Acme Corp</Name>
     </Customer>
     <Total>250.00</Total>
   </Invoice>
   ```

6. Click **Send**. <!-- show: [data-tour="api-try-send"] @ api:Invoices:test -->

**Send** starts the Handler Flow first. The answer has status `200` and holds the invoice that you sent.

> **Why does it answer with the invoice?** The Handler Flow doesn't do anything with the invoice yet. It answers with the message as it came in. In Tutorial 4 you add a Flow that maps it to JSON.

## Summary

**Done!** You created an Integration and gave it an API as its Source Flow.

| What                   | Where                                      | What it does                                                             |
| ---------------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| Integration _Invoice_  | **Integrations → Add**                     | Holds the Flows of one business process, on its canvas.                  |
| Source Flow _Invoices_ | **Add a Flow** on the canvas, type **API** | Takes invoices in through `POST /invoices`.                              |
| API _Invoices_         | **Open API Designer** in the Flow's panel  | The API that the Gateway made for the Flow. Test it on its **Test** tab. |

**Clean up:** Keep the Integration _Invoice_. Tutorial 4 builds on it. Stop _Invoices_:

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: li[data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **Test** at the top of the canvas. <!-- show: [data-cy="mode-toggle"] @ integration:Invoice -->
3. Click the card _Invoices_. <!-- show: [aria-label="Flow Invoices"] @ integration:Invoice:test -->
4. Click **■** (Stop) in the Tester on the right. <!-- show: [data-cy="integration-test-panel"] [data-tour="flow-status-controls"] @ integration:Invoice:test -->

A running Flow keeps the design it had when it started. Tutorial 4 joins _Invoices_ to a new Flow, and Tutorial 5 starts it again with that design.

**Next:** [Tutorial 4: Map the invoice](https://github.com/assimbly/gateway/wiki/tutorial6-map-the-invoice)
