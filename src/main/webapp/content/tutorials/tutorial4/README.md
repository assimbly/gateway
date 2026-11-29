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

You create the API. You give it a name and a base path.

1. Click **APIs** in the menu on the left. <!-- show: .app-sidebar__link[href="/rest-apis"] -->
2. Click **Add**. <!-- show: a[href="/rest-apis/new"] @ /rest-apis -->
3. In **Name**, type `Greetings`. <!-- show: #api-name @ /rest-apis/new -->
4. In **Base path**, type `/greetings`. <!-- show: #api-base-path @ /rest-apis/new -->
5. In **Description**, type `Says hello to everyone who calls it.`
6. Click **Add API**. <!-- show: [data-tour="api-save"] @ /rest-apis/new -->

The Gateway creates the API _Greetings_.

![Create the API](01-new-api.png)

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
2. Leave **Method** on `GET`.
3. In **Path**, type `{name}` after the `/`. The path is now `/{name}`. <!-- show: #operation-path -->
4. In **operationId**, type `sayHello`. <!-- show: #operation-id -->
5. In **Summary**, type `Say hello`.
6. Click **Add Operation** in the panel. <!-- show: [data-tour="operation-save"] -->

The Operation is in the list. Next to it you see its Handler Flow, _sayHello_.

![The API with its Operation](03-api-operation.png)

> **What is `{name}`?** A _path parameter_. It stands for the text that the caller puts in that part of the path. The Gateway adds it under **Parameters** for you.

## Step 3: Build the Handler Flow

<!-- step: {"check":"flowStatus:sayHello:started"} -->

The Handler Flow already has two Steps. The **Operation** receives the request and the **Response** sends the answer. You add a Step between them that writes the answer.

1. Click **sayHello** in the **Handler Flow** column. <!-- show: [data-tour="operation-handler-flow"] @ api:Greetings -->
2. Click the **+** on the line between the Operation and the Response. <!-- show: [aria-label="Insert a Step here"] @ flow:sayHello -->
3. In the search box, type `body`.
4. Choose **Set body**.
5. Under **Options**, in **Expression**, type this text: <!-- show: .option-row -->

   ```
   {"message": "Hello, ${header.name}!"}
   ```

6. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:sayHello -->
7. Click **▶** (Start) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:sayHello:test -->

The Flow now has three Steps, and it is running.

![Configure the Set body Action](05-set-body.png)

> **What does `${header.name}` do?** The Gateway puts every path parameter in a header with the same name. `${header.name}` reads the header `name`.

## Step 4: Call your API

<!-- step: {"check":"flowCompleted:sayHello"} -->

You call the API from the Gateway and look at the answer.

1. Click **APIs** in the menu on the left. <!-- show: .app-sidebar__link[href="/rest-apis"] -->
2. Click **Greetings**. The page says **1 of 1 Operation running**.
3. Click **GET** in the row of the Operation. <!-- show: [data-tour="operation-edit"] @ api:Greetings -->
4. Click the **Try it** tab. <!-- show: [data-cy="operation-tab-try"] -->
5. In **name**, type `Assimbly`.
6. Click **Send**. <!-- show: [data-tour="api-try-send"] -->

The answer has status `200` and this text:

```json
{ "message": "Hello, Assimbly!" }
```

![The API is running](06-api-running.png)

## Step 5: Export the API as an OpenAPI file

An OpenAPI file describes your API. You give it to the people who call your API.

1. Click **Export OpenAPI** on the page of the API. <!-- show: #export-openapi @ api:Greetings -->
2. Choose **Export as YAML**.

Your browser downloads the file `Greetings-openapi.yaml`.

## Summary

**Done!** You created a REST API, answered it with a Flow and called it.

| What                    | Where             | What it does                                                                                    |
| ----------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| API _Greetings_         | **APIs → Add**    | Groups the Operations under the base path `/greetings`.                                         |
| Operation `GET /{name}` | **Add Operation** | Defines what others can call, and creates the Handler Flow.                                     |
| Handler Flow _sayHello_ | Flow editor       | **Operation** receives the request, **Set body** writes the answer, **Response** sends it back. |

**Clean up:**

1. Go to **Flows → Manage**.
2. In the row of _sayHello_, click **■** (Stop). <!-- show: tr[data-flow-name="sayHello"] [aria-label="Stop"] @ / -->

**Next:** [Tutorial 5: Manage the broker](https://github.com/assimbly/gateway/wiki/tutorial6-create-a-new-broker)
