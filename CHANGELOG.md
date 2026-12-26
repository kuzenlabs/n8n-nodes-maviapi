# Changelog

## Unreleased

- Templates: `trip-planning-chat-assistant.json` works on n8n 3.0, which removed version 1 of the AI Agent node: the agent is now 3.1, and the chat trigger, OpenAI chat model and memory nodes are on their current versions. The agent node is named **Plan trips**. Test-run on n8n 3.5.6 with the verified 0.1.2 node.

- Templates: `budget-trip-finder.json`, a form that finds trips under a budget: cheapest Kiwi.com destinations, a Booking.com stay rated 8 or more and the top Tripadvisor sights for each, ranked by total price on a results page. Built and test-run on n8n 3.5.6 with the verified 0.1.2 node.

- Templates: `trip-planning-chat-assistant.json` re-exported from n8n 3.5.6 with the verified 0.1.2 node and test-run there; its overview names the package, the tested versions and how to install it.

## 0.3.0

- Optional fields moved into collections, as n8n's review asked (`@n8n/community-nodes/non-required-fields-in-collection`). Run: **Rows to Run**, **Wait (Seconds)** and **Split Rows Into Items** are now under **Options**, and **Input Rows (JSON)** there replaces the **Send Input Rows** switch (rows are sent when the option is set). List APIs: **Search** is now under **Filters**. Workflows that set these fields on 0.2.0 or earlier need them set again in the new place.
- Call Endpoint: **Specify Parameters** is marked required (it always has a value).

## 0.2.0

- New resource Flow on the maviapi node: Get Rows (finished rows of a saved flow, newest first) and Run (start a run, send input rows, optionally wait up to 25 seconds for its rows).
- New maviapi Trigger node: New Row in a Flow, polling, each row once.
- The maviapi node now has a Resource field (API or Flow). Existing workflows keep working: API is the default. The Get API operation is shown as Get.

- Templates: `flight-price-drop-alerts.json` (watches several trips, emails only on a new low under your limit) and `trip-planning-chat-assistant.json` (chat agent with Kiwi.com flights, Booking.com hotels and Tripadvisor places) replace the two first templates.
- README: how to add the verified node on n8n Cloud.

## 0.1.2

- The package contact is support@maviapi.com.

## 0.1.1

- The node and credential use the square maviapi mark as their icon.
- First release published from GitHub Actions with npm provenance.

## 0.1.0

- First release: maviapi credential (API key, tested against `GET /v1/me/key`) and the maviapi node with Call Endpoint, List APIs and Get API. Endpoints and parameter names load from each API's OpenAPI document. Usable as an AI Agent tool.
