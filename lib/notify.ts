import { config } from "./config";
import { saveMessage, type Channel, type ChannelChoice, type Order } from "./db";
import { money, dayAndTime } from "./format";
import { normalisePhone } from "./phone";
import {
  cancelledText,
  confirmedText,
  kitchenText,
  paymentRequestText,
  readyText,
  releasedText,
  reminderText,
} from "./templates";

export type NotifyEvent =
  | "payment_request"
  | "hold_request"
  | "confirmed"
  | "reminder"
  | "ready"
  | "released"
  | "cancelled"
  | "kitchen_new_order";

export const channelsFor = (choice: ChannelChoice): Channel[] => (choice === "both" ? ["whatsapp", "sms"] : [choice]);

/**
 * Tell the customer (or kitchen) that something happened to an order, on the
 * order's chosen channel(s). Never throws: a failed message must not break the order flow.
 */
export async function notify(event: NotifyEvent, order: Order, extra: { refunded?: boolean } = {}): Promise<void> {
  const kitchen = event === "kitchen_new_order";
  if (kitchen && !config.kitchenPhone) return;
  const to = kitchen ? (normalisePhone(config.kitchenPhone) ?? config.kitchenPhone) : order.phone;
  const channels: Channel[] = kitchen ? [config.kitchenChannel] : channelsFor(order.channel);
  const body = textFor(event, order, extra);

  try {
    if (config.messagingProvider === "make") return await viaMake(event, order, to, channels, body, extra);
    if (config.messagingProvider === "twilio") return await viaTwilio(event, order, to, channels, body);
    for (const ch of channels) {
      saveMessage({ order_id: order.id, to_phone: to, body, kind: event, channel: ch, delivery: "demo" });
      console.log(`[notify:demo] ${ch} → ${to}: ${body}`);
    }
  } catch (err) {
    console.error(`[notify] ${event} for #${order.code} failed`, err);
    for (const ch of channels) {
      saveMessage({ order_id: order.id, to_phone: to, body, kind: event, channel: ch, delivery: `error:${(err as Error).message}` });
    }
  }
}

function textFor(event: NotifyEvent, o: Order, extra: { refunded?: boolean }): string {
  switch (event) {
    case "payment_request":
    case "hold_request":
      return paymentRequestText(o);
    case "confirmed":
      return confirmedText(o);
    case "reminder":
      return reminderText(o);
    case "ready":
      return readyText(o);
    case "released":
      return releasedText(o);
    case "cancelled":
      return cancelledText(o, !!extra.refunded);
    case "kitchen_new_order":
      return kitchenText(o);
  }
}

// ---------------------------------------------------------------------------
// Make.com: one webhook call per event; the scenario sends WhatsApp templates
// and/or SMS based on `channels`, and falls back to SMS when WhatsApp fails.
// ---------------------------------------------------------------------------

export function makePayload(
  event: NotifyEvent,
  o: Order,
  to: string,
  channels: Channel[],
  body: string,
  extra: { refunded?: boolean } = {}
) {
  const balance = o.mode === "hold" ? o.total_pence : o.total_pence - o.deposit_pence;
  return {
    event,
    sent_at: new Date().toISOString(),
    channels,
    sms_fallback: config.smsFallback && channels.includes("whatsapp") && !channels.includes("sms"),
    to: to.replace(/^\+/, ""), // WhatsApp Cloud API format
    to_e164: to, // SMS format
    restaurant: { name: config.restaurantName, phone: config.restaurantPhone },
    order: {
      id: o.id,
      code: o.code,
      customer_name: o.customer_name,
      items: o.items,
      notes: o.notes,
      mode: o.mode,
      total: money(o.total_pence),
      deposit: money(o.deposit_pence),
      balance_due: o.mode === "hold" ? `${money(balance)}, charged to your held card` : money(balance),
      pickup_text: dayAndTime(o.pickup_at),
      pay_within_minutes: Math.max(0, Math.round((new Date(o.pay_by).getTime() - Date.now()) / 60_000)),
      link: `${config.baseUrl}/o/${o.id}`,
      cancel_note:
        event === "cancelled" ? (extra.refunded ? "Your payment has been refunded." : "No payment was taken.") : undefined,
    },
    body,
  };
}

async function viaMake(
  event: NotifyEvent,
  o: Order,
  to: string,
  channels: Channel[],
  body: string,
  extra: { refunded?: boolean }
) {
  const payload = makePayload(event, o, to, channels, body, extra);
  let delivery = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(config.makeWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      delivery = res.ok ? `make:${res.status}` : `error:make ${res.status}`;
      if (res.ok) break;
    } catch (err) {
      delivery = `error:make ${(err as Error).message}`;
    }
  }
  for (const ch of channels) saveMessage({ order_id: o.id, to_phone: to, body, kind: event, channel: ch, delivery });
}

// ---------------------------------------------------------------------------
// Twilio direct. SMS works out of the box. WhatsApp free text only reaches people
// inside a 24h reply window (or the Twilio sandbox) — for business-initiated
// WhatsApp in production use the Make provider with approved templates.
// ---------------------------------------------------------------------------

async function viaTwilio(event: NotifyEvent, o: Order, to: string, channels: Channel[], body: string) {
  for (const ch of channels) {
    const result = await twilioSend(ch, to, body);
    saveMessage({ order_id: o.id, to_phone: to, body, kind: event, channel: ch, delivery: result });
    const failed = result.startsWith("error");
    if (failed && ch === "whatsapp" && config.smsFallback && !channels.includes("sms")) {
      const fb = await twilioSend("sms", to, body);
      saveMessage({ order_id: o.id, to_phone: to, body, kind: event, channel: "sms", delivery: `fallback ${fb}` });
    }
  }
}

async function twilioSend(channel: Channel, to: string, body: string): Promise<string> {
  const from = channel === "whatsapp" ? config.twilioWhatsappFrom : config.twilioFrom;
  if (!from) return `error:no ${channel === "whatsapp" ? "TWILIO_WHATSAPP_FROM" : "TWILIO_FROM"} set`;
  const prefix = channel === "whatsapp" ? "whatsapp:" : "";
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.twilioSid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${config.twilioSid}:${config.twilioToken}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: prefix + to, From: prefix + from, Body: body }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    return res.ok ? `twilio:${json.sid}` : `error:${json.message ?? res.status}`;
  } catch (err) {
    return `error:${(err as Error).message}`;
  }
}
