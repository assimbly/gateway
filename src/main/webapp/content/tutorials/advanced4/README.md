# Advanced tutorial 4: Running scripts

<!-- tutorial: {"id":"advanced4","wiki":"tutorial6-running-scripts","title":"Advanced tutorial 4: Running scripts","minutes":12,"track":"Advanced"} -->

**What you'll learn**

- Create a Script Flow
- Write a Script in Groovy and test it in the **Script editor**
- Run a Script in Simple and a Script in Groovy one after the other

**What you build**

A **Script** is a piece of code in one language, such as Groovy or Python. A Step of a Flow runs it. Use a Script when a few lines of code are quicker than many Steps. You build a small clock, _Clock_. Every 10 seconds a Script in Simple writes a greeting with the current time. Then a Script in Groovy adds a line to it.

**Scheduler (Source)** → **Set body (Simple Script)** → **Groovy (Groovy Script)** → **Log Data (Sink)**

> **What are the parts?**
>
> - The **Source** starts the Flow, as in every Flow.
> - A **code Step** runs one Script. Its Component is the language of the Script, such as **Groovy**. A **Set body** Step runs a Script in Simple.
> - The result of a Script becomes the message. The next Step gets that message.
> - The **Sink** gets the result of the last Step. **Log Data** writes it to the log.
> - A **Script** is kept apart from the Flow. You write and test it in the **Script editor**. Steps in several Flows can use the same Script.

> **Which languages can I use?** Simple (the language of Camel), Groovy, Jactl, JavaScript, Python, XSLT, JSLT and DataSonnet.

It takes about 12 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Step 1: Create a Script Flow

<!-- step: {"check":"route:template=script"} -->

You create a Flow of the type **Script**.

1. Go to **Flows**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ /flow -->
3. Under **Specialized**, choose **Script**. <!-- show: a.flow-type-choice[href*="template=script"] -->
4. In _Flow name_, at the top left, type `Clock`. <!-- show: #field_flowName -->

The canvas shows three Steps: **Once** (Source), **Groovy** and **Log Data** (Sink). The Flow is a **Draft**, because the Groovy Step has no Script yet.

> **Is a Script Flow a special kind of Flow?** No. It is a normal Flow that starts with a code Step. You add, change and delete its Steps as in every Flow.

## Step 2: Set the Source

<!-- step: {"check":"flowStep:Clock:scheduler"} -->

A new Script Flow runs once, when it starts. You change the Source to a Scheduler, so the Flow runs every 10 seconds.

1. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
2. In **Component**, choose **Scheduler**. <!-- show: [formcontrolname="componentType"] -->
3. In **Name**, type `clock`. <!-- show: [formcontrolname="uri"] -->
4. Under **Options**, choose **Delay**. <!-- show: .option-row -->
5. In the field next to it, type `10000`.
6. Click **Save** (the disk) next to the name. <!-- show: [data-cy="flow-save"] -->

The Source is now a Scheduler with a delay of 10000. The Flow is saved. It is still a Draft.

> **Why 10000?** The delay is in milliseconds. 10000 milliseconds is 10 seconds. So the Flow runs every 10 seconds.

## Step 3: Give the Groovy Step a Script

<!-- step: {"check":"route:/scripts/"} -->

The Groovy Step runs a Script in Groovy. You make a new Script for it.

1. Click the **Groovy** Step on the canvas. <!-- show: .flow-step-action -->
2. In the panel on the right, click **New script**. <!-- show: [data-cy="new-script"] -->
3. Click **Save** (the disk) next to the name. <!-- show: [data-cy="flow-save"] -->
4. Click **Open Script editor**. <!-- show: [data-cy="open-script-editor"] -->

The **Script editor** opens the new Script, _Clock Groovy_. It holds a small example in Groovy.

> **What does New script do?** It makes a Script with the name of the Flow and the language, and a small example in it. The Step now uses this Script, so the Flow is no longer a Draft. To use a Script that is already there, choose it under **Script** instead.

## Step 4: Write and test the Groovy Script

You change the example. Then you try it on a sample message, before the Flow runs it.

1. In the code, replace the example with this line: <!-- show: [data-cy="script-code"] -->

   ```groovy
   body + ' Have a nice day!'
   ```

2. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
3. In **Sample body**, type `Hello world at 14:05:10`. <!-- show: [data-cy="script-sample-input"] -->
4. Click **Run**. <!-- show: [data-cy="script-run"] -->
5. Click **Save** (the disk) next to the name. <!-- show: [data-cy="script-save"] -->

**Resulting body** shows `Hello world at 14:05:10 Have a nice day!`. The Script is saved.

> **What does this Script do?** In a Script, `body` is the message. This Script adds `Have a nice day!` at the end. The result becomes the new message.

> **Does Run start the Flow?** No. It runs only this Script, once, on the sample body. So you can check it first.

## Step 5: Add a Script in Simple

<!-- step: {"check":"flowStep:Clock:setbody"} -->

You go back to the Flow. Before the Groovy Step, you add a Step that writes the greeting with the time.

1. Click **Clock** in the path at the top. <!-- show: [data-cy="editor-breadcrumb"] li:last-child a -->
2. Click **+** on the line between the Source and **Groovy**. <!-- show: [title="Insert a Step here"] -->
3. In the search, type `set body` and choose **Set body**.
4. Under **Or run a Simple Script in place of the expression**, click **New script**. <!-- show: [data-cy="setbody-script"] [data-cy="new-script"] -->
5. Click **Save** (the disk) next to the name. <!-- show: [data-cy="flow-save"] -->

The Flow now has two code Steps: **Set body** with the Script _Clock Simple_, then **Groovy** with _Clock Groovy_. The new Script already holds an example in Simple:

```
Hello world at ${date:now:HH:mm:ss}
```

> **How does Simple work?** [Simple](https://camel.apache.org/components/latest/languages/simple-language.html) is a small language that comes with Camel. It copies your text as it is, and it replaces every `${...}`. For example, it replaces `${date:now:HH:mm:ss}` with the current time.

## Step 6: Run the Flow and read the result

<!-- step: {"check":"flowCompleted:Clock"} -->

You run the Flow. Then you look at what the two Scripts made.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:Clock -->
2. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:Clock:test -->
3. Click the **Log** tab. <!-- show: [data-cy="test-view-log"] @ flow:Clock:test -->

The Flow starts, and **Run** sends one test message through the two Scripts. After that the Flow runs every 10 seconds. The log shows each result after `Body:`, for example `Hello world at 14:05:10 Have a nice day!`. The time is different in every result.

## Step 7: Find your Scripts

<!-- step: {"check":"route:/scripts"} -->

A Script does not belong to one Flow. You find all Scripts in one list.

1. Go to **Scripts**. <!-- show: #searchScriptsId @ /scripts -->
2. Click **Clock Groovy**.
3. Click the **Handler Flows** tab. <!-- show: [data-cy="script-tab-flows"] -->

The list shows _Clock Simple_ and _Clock Groovy_, each with its language and **1** under **Handler Flows**. The **Handler Flows** tab of _Clock Groovy_ shows _Clock_: the Flow that uses this Script.

> **Can another Flow use the same Script?** Yes. In a code Step of that Flow, choose the Script under **Script**. When you change the Script, each Flow that uses it gets the new code when it restarts.

## Summary

**Done!** You ran a Script in Simple and a Script in Groovy, one after the other, in a Flow.

| What                             | Where                                         | What it does                                                |
| -------------------------------- | --------------------------------------------- | ----------------------------------------------------------- |
| **Scheduler** (Source)           | The first Step on the canvas                  | Starts the Flow every 10 seconds (**Delay** `10000`).       |
| **Set body** with _Clock Simple_ | A code Step                                   | Writes the greeting with the current time.                  |
| **Groovy** with _Clock Groovy_   | A code Step                                   | Adds `Have a nice day!` at the end of the message.          |
| **Log Data** (Sink)              | The last Step on the canvas                   | Writes each result to the log.                              |
| **Script editor**                | **Open Script editor** in a code Step's panel | Changes a Script, and tests it on a sample body (**Test**). |
| **Scripts**                      | The menu                                      | Lists every Script, with the number of Flows that use it.   |

**Clean up:**

1. Click **■** (Stop) in the **Test** panel of _Clock_. <!-- show: [data-tour="flow-status-controls"] @ flow:Clock:test -->

If you do not stop the Flow, it keeps writing to the log every 10 seconds.

**Next:** [Advanced tutorial 5: Using the API](https://github.com/assimbly/gateway/wiki/tutorial6-using-the-api)
