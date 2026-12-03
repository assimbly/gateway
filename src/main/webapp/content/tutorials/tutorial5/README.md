# Tutorial 5: Mapping data

<!-- tutorial: {"id":"tutorial5","wiki":"tutorial6-mapping-data","title":"Tutorial 5: Mapping data","minutes":10,"track":"Connect systems","fixtures":{"TestFlow":"TestFlow.xml"}} -->

**What you'll learn**

- Map the fields of an XML message to JSON with the **Mapper**
- Test the mapping with a sample message
- Use the mapping in a Flow

**What you build**

- The mapping _OrderToJson_. It turns an order in XML into JSON.
- The Flow _OrderFlow_. It reads XML orders from files, maps them to JSON and writes the result to files: **File (Source)** → **Mapper (Action)** → **File (Sink)**

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- _TestFlow_ from [Tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow). Do you not have _TestFlow_? Click **Add TestFlow** in the Tutorials panel. Or import [TestFlow.xml](https://github.com/assimbly/documentation/blob/master/tutorials/v6/tutorial5/TestFlow.xml) on the **Flows** page.

## Step 1: Create a mapping

<!-- step: {"check":"mappingExists:OrderToJson"} -->

A new mapping starts with an example: an order in XML, mapped to JSON. You use this example as it is.

1. Go to **Mapper**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ /mappers -->
3. In _Mapping name_, at the top left, type `OrderToJson`. <!-- show: #mapper-name -->
4. Click **Save** (the disk) next to the name. <!-- show: [data-cy="mapper-save"] -->

The mapping _OrderToJson_ is saved.

> **What is a mapping?** A mapping says which field of a message goes to which field of a new message. The Gateway turns it into a [DataSonnet](https://datasonnet.github.io/datasonnet-mapper/) script. A mapping works with JSON, XML, CSV and YAML.

## Step 2: Look at the mapping

The canvas shows the XML order under **Source** on the left, and the JSON under **Target** on the right.

1. Look at the lines on the canvas. <!-- show: [data-cy="mapper-canvas-host"] -->

Each line takes a field of the XML order to a field of the JSON:

| Source (XML)          | Target (JSON)  |
| --------------------- | -------------- |
| `Order/@id`           | `orderId`      |
| `Order/Total`         | `total`        |
| `Order/Customer/Name` | `customerName` |

> **How do I add a line?** Drag a field on the left to a field on the right. In this tutorial you keep the three lines of the example.

## Step 3: Test the mapping

You run the mapping on the sample order.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **Run Transform**.

**Input Payload** shows the sample order. **Transformed Output** shows the same order as JSON:

```
{"orderId":"123","total":50,"customerName":"Acme Corp"}
```

> **Can I test another order?** Yes. Change the XML under **Input Payload** and click **Run Transform** again.

## Step 4: Clone TestFlow

<!-- step: {"check":"route:mode=clone"} -->

You make a copy of _TestFlow_ and give it the name _OrderFlow_.

1. Go to **Flows**.
2. In the row of _TestFlow_, click **⋮** (_More actions_). <!-- show: tr[data-flow-name="TestFlow"] [aria-label="More actions"] @ / -->
3. Choose **Clone**.
4. In _Flow name_, at the top left, type `OrderFlow`. <!-- show: #field_flowName -->
5. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
6. Change **Directory Name** to `@{messages}/xml`. <!-- show: [formcontrolname="uri"] -->

The Source of _OrderFlow_ now reads files from the `xml` folder.

> **Why another folder?** _TestFlow_ reads from the `in` folder. Two Flows cannot read from the same folder.

## Step 5: Add the Mapper to the Flow

You add a Step between the Source and the Sink. This Step runs the mapping.

1. Click the **+** on the line between the Source and the Sink. <!-- show: [aria-label="Insert a Step here"] -->
2. In the search box, type `mapper`.
3. Choose **Mapper**.
4. In **Mapping**, choose **OrderToJson (XML → JSON)**. <!-- show: [data-cy="mapper-step-select"] -->

The new Step is on the canvas, between the Source and the Sink. It shows the name of the mapping.

## Step 6: Map an order in the Flow

<!-- step: {"check":"flowCompleted:OrderFlow"} -->

You send another order through _OrderFlow_.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Under **In**, in **Body**, type this order: <!-- show: [data-cy="test-in"] @ flow:OrderFlow:test -->

   ```xml
   <Order id="456">
     <Total>75.50</Total>
     <Customer>
       <Name>Jane Doe</Name>
     </Customer>
   </Order>
   ```

3. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:OrderFlow:test -->

The Tester shows **Passed**. Under **Out** you see the order as JSON:

```
{"orderId":"456","total":75.5,"customerName":"Jane Doe"}
```

The Sink also saved this JSON as a new file in the folder `@{messages}/out`.

> **Can I map an order from a file?** Yes. While _OrderFlow_ runs, put an XML file with an order in the folder `@{messages}/xml`. The JSON appears in the `out` folder.

## Summary

**Done!** You mapped an XML order to JSON, and used the mapping in a Flow.

| What                  | Where                     | What it does                                                                  |
| --------------------- | ------------------------- | ----------------------------------------------------------------------------- |
| Mapping _OrderToJson_ | **Mapper**                | Says which field of the XML order goes to which field of the JSON.            |
| **Test**              | At the top of the Mapper  | Runs the mapping on a sample message.                                         |
| **Mapper** Step       | _OrderFlow_, as an Action | Runs the mapping on every message of the Flow. The result is the new message. |

**Clean up:**

1. Click **■** (Stop) in the **Test** panel of _OrderFlow_. <!-- show: [data-tour="flow-status-controls"] @ flow:OrderFlow:test -->

You can keep the mapping _OrderToJson_. To remove it, go to **Mapper**, click **⋮** in its row and choose **Delete**.

**Next:** [Tutorial 6: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker)
