# Tutorial 4: Creating a REST API

<!-- tutorial: {"id":"tutorial4","wiki":"tutorial6-creating-a-rest-api","title":"Tutorial 4: Creating a REST API","minutes":10,"track":"Connect systems"} -->

**What you'll learn**

- Create a REST API that others can call
- Add an Operation and answer it with a Flow
- Call your API

**What you build**

The API _Greetings_ says hello to everyone who calls it. For example, `GET /greetings/Assimbly` answers `Hello, Assimbly!`.

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Step 1: Create the API

<!-- step: {"check":"apiExists:Greetings"} -->

You create the API and give it a name.

1. Go to **APIs → Manage**.
2. Click **Add**. <!-- show: a[href="/rest-apis/new"] @ /rest-apis -->
3. In _API name_, at the top left, type `Greetings`. <!-- show: #api-name @ /rest-apis/new -->
4. Click **Save** next to the name. <!-- show: [data-tour="api-save"] @ /rest-apis/new -->

The Gateway creates the API _Greetings_. Its base path is `/greetings`.

![Create the API](01-new-api.png)

> **Where does the base path come from?** The Gateway makes it from the name. You change it on the **Settings** tab.

> **What are APIs, Operations and Handler Flows?**
>
> - An **API** is a group of Operations under one base path, such as `/greetings`.
> - An **Operation** is one method and path that others can call, such as `GET /greetings/{name}`.
> - A **Handler Flow** answers an Operation. The Gateway creates it when you add the Operation.
>
> In Tutorial 3 the Gateway called the API of someone else. Now others call your API.

## Step 2: Add an Operation

<!-- step: {"check":"flowExists:sayHello"} -->

You add one Operation to the API. It answers a `GET` request that has a name in its path.

1. Click **Add Operation**. <!-- show: [data-tour="api-new-operation"] @ api:Greetings -->
2. In **Operation name**, at the top of the Operation, type `sayHello`. <!-- show: #operation-id -->
3. Leave **Method** on `GET`.
4. In **Path**, type `{name}` after the `/`. The path is now `/{name}`. <!-- show: #operation-path -->
5. In **Summary**, type `Say hello`.
6. Click **Save** next to the name of the API. <!-- show: [data-tour="api-save"] @ api:Greetings -->

The Operation is in the list, and it stays open next to the list. In the list you see its Handler Flow, _sayHello_. It has the name of the Operation.

![The API with its Operation](03-api-operation.png)

> **What is `{name}`?** A _path parameter_. It stands for the text that the caller puts in that part of the path. The Gateway adds it under **Parameters** for you.

## Step 3: Build the Handler Flow

<!-- step: {"check":"flowStep:sayHello:setbody"} -->

The Handler Flow already has two Steps. The **Operation** receives the request and the **Response** sends the answer. You add a Step between them that writes the answer.

1. Click **sayHello** in the **Handler Flow** column. <!-- show: [data-tour="operation-handler-flow"] @ api:Greetings -->
2. Click the **+** on the line between the Operation and the Response. <!-- show: [aria-label="Insert a Step here"] @ flow:sayHello -->
3. In the search box, type `body`.
4. Choose **Set body**.
5. Under **Options**, in **Expression**, type this text: <!-- show: .option-row -->

   ```
   {"message": "Hello, ${header.name}!"}
   ```

6. Click **Save** next to the name of the Flow. <!-- show: [data-tour="flow-save"] @ flow:sayHello -->

The Flow now has three Steps. You start it and test it from the API in the next step.

![Configure the Set body Action](05-set-body.png)

> **What does `${header.name}` do?** The Gateway puts every path parameter in a header with the same name. `${header.name}` reads the header `name`.

## Step 4: Call your API

<!-- step: {"check":"flowCompleted:sayHello"} -->

You go back to the API. There you start the Handler Flow, call the API and look at the answer.

1. Click **←** (_Back to API 'Greetings'_), left of the name of the Flow. <!-- show: [data-cy="back-to-api"] @ flow:sayHello -->
2. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ api:Greetings -->
3. In the row of `GET /greetings/{name}`, click **▶** (Start). <!-- show: [data-cy="handler-controls"] [aria-label="Start"] @ api:Greetings:test -->
4. In the **Test** panel next to the list, in **name**, type `Assimbly`.
5. Click **Send**. <!-- show: [data-tour="api-try-send"] @ api:Greetings:test -->

The Handler Flow _sayHello_ is running. The answer has status `200` and this text:

```json
{ "message": "Hello, Assimbly!" }
```

![The API is running](06-api-running.png)

> **Forgot to start it?** Then **Send** starts the Handler Flow first. You stop it with **■** in the same row.

> **No ← next to the name?** Then you opened _sayHello_ another way. Go to **APIs → Manage** and click **Greetings**.

> **Tip: call any API** **APIs → Send** calls an Operation of any of your APIs, with headers of your own.

## Step 5: Export the API as an OpenAPI file

An OpenAPI file describes your API. You give it to the people who call your API.

1. Click **Design** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ api:Greetings:test -->
2. Click **Export OpenAPI** above the list of Operations. <!-- show: #export-openapi @ api:Greetings -->
3. Choose **Export as YAML**.

Your browser downloads the file `Greetings-openapi.yaml`.

## Summary

**Done!** You created a REST API, answered it with a Flow and called it.

| What                    | Where                        | What it does                                                                                    |
| ----------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------- |
| API _Greetings_         | **APIs → Manage → Add**      | Groups the Operations under the base path `/greetings`.                                         |
| Operation `GET /{name}` | **Add Operation**            | Defines what others can call, and creates the Handler Flow.                                     |
| Handler Flow _sayHello_ | Flow editor                  | **Operation** receives the request, **Set body** writes the answer, **Response** sends it back. |
| **Test**                | At the top of the API editor | Starts and stops the Handler Flows, and calls an Operation in the **Test** panel.               |

**Clean up:**

1. Go to **Flows → Manage**.
2. In the row of _sayHello_, click **■** (Stop). <!-- show: tr[data-flow-name="sayHello"] [aria-label="Stop"] @ / -->

**Next:** [Tutorial 5: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker)
