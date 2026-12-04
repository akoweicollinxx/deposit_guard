import { z } from "zod";
import { config, isDemoPayments } from "./config";
import {
  createOrder,
  getOrder,
  listOrders,
  logEvent,
  updateOrder,
  type Order,
  type OrderStatus,
} from "./db";
import { planDeposit, type DepositChoice } from "./deposit";
import { normalisePhone } from "./phone";
import { notify } from "./notify";
import { stripe } from "./stripe";

// ---------------------------------------------------------------------------
// Placing an order (staff side)
// ---------------------------------------------------------------------------

export const newOrderSchema = z.object({
  customer_name: z.string().trim().min(1, "Customer name is required").max(80),
  phone: z.string().trim().min(1, "Phone number is required"),
  items: z.string().trim().min(1, "Add what they ordered").max(1000),
  notes: z.string().trim().max(500).optional().default(""),
  total: z.coerce.number().positive("Order total must be more than 0").max(10000),
  pickup_at: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Pickup time is invalid"),
  deposit_choice: z.enum(["auto", "10", "20", "50", "full", "hold"]).default("auto"),
  channel: z.enum(["whatsapp", "sms", "both"]).optional(),
});

export type NewOrderInput = z.input<typeof newOrderSchema>;

export class OrderError extends Error {}

export async function placeOrder(raw: NewOrderInput): Promise<Order> {
  const input = newOrderSchema.parse(raw);
  const phone = normalisePhone(input.phone);
  if (!phone) throw new OrderError("That phone number doesn't look right");
  const pickup = new Date(input.pickup_at);
  if (pickup.getTime() < Date.now() - 5 * 60_000) throw new OrderError("Pickup time is in the past");

  const totalPence = Math.round(input.total * 100);
  const plan = planDeposit(totalPence, input.deposit_choice as DepositChoice, {
    tiers: config.depositTiers,
    minDepositPence: config.minDepositPence,
  });
  if (plan.mode === "hold" && pickup.getTime() - Date.now() > 6 * 24 * 3600_000) {
    // Card authorisations usually lapse after ~7 days, so holds only work for near-term pickups.
    throw new OrderError("Card hold only works for pickups within 6 days — use a deposit instead");
  }
  const payBy = new Date(Date.now() + config.holdMinutes * 60_000);

  let order = createOrder({
    customer_name: input.customer_name,
    phone,
    items: input.items,
    notes: input.notes,
    total_pence: totalPence,
    deposit_pence: plan.amountPence,
    deposit_pct: plan.pct,
    mode: plan.mode,
    // Texts only unless the messaging provider can send WhatsApp.
    channel: config.whatsappEnabled ? (input.channel ?? config.defaultChannel) : "sms",
    pickup_at: pickup.toISOString(),
    pay_by: payBy.toISOString(),
  });

  // Small orders on a 0% tier skip payment entirely.
  if (plan.amountPence === 0) {
    return (await confirmOrder(order.id, { paymentIntentId: null, source: "no deposit required" }))!;
  }

  try {
    const url = await createCheckout(order);
    order = getOrder(order.id)!;
    logEvent(order.id, "checkout_created", url);
  } catch (err) {
    // Couldn't create the payment link: drop the order so nobody cooks it by mistake.
    updateOrder(order.id, { status: "cancelled" });
    logEvent(order.id, "checkout_failed", (err as Error).message);
    throw new OrderError(`Couldn't create the payment link: ${(err as Error).message}`);
  }

  await notify(order.mode === "hold" ? "hold_request" : "payment_request", order);
  return order;
}

async function createCheckout(order: Order): Promise<string> {
  if (isDemoPayments()) {
    const url = `${config.baseUrl}/demo/pay/${order.id}`;
    updateOrder(order.id, { checkout_url: url, checkout_session_id: `demo_${order.id}` });
    return url;
  }
  const s = await stripe().checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: config.currency,
          unit_amount: order.deposit_pence,
          product_data: {
            name:
              order.mode === "hold"
                ? `Order #${order.code} — card hold (charged on collection)`
                : `Deposit for order #${order.code}`,
            description: `${config.restaurantName} · ${order.items}`.slice(0, 250),
          },
        },
      },
    ],
    payment_intent_data: {
      ...(order.mode === "hold" ? { capture_method: "manual" as const } : {}),
      description: `${config.restaurantName} order #${order.code}`,
      metadata: { order_id: order.id, order_code: order.code },
    },
    metadata: { order_id: order.id, order_code: order.code },
    expires_at: Math.floor(new Date(order.pay_by).getTime() / 1000),
    success_url: `${config.baseUrl}/o/${order.id}?paid=1`,
    cancel_url: `${config.baseUrl}/o/${order.id}`,
  });
  updateOrder(order.id, { checkout_session_id: s.id, checkout_url: s.url });
  return s.url!;
}

// ---------------------------------------------------------------------------
// Payment outcomes (webhook / demo)
// ---------------------------------------------------------------------------

/** Deposit paid or card held → order goes to the kitchen. Safe to call twice. */
export async function confirmOrder(
  orderId: string,
  opts: { paymentIntentId: string | null; source: string }
): Promise<Order | null> {
  const before = getOrder(orderId);
  if (!before) return null;

  const order = updateOrder(
    orderId,
    {
      status: "confirmed",
      paid_at: new Date().toISOString(),
      payment_intent_id: opts.paymentIntentId,
      captured_pence: before.mode === "deposit" ? before.deposit_pence : 0,
    },
    ["awaiting_payment"]
  );

  if (!order) {
    // Payment arrived for an order that was already released/cancelled (e.g. paid
    // seconds after expiry). Give the money back rather than keep it.
    if (opts.paymentIntentId && (before.status === "released" || before.status === "cancelled")) {
      await refundOrVoid(before, opts.paymentIntentId);
      logEvent(orderId, "late_payment_refunded", opts.paymentIntentId);
    }
    return getOrder(orderId);
  }

  logEvent(orderId, "confirmed", opts.source);
  await notify("confirmed", order);
  await notify("kitchen_new_order", order);
  return order;
}

/**
 * Ask Stripe directly whether an order's checkout has been paid, and confirm it if so.
 * Backup for the webhook: called when the customer lands back on their order page
 * after paying, so a missed or delayed webhook never leaves a paid order stuck.
 */
export async function syncCheckout(orderId: string): Promise<Order | null> {
  const order = getOrder(orderId);
  if (!order || order.status !== "awaiting_payment" || isDemoPayments() || !order.checkout_session_id) return order;
  try {
    const s = await stripe().checkout.sessions.retrieve(order.checkout_session_id);
    const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
    if (s.status !== "complete" || !piId) return order;
    const pi = await stripe().paymentIntents.retrieve(piId);
    if (pi.status === "succeeded" || pi.status === "requires_capture") {
      return await confirmOrder(orderId, { paymentIntentId: piId, source: "checked with Stripe on return" });
    }
  } catch (err) {
    console.error(`[sync] couldn't check checkout for #${order.code}`, err);
  }
  return getOrder(orderId);
}

/** Customer didn't pay in time. */
export async function releaseOrder(orderId: string, reason: string): Promise<Order | null> {
  const order = updateOrder(orderId, { status: "released" }, ["awaiting_payment"]);
  if (!order) return null;
  logEvent(orderId, "released", reason);
  await notify("released", order);
  return order;
}

// ---------------------------------------------------------------------------
// Staff actions
// ---------------------------------------------------------------------------

export type StaffAction = "ready" | "collected" | "no_show" | "cancel" | "resend_link";

const allowedFrom: Record<StaffAction, OrderStatus[]> = {
  ready: ["confirmed"],
  collected: ["confirmed", "ready"],
  no_show: ["confirmed", "ready"],
  cancel: ["awaiting_payment", "confirmed", "ready"],
  resend_link: ["awaiting_payment"],
};

export async function staffAction(orderId: string, action: StaffAction): Promise<Order> {
  const order = getOrder(orderId);
  if (!order) throw new OrderError("Order not found");
  if (!allowedFrom[action].includes(order.status)) {
    throw new OrderError(`Can't do "${action}" on an order that is ${order.status.replace("_", " ")}`);
  }

  switch (action) {
    case "ready": {
      const o = updateOrder(orderId, { status: "ready" }, allowedFrom.ready)!;
      logEvent(orderId, "ready");
      await notify("ready", o);
      return o;
    }

    case "collected": {
      let captured = order.captured_pence ?? 0;
      if (order.mode === "hold" && order.payment_intent_id) {
        captured = await capture(order, order.total_pence);
      }
      const o = updateOrder(orderId, { status: "collected", captured_pence: captured }, allowedFrom.collected)!;
      logEvent(orderId, "collected", order.mode === "hold" ? `captured ${captured}p` : "balance paid in store");
      return o;
    }

    case "no_show": {
      let captured = order.captured_pence ?? 0;
      if (order.mode === "hold" && order.payment_intent_id) {
        const amount = Math.round((order.total_pence * config.noShowCapturePct) / 100);
        captured = await capture(order, amount);
      }
      const o = updateOrder(orderId, { status: "no_show", captured_pence: captured }, allowedFrom.no_show)!;
      logEvent(orderId, "no_show", `kept ${captured}p`);
      return o;
    }

    case "cancel": {
      let refunded = false;
      if (order.status === "awaiting_payment") {
        const { alreadyPaid } = await expireCheckout(order);
        if (alreadyPaid) {
          await refundOrVoid(order, alreadyPaid);
          refunded = true;
        }
      } else if (order.payment_intent_id) {
        await refundOrVoid(order, order.payment_intent_id);
        refunded = true;
      }
      const o = updateOrder(orderId, { status: "cancelled", captured_pence: 0 }, allowedFrom.cancel)!;
      logEvent(orderId, "cancelled", refunded ? "refunded" : "");
      await notify("cancelled", o, { refunded });
      return o;
    }

    case "resend_link": {
      await notify(order.mode === "hold" ? "hold_request" : "payment_request", order);
      logEvent(orderId, "link_resent");
      return order;
    }
  }
}

// ---------------------------------------------------------------------------
// Stripe helpers
// ---------------------------------------------------------------------------

async function capture(order: Order, amountPence: number): Promise<number> {
  if (isDemoPayments() || !order.payment_intent_id) return amountPence;
  const pi = await stripe().paymentIntents.capture(order.payment_intent_id, {
    amount_to_capture: Math.min(amountPence, order.deposit_pence),
  });
  return pi.amount_received;
}

async function refundOrVoid(order: Order, paymentIntentId: string) {
  if (isDemoPayments() || paymentIntentId.startsWith("demo_")) return;
  const pi = await stripe().paymentIntents.retrieve(paymentIntentId);
  if (pi.status === "requires_capture") {
    await stripe().paymentIntents.cancel(paymentIntentId); // release the card hold
  } else if (pi.status === "succeeded") {
    await stripe().refunds.create({ payment_intent: paymentIntentId });
  }
}

/**
 * Expire an open Checkout Session so a late payment can't sneak through.
 * Returns the PaymentIntent id if it turns out the customer already paid.
 */
async function expireCheckout(order: Order): Promise<{ alreadyPaid: string | null }> {
  if (isDemoPayments() || !order.checkout_session_id) return { alreadyPaid: null };
  try {
    await stripe().checkout.sessions.expire(order.checkout_session_id);
    return { alreadyPaid: null };
  } catch {
    // Expire fails if the session is already complete or expired — check which.
    const s = await stripe().checkout.sessions.retrieve(order.checkout_session_id);
    if (s.status === "complete" && s.payment_intent) {
      const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent.id;
      return { alreadyPaid: piId };
    }
    return { alreadyPaid: null };
  }
}

// ---------------------------------------------------------------------------
// Background sweep: release unpaid orders, send pickup reminders.
// Called by the cron endpoint and opportunistically when staff screens poll.
// ---------------------------------------------------------------------------

let lastSweep = 0;
let sweeping: Promise<SweepResult> | null = null;
type SweepResult = { released: number; reminded: number; confirmedLate: number };

export async function sweep(force = false): Promise<SweepResult> {
  if (!force && Date.now() - lastSweep < 5_000) return { released: 0, reminded: 0, confirmedLate: 0 };
  if (sweeping) return sweeping;
  lastSweep = Date.now();
  sweeping = doSweep().finally(() => (sweeping = null));
  return sweeping;
}

async function doSweep(): Promise<SweepResult> {
  const result: SweepResult = { released: 0, reminded: 0, confirmedLate: 0 };
  const nowMs = Date.now();

  for (const o of listOrders({ statuses: ["awaiting_payment"] })) {
    if (new Date(o.pay_by).getTime() > nowMs) {
      // Still inside the payment window: ask Stripe in case the webhook was missed.
      if (!isDemoPayments() && nowMs - new Date(o.created_at).getTime() > 10_000) {
        const synced = await syncCheckout(o.id);
        if (synced?.status === "confirmed") result.confirmedLate++;
      }
      continue;
    }
    const { alreadyPaid } = await expireCheckout(o);
    if (alreadyPaid) {
      await confirmOrder(o.id, { paymentIntentId: alreadyPaid, source: "sweep (webhook missed)" });
      result.confirmedLate++;
    } else if (await releaseOrder(o.id, "payment window expired")) {
      result.released++;
    }
  }

  const reminderCutoff = nowMs + config.reminderMinutes * 60_000;
  for (const o of listOrders({ statuses: ["confirmed", "ready"] })) {
    const pickup = new Date(o.pickup_at).getTime();
    if (o.reminder_sent_at || pickup < nowMs || pickup > reminderCutoff) continue;
    // Skip the reminder if they only just confirmed (they've just had a confirmation text).
    if (o.paid_at && nowMs - new Date(o.paid_at).getTime() < 10 * 60_000) continue;
    const claimed = updateOrder(o.id, { reminder_sent_at: new Date().toISOString() }, ["confirmed", "ready"]);
    if (claimed) {
      await notify("reminder", o);
      result.reminded++;
    }
  }
  return result;
}
