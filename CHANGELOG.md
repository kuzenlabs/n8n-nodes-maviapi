# Changelog

## Unreleased

- Templates: `flight-price-drop-alerts.json` (watches several trips, emails only on a new low under your limit) and `trip-planning-chat-assistant.json` (chat agent with Kiwi.com flights, Booking.com hotels and Tripadvisor places) replace the two first templates.
- README: how to add the verified node on n8n Cloud.

## 0.1.2

- The package contact is support@maviapi.com.

## 0.1.1

- The node and credential use the square maviapi mark as their icon.
- First release published from GitHub Actions with npm provenance.

## 0.1.0

- First release: maviapi credential (API key, tested against `GET /v1/me/key`) and the maviapi node with Call Endpoint, List APIs and Get API. Endpoints and parameter names load from each API's OpenAPI document. Usable as an AI Agent tool.
