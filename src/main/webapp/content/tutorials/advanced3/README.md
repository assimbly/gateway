# Advanced tutorial 3: Running scripts

<!-- tutorial: {"id":"advanced3","wiki":"tutorial6-running-scripts","title":"Advanced tutorial 3: Running scripts","minutes":10,"track":"Advanced"} -->

**What you'll learn**

- Create a Script Flow
- Write scripts in Simple and in Groovy
- Run two scripts one after the other

**What you build**

A **Script** Flow runs your own scripts. Use it when a few lines of code are quicker than a Flow with many Steps. You build a small clock, _Clock_. Every 10 seconds the first script writes a greeting with the current time. The second script saves the greeting in a file.

**Scheduler (Source)** → **Simple (Script)** → **Groovy (Script)** → **Log Data (Sink)**

> **What are the parts of a Script Flow?**
>
> - The **Source** starts the Flow, as in a visual Flow.
> - A **Script** runs your script. The result of the script becomes the message. When there are more Scripts, each Script gets the message that the Script before it made.
> - The **Sink** gets the result of the last Script. A new Script Flow has the Sink **Log Data**. It writes each result to the log.
> - The **Error handler** handles a message when a script fails. A new Script Flow writes the error to the Gateway log.

> **Which languages can I use?** Simple (the language of Camel), Groovy, JavaScript, Python, JSLT and XSLT.

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Step 1: Create a Script Flow

<!-- step: {"check":"route:editor=script"} -->

You create a Flow of the type **Script**.

1. Go to **Flows**.
2. Click **Add**. <!-- show: [aria-label="Add"] @ / -->
3. Choose **Script**. <!-- show: a.flow-type-choice[href*="editor=script"] -->

The script editor opens on the **Scripts** tab. The other tabs are **Source & result**, **Error handler** and **Notes**.

![Add a Script Flow](01-add-flow.png)

## Step 2: Set the Source

A new Script Flow runs once, when it starts. You change the Source to a Scheduler, so the Flow runs every 10 seconds.

1. In _Flow name_, at the top left, type `Clock`. <!-- show: #field_flowName -->
2. Click the **Source & result** tab. <!-- show: [data-cy="script-tab-source"] -->
3. Under **Source**, in **Component**, choose **Scheduler**. <!-- show: [formcontrolname="componentType"] -->
4. In **Name**, type `clock`. <!-- show: [formcontrolname="uri"] -->
5. Under **Options**, choose **Delay**. <!-- show: .option-row -->
6. In **Delay**, type `10000`.

The Source is now a Scheduler with a delay of 10000.

![The Source](02-source.png)

> **Why 10000?** The delay is in milliseconds. 10000 milliseconds is 10 seconds. So the scripts run every 10 seconds.

## Step 3: Write a script in Simple

The first script makes a greeting with the current time.

1. Click the **Scripts** tab. <!-- show: [data-cy="script-tab-scripts"] -->
2. In **Language**, choose **Simple**.
3. In the **Script** field, replace the example with this text: <!-- show: [data-tour="script-content"] -->

   ```
   Hello, Assimbly! The time is ${date:now:HH:mm:ss}
   ```

4. Click **Try it**. <!-- show: [data-tour="script-try"] -->

**Resulting body** shows what the script makes, for example `Hello, Assimbly! The time is 14:05:10`.

> **How does Simple work?** [Simple](https://camel.apache.org/components/latest/languages/simple-language.html) is a small language that comes with Camel. It copies your text as it is, and it replaces every `${...}`. For example, it replaces `${date:now:HH:mm:ss}` with the current time.

> **Does Try it start the Flow?** No. It only runs this script, so you can check it first.

## Step 4: Add a script in Groovy

The second script saves the greeting in a file.

1. Click **Add script** under the script.
2. In the **Script** field of the new Script, type this code:

   ```groovy
   new File("@{messages}/out/clock.txt").text = body
   body
   ```

The Flow now has two Scripts. The new Script has the language **Groovy**.

![The two scripts](03-scripts.png)

> **What does this script do?** In a script, `body` is the message. Here it is the greeting that the Simple script made. The first line writes the greeting to the file `clock.txt` in `@{messages}/out`. The second line, `body`, is the result of the script. So the message stays the same.

## Step 5: Run the Flow and read the result

<!-- step: {"check":"flowCompleted:Clock"} -->

You run the Flow. Then you look at what the two scripts made.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] @ flow:Clock -->
2. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:Clock:test -->
3. Click the **Stats** tab. <!-- show: [data-cy="test-view-stats"] @ flow:Clock:test -->
4. Open the file `clock.txt` in the folder `@{messages}/out`.
5. Click the **Log** tab. <!-- show: [data-cy="test-view-log"] @ flow:Clock:test -->

The Flow starts, and **Run** sends one test message through the scripts. After that the scripts run every 10 seconds. The **Stats** tab counts each run under **Completed**. The file `clock.txt` holds the greeting. When you open it again a little later, the time is different. The log shows each greeting after `Body:`.

![The Flow is running](04-flow-running.png)

## Summary

**Done!** You ran your own scripts in a Script Flow.

| Step   | Language      | What it does                                                              |
| ------ | ------------- | ------------------------------------------------------------------------- |
| Source | **Scheduler** | Starts the Flow every 10 seconds (**Delay** `10000`).                     |
| Script | **Simple**    | Makes the greeting with the current time. The result becomes the message. |
| Script | **Groovy**    | Writes the message (`body`) to `clock.txt` and keeps it as the result.    |
| Sink   | **Log Data**  | Writes each result to the log.                                            |

**Clean up:**

1. Click the **Scripts** tab.
2. Click **■** (Stop) in the **Test** panel. <!-- show: [data-tour="flow-status-controls"] @ flow:Clock:test -->

If you do not stop the Flow, it keeps writing the file every 10 seconds.

**Next:** [Advanced tutorial 4: Using the API](https://github.com/assimbly/gateway/wiki/tutorial6-using-the-api)
