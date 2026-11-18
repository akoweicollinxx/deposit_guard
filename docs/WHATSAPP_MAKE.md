# WhatsApp + SMS via Make.com — build spec

Goal: customer messages go out on **WhatsApp** (Meta WhatsApp Business Cloud API) and/or **SMS** (Twilio), sent by a **Make.com** scenario. The app stays the source of truth for orders and payments. It only tells Make *what happened*. Make decides *how to message*.

```
DepositGuard app ──POST event JSON──▶ Make webhook ─┬─ channels has "whatsapp" ─▶ router by event ─▶ WhatsApp template
                                                   │                                   └─ on error + sms_fallback ─▶ SMS
                                                   └─ channels has "sms" ──────────────────────────────────▶ SMS (Twilio, uses "body")
```

## 1. App side (done)

`lib/notify.ts` sends every customer and kitchen message. Staff choose a channel per order on the order form: **WhatsApp**, **Text (SMS)** or **Both** (default from `DEFAULT_CHANNEL`).

| `MESSAGING_PROVIDER` | What happens |
|---|---|
| `make` (auto when `MAKE_WEBHOOK_URL` is set) | One POST per event to Make with `channels`; Make sends WhatsApp templates and/or SMS. Retries once on failure. |
| `twilio` | The app sends directly through Twilio. SMS is production-ready. WhatsApp free text only works in the Twilio sandbox or a 24h reply window, so use `make` for production WhatsApp. |
| `demo` | Logged on the Orders screen only. |

Every send is logged in the `messages` table with its channel and delivery status.

### Event payload

```json
{
  "event": "payment_request",
  "sent_at": "2026-11-18T12:31:00.000Z",
  "restaurant": { "name": "Mama's Kitchen", "phone": "01582 000000" },
  "channels": ["whatsapp"],
  "sms_fallback": true,
  "to": "447700900123",
  "to_e164": "+447700900123",
  "order": {
    "id": "H2Avly0dpMwrhBh8",
    "code": "4EWJ",
    "customer_name": "Ada",
    "items": "2x jollof & chicken",
    "mode": "deposit",
    "total": "£42.00",
    "deposit": "£8.40",
    "balance_due": "£33.60",
    "pickup_text": "today 13:11",
    "pay_within_minutes": 30,
    "link": "https://app.example.com/o/H2Avly0dpMwrhBh8"
  },
  "body": "Mama's Kitchen: hi Ada, your order #4EWJ …"
}
```

`channels` is `["whatsapp"]`, `["sms"]` or `["whatsapp","sms"]`. `sms_fallback` is true when only WhatsApp was picked and SMS fallback is enabled. `to` is the number without `+` (WhatsApp Cloud API format). `to_e164` is the number with `+` (for SMS). Money values are pre-formatted strings, so Make never does currency maths.

Events: `payment_request`, `hold_request` (card-hold mode), `confirmed`, `reminder`, `ready`, `released`, `cancelled`, `kitchen_new_order`.

## 2. WhatsApp templates to submit in Meta (category: **Utility**)

Rules that get templates approved:
- Don't start or end the body with a variable.
- Use no promotional wording, or Meta reclassifies the template as Marketing at a higher price.
- Use a sample value for every variable.

Language: English (UK) `en_GB`.

| Template name | Body | Button |
|---|---|---|
| `order_payment_request` | Hi {{1}}, your order #{{2}} ({{3}}) from {{4}} for {{5}} is on hold. Please pay the {{6}} deposit within {{7}} minutes to confirm it. Unpaid orders are released automatically. | URL "Pay deposit" → `https://YOUR_DOMAIN/o/{{1}}` (dynamic suffix = order id) |
| `order_hold_request` | Hi {{1}}, your order #{{2}} ({{3}}) from {{4}} for {{5}} is on hold. Please secure it with your card within {{6}} minutes. Nothing is charged until you collect. | URL "Secure order" → `https://YOUR_DOMAIN/o/{{1}}` |
| `order_confirmed` | Your order #{{1}} from {{2}} is confirmed and will be ready {{3}}. Amount due on collection: {{4}}. Thank you. | URL "View order" → `https://YOUR_DOMAIN/o/{{1}}` |
| `order_pickup_reminder` | Reminder: your order #{{1}} from {{2}} will be ready for collection {{3}}. See you soon. | none |
| `order_ready` | Your order #{{1}} from {{2}} is ready for collection now. | none |
| `order_released` | We didn't receive payment for order #{{1}}, so {{2}} has released it and it won't be prepared. Call {{3}} if you still want it. | none |
| `order_cancelled` | Order #{{1}} from {{2}} has been cancelled. {{3}} Sorry for any inconvenience. | none |

Variable mapping:
- `order_payment_request`: {{1}} customer_name, {{2}} code, {{3}} total, {{4}} restaurant.name, {{5}} pickup_text, {{6}} deposit, {{7}} pay_within_minutes. Button {{1}} = order.id.
- `order_confirmed`: {{4}} = balance_due (for card holds, send "£150.00, charged to your held card").
- `order_cancelled`: {{3}} = "Your payment has been refunded." or "No payment was taken."

## 3. Make.com scenario

**Scenario A: "DepositGuard → WhatsApp"** (instant)
1. **Webhooks › Custom webhook.** Copy its URL into `MAKE_WEBHOOK_URL`. Run once with a test order to load the payload structure.
2. **Router** with two branches:
   - **WhatsApp branch:** filter `channels` contains `whatsapp`. Then a second router with one route per `event` (filter `event = payment_request`, and so on).
   - **SMS branch:** filter `channels` contains `sms`. One **Twilio › Create a Message** module: To = `to_e164`, From = your SMS sender, Body = `body`. No templates needed, because the app already wrote the text.
3. On each WhatsApp event route, send the template. Use **WhatsApp Business Cloud › Make an API Call** (or HTTP › Make a request) rather than *Send a Template Message*. That module has known problems mapping body variables, so the raw API call is more reliable:
   ```
   POST /{phone_number_id}/messages
   {
     "messaging_product": "whatsapp",
     "to": "{{to}}",
     "type": "template",
     "template": {
       "name": "order_payment_request",
       "language": { "code": "en_GB" },
       "components": [
         { "type": "body", "parameters": [
           {"type":"text","text":"{{order.customer_name}}"},
           {"type":"text","text":"{{order.code}}"},
           {"type":"text","text":"{{order.total}}"},
           {"type":"text","text":"{{restaurant.name}}"},
           {"type":"text","text":"{{order.pickup_text}}"},
           {"type":"text","text":"{{order.deposit}}"},
           {"type":"text","text":"{{order.pay_within_minutes}}"}
         ]},
         { "type": "button", "sub_type": "url", "index": "0",
           "parameters": [{"type":"text","text":"{{order.id}}"}] }
       ]
     }
   }
   ```
   Tip: the Cloud API often accepts a message and only reports failure later through a status webhook. For full coverage, add **Scenario B**: WhatsApp **Watch Events** → filter status `failed` → look up the order by message id (store it in a Data Store in step 3) → send SMS.
4. **Error handler** on each WhatsApp module:
   - If `sms_fallback` is true, send `body` by **Twilio › Create a Message** (SMS). Do this for any error, not only `131026` (not on WhatsApp), so the customer always gets the link.
   - Otherwise **Resume**, and log the error to a Google Sheet or a Slack alert.
5. **Webhook response:** 200 `{"ok":true}`.

**Scheduler (releases + reminders):** call `GET /api/cron` with `Authorization: Bearer CRON_SECRET`. Every-minute runs in Make use about 43k operations/month, so either:
- run it every **5 minutes** in Make (about 8.6k ops/month; staff screens also trigger the sweep while open), or
- use free cron-job.org every minute and keep Make for messaging only.

## 4. Meta setup checklist
1. Meta Business Manager → create a WhatsApp Business Account (WABA) and an app in developers.facebook.com.
2. Add a phone number that is **not** currently registered on the WhatsApp app (or migrate it). Get the display name approved (it must match the restaurant or brand).
3. Create a **System User** with a permanent access token (`whatsapp_business_messaging`, `whatsapp_business_management`) and use it for the Make connection.
4. Submit the 7 templates above. Approval is usually quick for clean utility wording.
5. Start business verification. New numbers have a daily cap on business-initiated messages that rises once verified.
6. Test with Meta's test number first, then switch the `phone_number_id`.

## 5. SMS sender (UK)
- **Alphanumeric sender ID** (e.g. `MamasKitch`, max 11 characters): shows the restaurant name, but customers can't reply. No registration is needed in the UK.
- **UK mobile number from Twilio:** customers can reply.
- Payment-request texts are about 200 characters, which is 2 SMS segments. Keep restaurant names short.

## 6. Costs to quote restaurants
- Meta charges per delivered template message by category and recipient country. UK **utility** messages are on the order of 1.5–2p each, and changed on 1 Oct 2026, so check Meta's current rate card before quoting.
- A typical order sends 3 messages (request, confirmed, reminder): about 5–6p per order in Meta fees, plus Make operations.
- SMS: Twilio charges per segment. Check the current UK rate on Twilio's pricing page. "Both" doubles the per-order cost, so default to WhatsApp with SMS fallback.
