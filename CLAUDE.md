# DepositGuard — notes for Claude Code

Restaurant phone-order deposits: staff enter an order → customer gets a payment link → nothing is cooked until the deposit is paid. Unpaid orders auto-release; no-shows forfeit the deposit.

## Stack
- Next.js 16 (App Router), React 19, TypeScript strict. Node ≥ 22.13.
- Storage: Node built-in `node:sqlite` via `lib/db.ts` (repository layer; all SQL lives there).
- Payments: Stripe Checkout (`lib/orders.ts` → `createCheckout`), webhook at `app/api/stripe/webhook`.
- Messaging: `lib/notify.ts`. Each order has a channel (`whatsapp` | `sms` | `both`). Providers: Make.com webhook (WhatsApp templates + SMS, see `docs/WHATSAPP_MAKE.md`), Twilio direct, or demo log. Wording lives in `lib/templates.ts`.
- Auth: staff passcode → signed cookie (`lib/auth.ts`), enforced in `proxy.ts` (Next 16's renamed middleware).

## Conventions
- Business logic lives in `lib/orders.ts`. API routes stay thin.
- Status changes go through `updateOrder(id, patch, fromStatuses)`, which guards against races (webhook vs sweep). Keep using the guard.
- Money is integer pence everywhere. Format only at the edges (`lib/fmt.ts`, `lib/format.ts`).
- Demo mode must keep working with zero env vars (fake checkout at `/demo/pay/[id]`, messages logged to the DB).
- Next 16: route `params` / `searchParams` are Promises, so `await` them.
- Never let a messaging failure break the order flow: catch, log to `messages`, carry on.

## Commands
- `npm run dev`: local dev on :3000, passcode 1234
- `npm run lint`: `tsc --noEmit`
- `npm run build`: production build (run before saying a change is done)

## Testing a flow by hand
Create an order on `/`, open the customer link from the success card, tick the terms box and pay on the demo checkout, then check `/orders` and `/kitchen`. To test expiry without waiting, set `pay_by` in the past in the SQLite file and hit `GET /api/cron` with `Authorization: Bearer $CRON_SECRET`.
