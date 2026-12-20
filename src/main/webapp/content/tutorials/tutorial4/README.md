# Tutorial 2: Map the invoice

<!-- tutorial: {"id":"tutorial4","wiki":"tutorial6-map-the-invoice","title":"Tutorial 2: Map the invoice","minutes":10,"track":"Get started"} -->

**What you'll learn**

- Add a Flow that receives from another Flow
- Map the fields of an XML invoice to JSON with the **Mapper**
- Send an invoice through both Flows

**What you build**

The Flow _MapInvoice_, after the API _Invoices_. Its mapping turns an invoice in XML into JSON:

**Invoices (API)** → **MapInvoice (Mapper)**

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- The Integration _Invoice_ from [Tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-integration).

## Step 1: Add the Mapper Flow

<!-- step: {"check":"flowStep:Invoices:flowlink"} -->

You add a Flow that receives every invoice from _Invoices_.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: [data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **+** at the right of the card _Invoices_. <!-- show: [aria-label="Add a Flow that receives from Invoices"] @ integration:Invoice -->
3. In **Name**, type `MapInvoice`. Type it exactly: Tutorial 3 finds the Flow by this name. <!-- show: #add-flow-name -->
4. Under **Flow type**, choose **Mapper**. <!-- show: [data-cy="add-flow-type-mapper"] -->
5. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->
6. Click **Save** at the top of the canvas. <!-- show: [data-cy="canvas-save"] @ integration:Invoice -->

The card _MapInvoice_ is on the canvas, with a line from _Invoices_ to it. The line is a **Channel**.

> **What is a Channel?** It carries messages from one Flow to the next. Its kind says how:
>
> - **Sync**: the sending Flow waits for the answer and carries on with it. The dialog chose this kind.
> - **Async**: the same, through a queue in memory.
> - **Queue** and **Topic**: through the broker. Tutorial 3 uses a Queue.
>
> _Invoices_ waits for the answer of _MapInvoice_, so the caller of the API gets the mapped invoice back.

> **Why does the card say Draft?** _MapInvoice_ has no mapping yet. You give it one in Step 2. Until Tutorial 3 adds a next Flow, its Sink **Log Data** writes each mapped invoice to the log, and the API answers with the JSON.

## Step 2: Open the mapping

<!-- step: {"check":"mappingExists:MapInvoice Mapper"} -->

1. Click the card _MapInvoice_. <!-- show: [aria-label="Flow MapInvoice"] @ integration:Invoice -->
2. In the panel on the right, click **⋮** (_More actions_). <!-- show: aside[aria-label="Flow MapInvoice"] [aria-label="More actions"] @ integration:Invoice -->
3. Choose **Open mapper**.

The Gateway creates the mapping _MapInvoice Mapper_ and opens it. It is still empty.

> **What is a mapping?** A mapping says which field of a message goes to which field of a new message. The Gateway turns it into a [DataSonnet](https://datasonnet.github.io/datasonnet-mapper/) script. A mapping works with JSON, XML, CSV and YAML.

## Step 3: Load a sample invoice and the JSON

You show the Mapper what comes in and what must come out.

1. Click **Load Schema** above **Source**, on the left. <!-- show: [data-cy="mapper-canvas-host"] -->
2. In **MIME Type**, choose **XML (application/xml)**.
3. In the box, paste the invoice of Tutorial 1:

   ```xml
   <Invoice number="INV-1001">
     <Date>2026-12-15</Date>
     <Customer>
       <Name>Acme Corp</Name>
     </Customer>
     <Total>250.00</Total>
   </Invoice>
   ```

4. Click **Apply Schema**.
5. Click **Load Schema** above **Target**, on the right.
6. Leave **MIME Type** on **JSON (application/json)**, and paste this JSON:

   ```json
   { "invoiceNumber": "INV-1001", "customer": "Acme Corp", "amount": 250.0 }
   ```

7. Click **Apply Schema**.

**Source** shows the fields of the invoice. **Target** shows `invoiceNumber`, `customer` and `amount`.

## Step 4: Draw the lines

You drag each field of the invoice to the field of the JSON that gets its value.

1. Drag **@number** on the left to **invoiceNumber** on the right. <!-- show: [data-cy="mapper-canvas-host"] -->
2. Drag **Name** (under **Customer**) to **customer**.
3. Drag **Total** to **amount**.
4. Click **Save** (the disk) next to the name. <!-- show: [data-cy="mapper-save"] -->

The canvas shows three lines:

| Source (XML)            | Target (JSON)   |
| ----------------------- | --------------- |
| `Invoice/@number`       | `invoiceNumber` |
| `Invoice/Customer/Name` | `customer`      |
| `Invoice/Total`         | `amount`        |

> **How do I remove a line?** Click the field on the right, then **Clear Mapping** under **Output**.

## Step 5: Send an invoice through both Flows

<!-- step: {"check":"flowCompleted:MapInvoice"} -->

You send the invoice into the Integration again. This time it comes back as JSON.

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

The Tester shows **Passed**. **Out of Invoices** shows the invoice as JSON:

```json
{ "invoiceNumber": "INV-1001", "customer": "Acme Corp", "amount": 250 }
```

Below it, _Invoices_ and _MapInvoice_ each have a completed message.

> **Did you get _Unable to evaluate DataSonnet expression_?** Then the body was not an XML invoice. The mapping of _MapInvoice_ reads XML. Paste the invoice above.

> **Can I test the mapping on its own?** Yes. Open the mapping, click **Test** at the top of the editor and click **Run Transform**.

## Summary

**Done!** You added a Flow that maps every invoice to JSON.

| What                        | Where                               | What it does                                                         |
| --------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Flow _MapInvoice_           | **+** at the right of a card        | Receives from _Invoices_ and runs the mapping on every invoice.      |
| Channel                     | The line between two cards          | _Invoices_ waits for the answer of _MapInvoice_.                     |
| Mapping _MapInvoice Mapper_ | **Open mapper** in the Flow's panel | Says which field of the XML invoice goes to which field of the JSON. |
| **Test** and **Run**        | At the top of the canvas            | Sends an invoice through both Flows and shows the answer.            |

**Clean up:** Nothing. Keep the Integration _Invoice_. Tutorial 3 builds on it.

**Next:** [Tutorial 3: Deliver the invoice through a queue](https://github.com/assimbly/gateway/wiki/tutorial6-deliver-through-a-queue)
