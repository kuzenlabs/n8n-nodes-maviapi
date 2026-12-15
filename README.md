# n8n-nodes-maviapi

[![npm](https://img.shields.io/npm/v/n8n-nodes-maviapi)](https://www.npmjs.com/package/n8n-nodes-maviapi)

**The unofficial API for any website, as an n8n node.** Pull live, structured JSON from websites that have no official API (Kiwi.com, Booking.com, Airbnb, Tripadvisor, Trendyol, Hepsiburada and more) into your n8n workflows and AI agents. These are independent, unofficial APIs, not affiliated with the sites.

[maviapi](https://maviapi.com) turns a website into a hosted, documented JSON API with a published response schema, and monitors and repairs it when the site changes. This node puts every API in the [catalog](https://maviapi.com/apis) one step away: pick the API, pick the endpoint, fill in the parameters.

- [Install](#install)
- [Credentials](#credentials)
- [Operations](#operations)
- [Flows](#flows)
- [maviapi Trigger](#maviapi-trigger)
- [Example: daily flight price watch](#example-daily-flight-price-watch)
- [Use it as an AI Agent tool](#use-it-as-an-ai-agent-tool)
- [Templates](#templates)
- [Pricing](#pricing)
- [Development](#development)

## Install

**n8n Cloud:** the node is verified by n8n. Open the nodes panel on the canvas, search for **maviapi** and add it. If it does not show up, an instance owner turns on **Verified Community Nodes** in the Admin Panel.

**Self-hosted:** go to **Settings > Community Nodes > Install**, enter the package name and confirm:

```
n8n-nodes-maviapi
```

On a self-hosted n8n you can also install it from the command line in your n8n folder (usually `~/.n8n/nodes`), then restart n8n:

```bash
npm install n8n-nodes-maviapi
```

More on community nodes: [docs.n8n.io/integrations/community-nodes/installation](https://docs.n8n.io/integrations/community-nodes/installation/).

## Credentials

1. Sign up at [maviapi.com](https://maviapi.com/sign-up?utm_source=github&utm_medium=readme&utm_campaign=n8n) (the Free plan needs no card).
2. Create a key on [maviapi.com/dashboard/keys](https://maviapi.com/dashboard/keys). It starts with `mvk_live_`.
3. In n8n, add a **Maviapi API** credential and paste the key. n8n checks it against `GET https://api.maviapi.com/v1/me/key`, which costs nothing.

The node sends the key as `Authorization: Bearer <key>`. **Call Endpoint** needs a key. **List APIs** and **Get** read the public catalog and work without one, and send your key when a credential is set.

## Operations

### Call Endpoint

Calls one endpoint of a site API and returns its JSON.

| Field | What it does |
| --- | --- |
| **API** | The site API. Search the catalog by name, or enter a slug such as `kiwi`. |
| **Endpoint** | Loaded from the API's OpenAPI document, with its summary and credit cost, e.g. `Search (GET /search)`. An expression such as `/search` works too. |
| **Parameters** | Name and value pairs. Names are loaded for the chosen endpoint, with their descriptions, allowed values and defaults. Path parameters such as `id` in `/places/{id}` are filled into the path, the rest go into the query string. Empty values are left out, so the endpoint default applies. |
| **Specify Parameters: Using JSON** | Instead of pairs, one object: `{"from": "london", "to": "istanbul"}`. Handy with expressions and AI agents. |

Options:

- **Split Into Items**: one n8n item per row of the result list instead of one item with the whole answer. maviapi answers look like `{"data": {...}, "pagination": {...}}`; with **Field to Split** empty, the node splits `data` when it is a list, else the first list inside `data` (for Kiwi.com `/search` that is `data.itineraries`). Set **Field to Split** to a dot path to pick another list.
- **Include Credit Cost**: adds `_credits` to each item, read from the `x-maviapi-credits` header of the answer. When the answer is split, every item carries the cost of the whole call.

Lists are paginated with the `limit`, `offset` and `cursor` parameters; see [maviapi.com/docs](https://maviapi.com/docs).

### List APIs

Returns the catalog from `GET https://api.maviapi.com/v1/apis`, one item per API (`slug`, `name`, `description`, `endpoint_count` and more). **Filters > Search** keeps the APIs whose name, slug or description contains the text.

### Get

Returns one API with its endpoints. Each endpoint has its `path`, `summary`, `description`, `credits` and `parameters` (name, where it goes, type, allowed values, default, description), taken from `GET https://api.maviapi.com/v1/apis/<slug>/openapi.json`.

### Errors

When a call fails, the node shows maviapi's JSON error body, for example:

```json
{"error": "invalid_max_age", "message": "max_age is a whole number of seconds from 0 to 86400."}
```

A `402` means the key is out of credits; its body has a `cost` field with what the call would have cost. Failed requests are free. Turn on **Settings > On Error > Continue** on the node to keep the workflow running and get the error as an item.

## Flows

Choose the resource **Flow** to use your [maviapi Flows](https://maviapi.com/dashboard/flows) from a workflow. Only saved flows are listed in the **Flow** dropdown. Reading rows works with any key of yours. Running needs a key with the `datasets:write` permission.

### Get Rows

Returns the finished rows of a flow, newest first, one n8n item per row. Each item holds the flow's own field names plus `row_id` and `row_at`. Turn on **Return All** to read every page, or set a **Limit**.

### Run

Starts a run of a flow. Everything else is under **Options**:

| Option | What it does |
| --- | --- |
| **Input Rows (JSON)** | For a flow that starts by a call: send one object or a list of up to 100 objects (each up to 32 KB), the way the flow's address takes them. Leave it out for a flow that starts from a list. |
| **Rows to Run** | For a flow that starts from a list: the most rows to take. 0 uses the flow's own setting. |
| **Split Rows Into Items** | One item per finished row instead of one item with the run and its rows. Applies when the run ended within **Wait**. |
| **Wait (Seconds)** | 0 to 25. Holds the answer until the run ends, then returns its rows. 0 returns at once with the run status. |

## maviapi Trigger

The **maviapi Trigger** node starts a workflow when a flow finishes a new row. Pick the event **New Row in a Flow** and the flow. n8n polls the flow on the schedule you set and the node remembers the row ids it has sent, so each row starts the workflow once. The first poll after you activate the workflow (or change the flow) only remembers the rows that are already there. **Test step** returns the newest row even if it was seen before. It needs a maviapi credential.

## Example: daily flight price watch

Every morning, get the cheapest London to Istanbul flight 30 days out from Kiwi.com and email yourself when it drops below 120 EUR.

1. **Schedule Trigger**: every day at 08:00.
2. **maviapi**, Call Endpoint:
   - API: `Kiwi.com (kiwi)`
   - Endpoint: `Search (GET /search)`
   - Parameters:

     | Name | Value |
     | --- | --- |
     | `from` | `london` |
     | `to` | `istanbul` |
     | `date` | `{{ $now.plus({ days: 30 }).toFormat('yyyy-MM-dd') }}` |
     | `sort` | `PRICE` |
     | `currency` | `eur` |
     | `limit` | `1` |
   - Options: Split Into Items on.
3. **If**: `{{ $json.price.amount }}` is less than `120`.
4. **Send Email** on the true branch: `{{ $json.price.amount }} {{ $json.price.currency }}`, book at `{{ $json.booking_url }}`.

Each itinerary item has `price.amount`, `price.currency`, `duration_seconds`, `outbound`, `inbound` and `booking_url`. [`templates/flight-price-drop-alerts.json`](templates/flight-price-drop-alerts.json) builds on this: it watches several trips and only emails when a fare drops under your limit and below the last fare you were sent.

## Use it as an AI Agent tool

The node can be attached to the **Tools** slot of an n8n **AI Agent**. Add one maviapi tool per job, fix the API and endpoint, and let the model fill the parameters with `$fromAI`:

| Name | Value |
| --- | --- |
| `from` | `{{ $fromAI('from', 'Origin: a place name, IATA code or Kiwi id, e.g. london, LHR', 'string') }}` |
| `to` | `{{ $fromAI('to', 'Destination: a place name, IATA code or Kiwi id', 'string') }}` |
| `date` | `{{ $fromAI('date', 'Outbound departure date, YYYY-MM-DD', 'string') }}` |

Write a short tool description (**Tool Description: Set Manually**) that says what the endpoint returns, so the agent knows when to call it. [`templates/trip-planning-chat-assistant.json`](templates/trip-planning-chat-assistant.json) is a chat agent with five such tools: Kiwi.com flights, Booking.com hotels, and Tripadvisor place lookup, things to do and restaurants.

## Templates

Import a template with **Workflows > Import from File** (or paste the JSON on the canvas), then select your maviapi credential on the maviapi nodes.

| File | What it does | Needs |
| --- | --- | --- |
| [`templates/flight-price-drop-alerts.json`](templates/flight-price-drop-alerts.json) | Every morning, checks the cheapest Kiwi.com fare for each trip you list and emails you when it drops under your limit and below the last fare you were sent | maviapi key, SMTP credential |
| [`templates/budget-trip-finder.json`](templates/budget-trip-finder.json) | A form asks origin, dates, travelers and budget; finds the cheapest destinations on Kiwi.com, a well rated Booking.com stay and the top Tripadvisor sights for each, prices and ranks the trips and shows them on the form's results page | maviapi key |
| [`templates/trip-planning-chat-assistant.json`](templates/trip-planning-chat-assistant.json) | Chat agent that answers trip questions with live Kiwi.com flights, Booking.com hotels and Tripadvisor things to do and restaurants | maviapi key, OpenAI (or any chat model) credential |

## Pricing

A successful call costs credits: one on most endpoints, and 5, 10 or 25 on heavier ones. The endpoint list in the node shows the cost of each endpoint, and **Include Credit Cost** reports what a call actually cost. Failed requests are free. The Free plan gives 1,000 credits a month and needs no card. Plans: [maviapi.com/pricing](https://maviapi.com/pricing).

## Missing a site or an endpoint?

Ask for it on [maviapi.com](https://maviapi.com). maviapi builds new APIs and adds endpoints to existing ones.

## Compatibility

Built with the official [`@n8n/node-cli`](https://www.npmjs.com/package/@n8n/node-cli) starter against `n8n-workflow` 2.x, with no runtime dependencies. Needs an n8n version that supports community nodes as AI Agent tools for the tool use described above.

## Development

```bash
git clone https://github.com/kuzenlabs/n8n-nodes-maviapi.git
cd n8n-nodes-maviapi
npm install
npm run lint
npm run build
npm run dev   # starts n8n on http://localhost:5678 with this node loaded
```

Releases: bump `version` in `package.json`, add a line to `CHANGELOG.md`, then push a tag such as `v0.1.1`. [`.github/workflows/release.yml`](.github/workflows/release.yml) publishes to npm with a provenance statement through npm Trusted Publishing.

## Links

- [maviapi docs](https://maviapi.com/docs)
- [API catalog](https://maviapi.com/apis)
- [maviapi MCP server](https://github.com/kuzenlabs/maviapi-mcp) for Claude, Cursor and other MCP clients
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE)
