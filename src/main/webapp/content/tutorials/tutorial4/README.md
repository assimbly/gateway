# Tutorial 4: Map the invoice

<!-- tutorial: {"id":"tutorial4","wiki":"tutorial6-map-the-invoice","title":"Tutorial 4: Map the invoice","minutes":10,"track":"Integrate systems"} -->

**What you'll learn**

- Add an Action Flow that receives from another Flow
- Map the fields of an XML invoice to JSON with the **Mapper**
- Test the mapping with a sample invoice

**What you build**

The Action Flow _MapInvoice_, after the API _Invoices_. Its mapping turns an invoice in XML into JSON:

**Invoices (API)** → **MapInvoice (Mapper)**

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- The Integration _Invoice_ from [Tutorial 3](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-integration).

## Step 1: Add the Mapper Flow

<!-- step: {"check":"flowStep:Invoices:flowlink"} -->

You add a Flow that receives every invoice from _Invoices_.

1. Go to **Integrations** and click **Invoice** on its tile. <!-- show: li[data-integration-name="Invoice"] [data-cy="integration-open"] @ /integrations -->
2. Click **+** at the right of the card _Invoices_. <!-- show: [aria-label="Add a Flow that receives from Invoices"] @ integration:Invoice -->
3. In **Name**, type `MapInvoice`. <!-- show: #add-flow-name -->
4. Under **Role**, leave **Action**.
5. Under **Flow type**, choose **Mapper**. <!-- show: [data-cy="add-flow-type-mapper"] -->
6. Under **Channel kind**, leave **Sync**.
7. Click **Add**. <!-- show: [data-cy="add-flow-submit"] -->
8. Click **Save** at the top of the canvas. <!-- show: [data-cy="canvas-save"] @ integration:Invoice -->

The card _MapInvoice_ is on the canvas, with a line from _Invoices_ to it. The line is a **Channel** of the kind **Sync**.

> **What is a Channel?** It carries messages from one Flow to the next. Its kind says how:
>
> - **Sync**: the sending Flow waits for the answer and carries on with it.
> - **Async**: the same, through a queue in memory.
> - **Queue** and **Topic**: through the broker. Tutorial 5 uses a Queue.
>
> _Invoices_ waits for the answer of _MapInvoice_, so the caller of the API gets the mapped invoice back.

> **Why does the card say Draft?** _MapInvoice_ has no mapping yet, and it doesn't send its result anywhere yet. You give it a mapping in this tutorial and a next Flow in Tutorial 5.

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
3. In the box, paste the invoice of Tutorial 3:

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

## Step 5: Test the mapping

You run the mapping on the sample invoice.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **Run Transform**.

**Transformed Output** shows the invoice as JSON:

```json
{ "invoiceNumber": "INV-1001", "customer": "Acme Corp", "amount": 250 }
```

> **Can I test another invoice?** Yes. Change the XML under **Input Payload** and click **Run Transform** again.

## Summary

**Done!** You added an Action Flow that maps every invoice to JSON.

| What                        | Where                               | What it does                                                         |
| --------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Action Flow _MapInvoice_    | **+** at the right of a card        | Receives from _Invoices_ and runs the mapping on every invoice.      |
| Channel **Sync**            | The line between two cards          | _Invoices_ waits for the answer of _MapInvoice_.                     |
| Mapping _MapInvoice Mapper_ | **Open mapper** in the Flow's panel | Says which field of the XML invoice goes to which field of the JSON. |
| **Test**                    | At the top of the Mapper            | Runs the mapping on a sample invoice.                                |

**Clean up:** Nothing. Keep the Integration _Invoice_. Tutorial 5 builds on it.

**Next:** [Tutorial 5: Deliver the invoice through a queue](https://github.com/assimbly/gateway/wiki/tutorial6-deliver-through-a-queue)
