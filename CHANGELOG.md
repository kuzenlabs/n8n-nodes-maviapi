# Changelog

## Unreleased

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
