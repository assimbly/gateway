# Quick start

<!-- tutorial: {"id":"quick-start","wiki":"quick-start","title":"Quick start","minutes":5,"track":"Get started","fixtures":{"ExampleFlow":"ExampleFlow.xml"}} -->

**What you'll learn**

- Open a Flow
- Run and stop the Flow
- See its message in the log

It takes about 5 minutes. You do not need to write code.

<!-- web-only -->

> **Haven't started Assimbly yet?**
>
> 1. Download the bundle for **Windows** (`.zip`) or **Mac** (`.tar.gz`) from the [latest release](https://github.com/assimbly/gateway/releases/latest). Unpack it.
> 2. Double-click **`Assimbly`** (`Assimbly.exe` on Windows, `Start Assimbly.command` on Mac). After about 10 seconds your browser opens **[http://localhost:8080](http://localhost:8080)**.
> 3. Sign in with `admin` / `admin`. Then choose your own password.
> 4. Click **Tutorials → Quick start** in the top menu. Now you can follow these steps inside Assimbly.
>
> Do you need help with security warnings on Windows or Mac, with Docker, or with Java? See the [Install guide](https://github.com/assimbly/gateway/wiki/install).

## Open ExampleFlow

<!-- step: {"check":"route:/flow/editor"} -->

Every new Gateway has an example Flow. Its name is _ExampleFlow_.

1. Go to **Flows → Manage**.
2. Click _ExampleFlow_. <!-- show: tr[data-flow-name="ExampleFlow"] td a @ / -->
3. Look at the **Source**, on the left. It makes one message when the Flow starts. <!-- show: .flow-step-source @ flow:ExampleFlow -->
4. Look at the **Sink**, on the right. It writes that message to the log. <!-- show: .flow-step-sink @ flow:ExampleFlow -->

You see the Flow on the canvas. It has two Steps, and a line connects them.

<!-- web-only -->

> Don't see _ExampleFlow_? Click **Import** on **Flows → Manage** and select [ExampleFlow.xml](https://github.com/assimbly/documentation/blob/master/tutorials/v6/quick-start/ExampleFlow.xml).

## Run the Flow

<!-- step: {"check":"flowStatus:ExampleFlow:started"} -->

1. Click **Run** at the top of the editor. <!-- show: [data-cy="flow-run"] @ flow:ExampleFlow -->

The Gateway opens **Test** and starts the Flow. After about one second, the Source shows a **1** and the Sink a **2**. The Flow made one message and sent it from the Source to the Sink. **Run** also sent one test message to the Sink.

## See the message

<!-- step: {"check":"flowLog:ExampleFlow:Example flow running"} -->

1. Click the **Log** tab above the canvas. <!-- show: [data-cy="test-view-log"] @ flow:ExampleFlow:test -->

The log shows your message: `Example flow running`.

## Stop the Flow

<!-- step: {"check":"flowStatus:ExampleFlow:stopped"} -->

1. Click the **Visual flow** tab. <!-- show: [data-cy="test-view-flow"] @ flow:ExampleFlow:test -->
2. Click **■** (Stop) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:ExampleFlow:test -->

The Flow is stopped.

## Summary

**Done!** You ran your first Flow.

| What                | Where                                                      |
| ------------------- | ---------------------------------------------------------- |
| Open a Flow         | **Flows → Manage**                                         |
| Run and stop a Flow | **Run** at the top of the editor, **■** (Stop) in **Test** |
| Read the log        | The **Log** tab in **Test**                                |

**Clean up:** Nothing. You stopped _ExampleFlow_ in the last step.

**Next:** [Tutorial 1: Your first Flow](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow)
