# Tutorial 10: Using the API

<!-- tutorial: {"id":"tutorial10","wiki":"tutorial6-using-the-api","title":"Tutorial 10: Using the API","minutes":5,"track":"Automation"} -->

**What you'll learn**

- Find the id of a Flow
- Call the REST API of the Gateway from the **Gateway REST API** page

**What you build**

Nothing new. You pause _TestFlow_ with a call to the REST API, without the **Pause** button.

It takes about 5 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- _TestFlow_ from [Tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow). It must be running, because you can only pause a Flow that runs. Check this on **Flows → Manage**.

## Step 1: Get the id of TestFlow

<!-- step: {"check":"route:/flow/editor"} -->

Every Flow has an id, which is a number. The API uses this id to find the Flow.

1. Go to **Flows → Manage**.
2. Click _TestFlow_. <!-- show: tr[data-flow-name="TestFlow"] td a @ / -->
3. Look at the address bar of your browser. In `/flow/editor/1052?...` the id is `1052`.

You now know the id of your _TestFlow_. This tutorial uses `1052` as an example. Use your own id.

## Step 2: Open the pause endpoint

<!-- step: {"check":"route:/explorer/integration"} -->

An endpoint is one address of the API that you can call. You open the endpoint that pauses a Flow.

1. Click **Gateway REST API** in the menu on the left. <!-- show: #api-menu -->
2. Choose **Flows**.
3. Click **Flow manager**.
4. Click **GET /api/integration/flow/{flowId}/pause**.

The endpoint opens. It shows its parameter, **flowId**.

![The API documentation](01-api-docs.png)

> **Why an API?** With every click, your browser calls this API. You can call it too, from a script or from another application.

## Step 3: Pause the Flow

<!-- step: {"check":"flowStatus:TestFlow:paused"} -->

You call the endpoint with the id of your Flow.

1. In **flowId**, type the id of your Flow.
2. Click **Execute**.

**Response body** shows the answer of the Gateway. _TestFlow_ is paused.

> **Why do I not need to log in?** The **Gateway REST API** page calls the API as you, the user who is logged in. A script must log in itself and send a token with every call. Above the response, the page shows the `curl` command of your call. You can use it as a start for your own script.

## Step 4: Check the result

<!-- step: {"check":"route:/flow"} -->

You check on **Flows → Manage** that the Flow is paused. Then you let it run again.

1. Go to **Flows → Manage**.
2. Look at the row of _TestFlow_. It shows **Resume** where **Pause** was.
3. Click **Resume**.

Your call to the API paused _TestFlow_. Now it runs again.

> **What is the difference between paused and stopped?** A paused Flow stays loaded, but it takes no new messages until you resume it. A stopped Flow must start again.

> **Try it yourself: other endpoints** Every endpoint works the same way. Open it, fill in its parameters and click **Execute**. On **Flow manager**, try `resume`, `status` and `lasterror` with the same id. The counters of the messages are under **Gateway REST API → Observability**, in **Statistics**. **All endpoints** shows the whole API.

## Summary

**Done!** You called the REST API of the Gateway. This was the last tutorial of Assimbly Gateway 6.

| What             | Where                                                                               |
| ---------------- | ----------------------------------------------------------------------------------- |
| Find a Flow id   | The address bar of the Flow editor, for example `/flow/editor/1052`.                |
| Call an endpoint | **Gateway REST API**: open the endpoint, fill in its parameters, click **Execute**. |
| Pause a Flow     | `GET /api/integration/flow/{flowId}/pause`                                          |

**Clean up:** Nothing. You resumed _TestFlow_ in the last step.

**Next:** Read the [user guide](https://github.com/assimbly/gateway/wiki/user-guide) and the rest of the [wiki](https://github.com/assimbly/gateway/wiki). Do you have a question or a problem? [Open an issue](https://github.com/assimbly/gateway/issues).
