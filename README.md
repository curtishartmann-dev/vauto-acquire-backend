# vAuto Acquire — Tool Backend

Simulated tool API surface for the **vAuto Acquire** AIR Pro voice agent. Implements every external tool the agent calls across its skills (vinsolutions, xtime, vauto, kbb, manheim, dealertrack, dealercom, honda, salescal, bdc, twilio, slack) with deterministic synthetic responses, so demo conversations are reproducible end-to-end.

## What's in here

| File | Purpose |
|---|---|
| `openapi.json` | OpenAPI 3.1 spec — import into AIR Pro to register every tool |
| `server.js` | Express app implementing every endpoint |
| `package.json` | One dependency (`express`) |
| `render.yaml` | render.com blueprint — one-click deploy |
| `.gitignore` | Standard node ignores |

## Run locally

```bash
npm install
npm start
# → vAuto Acquire backend listening on :8080
```

Then sanity check:

```bash
curl -s http://localhost:8080/health
curl -s http://localhost:8080/openapi.json | head -40

# A real tool call — get an acquisition score
curl -s -X POST http://localhost:8080/vauto/acquire-score \
  -H 'content-type: application/json' \
  -d '{"vin":"5J6RW2H89NA001412"}'
```

## Deploy to render.com

1. Push this folder to a GitHub repo.
2. In Render, **New → Blueprint** → point at the repo.
3. Render reads `render.yaml`, provisions a free web service, runs `npm install`, then `npm start`.
4. Render assigns a public URL like `https://vauto-acquire-backend.onrender.com`.
5. Update the `servers[0].url` in `openapi.json` to that URL before importing into AIR Pro.

The free tier sleeps after ~15 min of inactivity; the first request after sleep takes ~30 sec to wake. Move to a paid plan if you want consistent low latency.

## Wiring into AIR Pro

In AIR Pro → Agent → Skills, every "Tool" referenced in the skill spec maps to one operationId in the OpenAPI document:

| AIR Pro tool name | OpenAPI operationId | Endpoint |
|---|---|---|
| `vinsolutions.lookup_customer_by_phone` | `vinsolutions_lookup_customer_by_phone` | POST `/vinsolutions/customers/lookup-by-phone` |
| `vinsolutions.create_or_update_lead` | `vinsolutions_create_or_update_lead` | POST `/vinsolutions/leads` |
| `vinsolutions.attach_call_summary` | `vinsolutions_attach_call_summary` | POST `/vinsolutions/leads/{leadId}/call-summary` |
| `vinsolutions.add_note` | `vinsolutions_add_note` | POST `/vinsolutions/leads/{leadId}/note` |
| `vinsolutions.notify_user` | `vinsolutions_notify_user` | POST `/vinsolutions/leads/{leadId}/notify-user` |
| `vinsolutions.set_inventory_alert` | `vinsolutions_set_inventory_alert` | POST `/vinsolutions/leads/{leadId}/inventory-alert` |
| `lead_qualifier` | `vinsolutions_qualify_lead` | POST `/vinsolutions/leads/{leadId}/qualify` |
| `xtime.get_recommended_services_for_vin` | `xtime_get_recommended_services_for_vin` | POST `/xtime/services/recommended` |
| `xtime.search_available_slots` | `xtime_search_available_slots` | POST `/xtime/slots/search` |
| `xtime.create_appointment` | `xtime_create_appointment` | POST `/xtime/appointments` |
| `xtime.reserve_loaner_if_available` | `xtime_reserve_loaner_if_available` | POST `/xtime/appointments/{apptId}/loaner` |
| `xtime.attach_addon_appraisal` | `xtime_attach_addon_appraisal` | POST `/xtime/appointments/{apptId}/addon-appraisal` |
| `xtime.book_appraisal_slot` | `xtime_book_appraisal_slot` | POST `/xtime/appraisals` |
| `vauto.get_acquisition_score` / `vauto.acquire_score` | `vauto_get_acquisition_score` | POST `/vauto/acquire-score` |
| `vauto.live_market_view` | `vauto_live_market_view` | POST `/vauto/live-market` |
| `vauto.provision_gap_analysis` | `vauto_provision_gap_analysis` | POST `/vauto/provision-gap` |
| `vauto.live_market_match` | `vauto_live_market_match` | POST `/vauto/inventory/match` |
| `kbb.instant_cash_offer` | `kbb_instant_cash_offer` | POST `/kbb/ico` |
| `kbb.send_ico_offer_sms` | `kbb_send_ico_offer_sms` | POST `/kbb/ico/sms` |
| `manheim.get_mmr` | `manheim_get_mmr` | POST `/manheim/mmr` |
| `dealertrack.payoff_lookup` | `dealertrack_payoff_lookup` | POST `/dealertrack/payoff` |
| `dealercom.inventory_search` | `dealercom_inventory_search` | POST `/dealercom/inventory/search` |
| `honda.get_current_finance_offers` | `honda_get_current_finance_offers` | GET `/honda/finance-offers` |
| `salescal.search_slots` | `salescal_search_slots` | POST `/salescal/slots/search` |
| `salescal.book_appointment` | `salescal_book_appointment` | POST `/salescal/appointments` |
| `sales_routing.assign` | `sales_routing_assign` | POST `/routing/sales-rep` |
| `bdc.create_cross_sell_task` | `bdc_create_cross_sell_task` | POST `/bdc/tasks/cross-sell` |
| `twilio.send_sms_confirmation` / `twilio.send_sms` | `twilio_send_sms_confirmation` | POST `/twilio/sms` |
| `slack.send_dm` / `slack.dm_with_lead_summary` | `slack_send_dm` | POST `/slack/dm` |

## How responses are generated

* **Vehicle data** — keyed off the VIN. Same VIN → same year/make/model/trim/mileage/color, deterministically.
* **Pricing** (MMR, ICO, market) — derived from the same VIN seed plus age and mileage; ICO sits a hair below MMR; Live Market days-supply / demand-ratio drives the Acquire verdict.
* **Customers** — keyed off phone number. Same phone → same first/last name, ZIP, advisor, language, SMS consent.
* **Created entities** (leads, appointments, appraisals, tasks, SMS, Slack DMs) are kept in process memory and served back via the read endpoints (`/_state/...`).

State resets on restart — that's intentional. For demo runs, restart between scenarios to get a clean slate.

## Inspection endpoints (demo-only)

Useful when you want to confirm the agent actually called what it said it called:

| Path | Returns |
|---|---|
| `/_state/leads` | All leads upserted in this session |
| `/_state/service-appts` | All Xtime appointments created |
| `/_state/sales-appts` | All sales / test-drive appointments |
| `/_state/appraisals` | All appraisal slots booked |
| `/_state/tasks` | All BDC tasks |
| `/_state/sms` | Every SMS the agent has sent |
| `/_state/slack` | Every Slack DM the agent has sent |
| `/_state/notifications` | Every UCM/SalesMgr notification |

## Notes

* **Auth** — disabled for the demo. To add a Bearer token requirement, wrap routes with a tiny middleware checking `Authorization: Bearer <secret>` against a `process.env.API_TOKEN`.
* **CORS** — not configured. AIR Pro calls server-to-server, so it's not needed.
* **Persistence** — in-memory only. For a production wiring, swap `STORE` for a SQLite or Postgres adapter.
* **Rate limiting** — none. Add `express-rate-limit` if you expose the URL publicly.
