# DepositGuard

Deposits for restaurant **phone orders**. Nothing gets cooked until the deposit lands.

Staff take the order on a tablet. The customer gets a WhatsApp message or text with a payment link and has 30 minutes to pay a deposit (10–20%, or a card hold for big orders). Paid orders show up on the kitchen screen. Unpaid orders are released automatically. If the customer doesn't show up, the restaurant keeps the deposit.

![New order](docs/new-order.png)

## The flow

```
Phone call → staff enter order → SMS with link → customer accepts terms & pays
   │                                                     │
   │ not paid within HOLD_MINUTES                        ▼
   ▼                                          Order confirmed → kitchen screen (+ chime)
Released automatically, customer told                    │
                                              Reminder SMS before pickup
                                                         │
                                       Collected (take balance) / No-show (deposit kept)
```

| Screen | Who | What |
|---|---|---|
| `/` | Staff | New phone order form with live deposit preview |
| `/orders` | Staff | Board: awaiting deposit (with countdown) → confirmed → finished, plus stats and the SMS log |
| `/kitchen` | Kitchen | Paid orders only, sorted by pickup time, colour-coded when due or overdue, chime on new orders |
| `/o/:id` | Customer | Order summary, deposit terms with tick-box consent, pay button, live status |

## Deposit modes

- **Deposit (default):** the customer pays a % now and the rest at pickup. The % comes from `DEPOSIT_TIERS` (default: 10% up to £30, then 20%), with a £2 minimum. Staff can override per order with 10%, 20%, 50% or pay in full. A `0` tier means small orders skip the deposit.
- **Card hold:** Stripe authorises the full amount without charging it (`capture_method: manual`). It's captured when staff tap **Collected**, or `NO_SHOW_CAPTURE_PCT` of it on **No-show**. Card authorisations lapse after roughly 7 days, so holds are only allowed for pickups within 6 days.

## Run it locally (demo mode, no keys needed)

Requires **Node 22.13+** (it uses Node's built-in SQLite, so there are no native dependencies).

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and sign in with passcode `1234`. With no Stripe or Twilio keys:
- payment links go to a fake checkout page (`/demo/pay/:id`)
- texts are logged on the Orders screen instead of sent

## Going live

### Stripe
1. Set `STRIPE_SECRET_KEY` (start with `sk_test_…`).
2. Add a webhook endpoint at `https://YOUR_DOMAIN/api/stripe/webhook` for these events:
   - `checkout.session.completed`
   - `checkout.session.expired`
3. Put the signing secret in `STRIPE_WEBHOOK_SECRET`.
4. To test locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.

Each order gets its own Checkout Session with `expires_at` set to the payment deadline, so Stripe itself stops late payments. If a payment still slips through after release, it's refunded automatically.

### Messaging: WhatsApp and SMS
Staff choose **WhatsApp**, **Text** or **Both** per order. If WhatsApp fails and only WhatsApp was picked, the message goes by text instead (`SMS_FALLBACK`).
- **Recommended:** set `MAKE_WEBHOOK_URL`. The app POSTs one event per message to Make.com, which sends Meta-approved WhatsApp templates and Twilio SMS. Full scenario and template wording: [`docs/WHATSAPP_MAKE.md`](docs/WHATSAPP_MAKE.md).
- **Direct:** set the Twilio keys and `TWILIO_FROM` to send SMS straight from the app. UK numbers typed as `07…` are converted to `+44…`.

### Cron
Unpaid orders are released and reminders sent whenever a staff screen is open (the screens poll every 5–8 s). Also call the cron endpoint every minute so it keeps working when every screen is closed:

```
GET https://YOUR_DOMAIN/api/cron
Authorization: Bearer $CRON_SECRET
```

Any scheduler works: Make.com, cron-job.org, a VPS crontab or Vercel Cron.

### Hosting
The default store is a SQLite file, so deploy somewhere with a **persistent disk**: Railway, Render, Fly.io or a small VPS (`npm run build && npm start`; `output: standalone` is enabled). For Vercel or multiple restaurants, swap `lib/db.ts` for Postgres. All data access goes through that file.

## Code map

```
lib/orders.ts    business logic: place order, confirm, release, staff actions, sweep
lib/deposit.ts   deposit maths (shared by server and the form preview)
lib/notify.ts    sends each event on the order's channels (Make / Twilio / demo)
lib/templates.ts plain-text wording for every message (SMS body)
lib/db.ts        SQLite repository (orders, messages, events, webhook idempotency)
lib/config.ts    all env configuration
app/api/…        staff API, public pay endpoints, Stripe webhook, cron
proxy.ts         staff passcode gate (customer pages and webhook stay public)
```

## Legal note
Customers must tick "I agree to these terms" before paying. The time of acceptance is stored on the order (`terms_accepted_at`) as evidence if a no-show disputes the deposit. Have the restaurant's terms wording checked for their situation.

## Next ideas
- Multi-restaurant (tenant id on orders, Stripe Connect so deposits land in each restaurant's account)
- AI voice agent that answers the phone and calls `POST /api/staff/orders`
- Printer integration (Epson ePOS / Star CloudPRNT) for kitchen tickets
- Repeat-offender flag: a phone number with a past no-show is pushed to full prepay
