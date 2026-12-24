# Install

Get Assimbly Gateway running on your computer in three steps — **no Java installation and no terminal commands required**. Then follow the [Quick start](https://github.com/assimbly/gateway/wiki/quick-start) to run your first Flow.

---

## 1. Download and unpack

Go to the [latest Assimbly Gateway release](https://github.com/assimbly/gateway/releases/latest) and download the file for your computer:

- **Windows**: `assimbly-gateway-[version]-windows-x64.zip`
  Right-click the downloaded `.zip` file and click **Extract All…**, then open the extracted `Assimbly` folder.
- **Mac** with Apple Silicon (M1 or newer; on an Intel Mac use [Docker or Java](#for-developers-and-servers-docker-or-java-jar)): `assimbly-gateway-[version]-mac-aarch64.tar.gz`
  Double-click the downloaded `.tar.gz` file in Finder to unpack it (Safari may have done this already). Drag the `Assimbly` folder to your **Applications** folder, so macOS doesn't ask whether Terminal may use your Downloads folder, then open it.

---

## 2. Click to start

- **On Windows**: Double-click **`Assimbly`** (`Assimbly.exe`). That is the only file you need to start.
  > _If Windows shows "Windows protected your PC"_: click **More info**, then click **Run anyway**.
- **On Mac**: Double-click **`Start Assimbly.command`** (Finder may show it as `Start Assimbly`).
  > _The first time, macOS says "Start Assimbly.command" Not Opened_, because Assimbly is not notarized by Apple. Allow it once:
  >
  > 1. Click **Done**.
  > 2. Open **System Settings → Privacy & Security** and scroll down to the message _"Start Assimbly.command" was blocked_.
  > 3. Click **Open Anyway**, confirm with your password or Touch ID, and click **Open Anyway** again if asked.
  >
  > From then on a double-click starts Assimbly. On macOS 14 (Sonoma) or older, right-click (or Control-click) **`Start Assimbly.command`** and click **Open** instead.

What happens next:

1. A message **Assimbly is starting** appears in the corner of your screen, and the Assimbly icon appears in the taskbar tray (Windows, bottom right; it may be behind the **^** arrow) or in the menu bar (Mac, top right). On Mac you can close the Terminal window that opens.
2. Starting takes about 10 seconds. Then the message **Assimbly is running** appears and your web browser opens **[http://localhost:8080](http://localhost:8080)**.

If Assimbly cannot start, a window **Assimbly could not start** names the log file that tells why. Click **Open log file** and look for `ERROR` near the end.

> **Closed the browser?** Double-click **`Assimbly`** again, or click the Assimbly icon and choose **Open Assimbly**. Assimbly keeps running until you click the icon and choose **Stop Assimbly**.

---

## 3. Sign in

1. Sign in with:
   - **Username**: `admin`
   - **Password**: `admin`

   The sign-in page reminds you of this on your own computer, until you have chosen your own password.

2. Because everyone knows the default password, Assimbly asks you to choose your own password before anything else (the menu appears only after that):
   - Type `admin` as the **Current password**
   - Type your **New password** twice and click **Save**. It needs at least 12 characters; any characters count, no capitals, digits or symbols needed. A few words in a row make a good one.

You now land on the **Flows** page! Click **Tutorials** at the bottom of the menu on the left and select **Quick start** to run your first Flow right inside Assimbly.

---

## For developers and servers (Docker or Java JAR)

Prefer running Assimbly in a container or with your own Java installation?

### Run with Docker

```bash
docker run -p 8080:8088 -p 9001:9001 -v assimbly-data:/data assimbly/gateway-full
```

Open **[http://localhost:8080](http://localhost:8080)**. Port `9001` serves the REST APIs you create, and the `assimbly-data` volume keeps your Flows when the container is replaced. The Gateway in the container only sees folders you mount into it, for example `-v <your folder>/messages:/messages`.

> Other systems that send messages to the built-in broker need its port too: add `-p 61616:61616`, on a network you trust.

### Run the JAR with Java 25

If you already have **Java 25** (or newer) installed (for example from [Adoptium](https://adoptium.net/)), download `gateway-[version].jar` from the [releases page](https://github.com/assimbly/gateway/releases/latest) and run:

```bash
java -jar gateway-[version].jar
```

Your browser opens **[http://localhost:8080](http://localhost:8080)** automatically once the Gateway is ready.

> **Secure by default.** On its first start the Gateway generates its own keys for login tokens and for encrypting secrets, and keeps them in `.assimbly/security/secrets.properties` in your home folder (in `/data` with Docker). Keep that file with your database: without it, stored secrets can't be read. Registration is off: an administrator adds users under **Administration → Users**.

### Settings for servers

A server (or its deployment tooling) can set these environment variables on the container. They win over what the database holds and are applied on every start; one that isn't set leaves the database as it is. Every API call needs a login, also on the headless runtime: `POST /api/authenticate` with `{"username", "password"}` answers with a token to send as `Authorization: Bearer <token>`. Health (`/health/**`, `/management/health`, `/management/info`) stays public.

| Variable                                                            | Where                       | What it does                                                                                                                                                                                                                                                                                                                                                                     |
| :------------------------------------------------------------------ | :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ASSIMBLY_API_USERNAME`, `ASSIMBLY_API_PASSWORD`                    | all                         | The user other services log in with. With a database it is created when missing, as a user (not an administrator); headless it is the API's one user, which is `admin`/`admin` (with a warning at startup) while these are not set or empty. The variables manage this user: changes made to it in the UI are undone at the next start.                                          |
| `ASSIMBLY_API_ROLE`                                                 | with a database             | `user` or `admin` (anything else stops the start): the role of the user from `ASSIMBLY_API_USERNAME`, also when it already exists. Without it, a new user is a `user` and an existing one keeps its role. Set `admin` when a service manages Brokers, Queues, Topics, messages or certificates, or adds collectors, through the API: that takes `ROLE_ADMIN`.                    |
| `ASSIMBLY_JWT_SECRET`                                               | all                         | The key that signs login tokens: base64, at least 512 bits (`openssl rand -base64 64`); a shorter key stops the start. Without it the Gateway generates a key into `.assimbly/security/secrets.properties`, so that folder must be writable. If `JHIPSTER_SECURITY_AUTHENTICATION_JWT_BASE64_SECRET` is set as well, that one wins (with a warning at startup when they differ). |
| `ASSIMBLY_ADMIN_PASSWORD`                                           | with a database             | The password of `admin`.                                                                                                                                                                                                                                                                                                                                                         |
| `ASSIMBLY_BROKER_TYPE`                                              | with a database             | `activemq` or `artemis` (anything else stops the start): the type of the broker. Without a broker, one is created that starts with the Gateway.                                                                                                                                                                                                                                  |
| `ASSIMBLY_BROKER_CONFIGURATION`                                     | with a database             | The broker's configuration type, such as `file` (`activemq.xml` or `broker.xml` in `.assimbly/broker`).                                                                                                                                                                                                                                                                          |
| `ASSIMBLY_MCP_INTEGRATION_ENABLED`                                  | full, integration, headless | `true` to expose the Integration MCP server at `/mcp/integration` (default: `false`; `true` in `dev`).                                                                                                                                                                                                                                                                           |
| `ASSIMBLY_MCP_BROKER_ENABLED`                                       | full, broker                | `true` to expose the Broker MCP server at `/mcp/broker` (default: `false`; `true` in `dev`).                                                                                                                                                                                                                                                                                     |
| `ASSIMBLY_MCP_READ_ONLY`                                            | all                         | `true` to expose only read, browse, diagnostic, and validation MCP tools (default: `false`).                                                                                                                                                                                                                                                                                     |
| `ASSIMBLY_MCP_INTEGRATION_PROTOCOL`, `ASSIMBLY_MCP_BROKER_PROTOCOL` | all                         | `streamable` (default, Streamable HTTP + SSE) or `stateless` (recommended behind multi-replica load balancers without sticky sessions).                                                                                                                                                                                                                                          |

A password set this way doesn't have to be changed at sign-in.

### MCP endpoints (AI agents)

Assimbly Gateway embeds optional Model Context Protocol (MCP) servers for live integrations (`/mcp/integration`) and brokers (`/mcp/broker`). They are disabled by default outside `dev` and share the same live Camel and broker runtimes as the REST API.

- **Authentication**: outside `dev`, `/mcp/**` requires a Gateway JWT Bearer token (`Authorization: Bearer <token>` from `POST /api/authenticate`) with `ROLE_ADMIN`, and validates the `Origin` header for DNS rebinding protection.
- **Reverse proxies & load balancers**: in `streamable` mode, disable response buffering for `/mcp/**` (for example `proxy_buffering off;` in Nginx / Ingress) so Server-Sent Events (`text/event-stream`) stream cleanly. When running multiple Gateway replicas without sticky sessions, set `ASSIMBLY_MCP_INTEGRATION_PROTOCOL=stateless` and `ASSIMBLY_MCP_BROKER_PROTOCOL=stateless`.
- **Client configuration** (MCP Inspector `npx @modelcontextprotocol/inspector` or an agent client):

```json
{
  "mcpServers": {
    "assimbly-integration": {
      "url": "http://localhost:8080/mcp/integration",
      "headers": { "Authorization": "Bearer <GATEWAY_JWT>" }
    },
    "assimbly-broker": {
      "url": "http://localhost:8080/mcp/broker",
      "headers": { "Authorization": "Bearer <GATEWAY_JWT>" }
    }
  }
}
```

---

## Troubleshooting

| Problem                                                                                        | What to do                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Windows says "Windows protected your PC"**                                                   | Click **More info**, then click **Run anyway**.                                                                                                                                                                                                                                                                              |
| **Mac says "Start Assimbly.command" Not Opened, or that it is from an unidentified developer** | Open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to _"Start Assimbly.command" was blocked_. The button shows for about an hour after you tried to open the file, so double-click it again first if you don't see it. On macOS 14 or older: right-click the file and click **Open**. |
| **Mac keeps blocking Assimbly**                                                                | Remove the "downloaded from the internet" mark from the whole folder: open **Terminal**, type `xattr -dr com.apple.quarantine ` (with a space at the end), drag the `Assimbly` folder onto the Terminal window and press Return. Then double-click **`Start Assimbly.command`** again.                                       |
| **Mac asks whether Terminal may access files in your Downloads folder**                        | Click **Allow**, or move the `Assimbly` folder to **Applications** first.                                                                                                                                                                                                                                                    |
| **Mac asks whether "java" may accept incoming network connections**                            | Click **Allow** if other computers need to reach Assimbly. On this Mac it works either way.                                                                                                                                                                                                                                  |
| **Terminal says "Assimbly stopped right after it started"**                                    | macOS did not let the bundled Java run. Use the Terminal command from _Mac keeps blocking Assimbly_ and start again. Still stuck? [Open an issue](https://github.com/assimbly/gateway/issues) with the exit code.                                                                                                            |
| **Terminal says the bundle needs a Mac with Apple Silicon**                                    | Your Mac has an Intel chip. Run Assimbly with [Docker or Java 25](#for-developers-and-servers-docker-or-java-jar) instead.                                                                                                                                                                                                   |
| **The browser page doesn't load**                                                              | Wait 10–15 seconds, until the Assimbly icon says _Assimbly is running_, then click the icon and choose **Open Assimbly**.                                                                                                                                                                                                    |
| **Port 8080 is already in use by another program**                                             | Nothing to do: Assimbly takes the next free port (8081, 8082, …) and opens the browser there.                                                                                                                                                                                                                                |
| **Assimbly doesn't start**                                                                     | Click the Assimbly icon and choose **Open logs folder**, or open the `.assimbly/logs` folder in your home folder, and look at the latest log.                                                                                                                                                                                |
