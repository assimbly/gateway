# Tutorial 3: Calling a REST API

<!-- tutorial: {"id":"tutorial3","wiki":"tutorial6-calling-a-rest-api","title":"Tutorial 3: Calling a REST API","minutes":10,"track":"Connect systems","fixtures":{"TestFlow":"TestFlow.xml"}} -->

**What you'll learn**

- Start a Flow on a timer with a **Scheduler**
- Call a REST API with **HTTPS**
- Save the answer in a file with a fixed name

**What you build**

_Weather_ gets the weather in Amsterdam every 30 seconds and saves it as a file: **Scheduler (Source)** → **HTTPS (Action)** → **File (Sink)**

It takes about 10 minutes.

<!-- web-only -->

> You can also follow this tutorial inside the Gateway. Click **Tutorials** in the menu. The Gateway then shows each step next to the screen you work in.

## Before you start

- _TestFlow_ from [Tutorial 1](https://github.com/assimbly/gateway/wiki/tutorial6-your-first-flow). Do you not have _TestFlow_? Click **Add TestFlow** in the Tutorials panel. Or import [TestFlow.xml](https://github.com/assimbly/documentation/blob/master/tutorials/v6/tutorial3/TestFlow.xml) on **Flows → Manage**.
- Internet access. The Flow calls the free weather API of [Open-Meteo](https://open-meteo.com/). You do not need an account or a key.

## Step 1: Clone TestFlow

<!-- step: {"check":"route:mode=clone"} -->

You make a copy of _TestFlow_ and give it the name _Weather_.

1. Go to **Flows → Manage**.
2. In the row of _TestFlow_, click **⋮** (_More actions_). <!-- show: tr[data-flow-name="TestFlow"] [aria-label="More actions"] @ / -->
3. Choose **Clone**.
4. In _Flow name_, at the top left, type `Weather`. <!-- show: #field_flowName -->

The editor shows the copy, with the name _Weather_.

## Step 2: Use a Scheduler as Source

A Scheduler starts the Flow again and again, with a fixed time between two runs.

1. Click the **Source** on the canvas. <!-- show: .flow-step-source -->
2. In **Component**, choose **Scheduler**. <!-- show: [formcontrolname="componentType"] -->
3. In **Name**, type `weather`. <!-- show: [formcontrolname="uri"] -->
4. Under **Options**, choose **Delay**. <!-- show: .option-row -->
5. In **Delay**, type `30000`.

The Source is now a Scheduler with a delay of 30000.

![Configure the Scheduler](01-scheduler-source.png)

> **Why 30000?** The delay is in milliseconds. 30000 milliseconds is 30 seconds. So the Flow runs every 30 seconds.

## Step 3: Call the REST API

You add a Step between the Source and the Sink. This Step calls the weather API.

1. Click the **+** on the line between the Source and the Sink. <!-- show: [aria-label="Insert a Step here"] -->
2. In the search box, type `http`.
3. Choose **HTTP**.
4. In **Http Uri**, type this address: <!-- show: [formcontrolname="uri"] -->

   ```
   https://api.open-meteo.com/v1/forecast?latitude=52.37&longitude=4.89&current=temperature_2m,wind_speed_10m
   ```

The new Step is on the canvas, between the Source and the Sink.

![Configure the HTTPS Action](02-https-action.png)

> **What does this address ask for?** The current temperature and wind speed in the centre of Amsterdam.

## Step 4: Give the saved file a fixed name

You tell the Sink which file name to use.

1. Click the **Sink** on the canvas. <!-- show: .flow-step-sink -->
2. Under **Options**, choose **File Name**. <!-- show: .option-row -->
3. In **File Name**, type `weather.json`.

The Sink now saves every answer in the file `weather.json`.

![Configure the Sink](03-sink-file-name.png)

> **Why a fixed name?** Without it, the Sink saves each answer as a new file with a generated name.

## Step 5: Run the Flow and read the weather

<!-- step: {"check":"flowCompleted:Weather"} -->

You run the Flow. Then you look at the file that it writes.

1. Click **Test** at the top of the editor. <!-- show: [data-cy="mode-toggle"] -->
2. Click **Run** in the Tester. <!-- show: [data-cy="test-run"] @ flow:Weather:test -->
3. Open the file `weather.json` in the folder `@{messages}/out`.

The Flow starts, and **Run** sends one test message through it. The Steps on the canvas count their messages. Every 30 seconds the numbers go up. The file holds the current weather, for example:

```json
{
  "current": {
    "time": "2026-10-15T13:00",
    "temperature_2m": 18.5,
    "wind_speed_10m": 18.7
  }
}
```

![The Flow is running](04-flow-running.png)

## Summary

**Done!** You built a Flow that calls a REST API on a timer and saves the answer.

| Step   | Component     | What it does                                                            |
| ------ | ------------- | ----------------------------------------------------------------------- |
| Source | **Scheduler** | Starts the Flow every 30 seconds (**Delay** `30000`).                   |
| Action | **HTTPS**     | Calls the REST API with a GET. The answer becomes the message.          |
| Sink   | **File**      | Saves the answer as `weather.json` (**File Name**) in the `out` folder. |

**Clean up:**

1. Click **■** (Stop) in the **Test** panel of _Weather_. <!-- show: [data-tour="flow-status-controls"] @ flow:Weather:test -->

If you do not stop the Flow, it keeps calling the API every 30 seconds.

**Next:** [Tutorial 4: Creating a REST API](https://github.com/assimbly/gateway/wiki/tutorial6-creating-a-rest-api)
