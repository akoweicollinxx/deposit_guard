// Plain-text message bodies. Used as the SMS text, as the WhatsApp text for the
// direct Twilio provider, and as "body" in the Make.com payload (SMS route + log).
// WhatsApp via Make uses Meta-approved templates instead — see docs/WHATSAPP_MAKE.md.
import { config } from "./config";
import type { Order } from "./db";
import { money, dayAndTime } from "./format";

const name = () => config.restaurantName;
const link = (o: Order) => `${config.baseUrl}/o/${o.id}`;

export function paymentRequestText(o: Order): string {
  const mins = Math.round((new Date(o.pay_by).getTime() - Date.now()) / 60000);
  const what =
    o.mode === "hold"
      ? `Please secure it with your card (${money(o.total_pence)} is held, not charged, until you collect)`
      : `Pay a ${money(o.deposit_pence)} deposit to confirm`;
  return `${name()}: hi ${o.customer_name}, your order #${o.code} (${money(o.total_pence)}) for ${dayAndTime(
    o.pickup_at
  )} is on hold. ${what} within ${mins} mins: ${link(o)}`;
}

export function confirmedText(o: Order): string {
  const balance = o.total_pence - (o.mode === "deposit" ? o.deposit_pence : 0);
  const pay =
    o.mode === "hold"
      ? `Your card will be charged ${money(o.total_pence)} when you collect.`
      : balance > 0
        ? `Balance of ${money(balance)} due on collection.`
        : `Fully paid.`;
  return `${name()}: order #${o.code} is confirmed and will be ready ${dayAndTime(o.pickup_at)}. ${pay} Details: ${link(o)}`;
}

export function releasedText(o: Order): string {
  return `${name()}: we didn't receive payment for order #${o.code}, so it has been released and won't be prepared. Call us${
    config.restaurantPhone ? ` on ${config.restaurantPhone}` : ""
  } if you still want it.`;
}

export function reminderText(o: Order): string {
  return `${name()}: reminder, order #${o.code} will be ready for collection ${dayAndTime(o.pickup_at)}. See you soon!`;
}

export function readyText(o: Order): string {
  return `${name()}: order #${o.code} is ready for collection.`;
}

export function cancelledText(o: Order, refunded: boolean): string {
  return `${name()}: order #${o.code} has been cancelled${refunded ? " and your payment refunded" : ""}. Sorry for any inconvenience.`;
}

export function kitchenText(o: Order): string {
  return `NEW #${o.code} for ${dayAndTime(o.pickup_at)} — ${o.customer_name}: ${o.items}${o.notes ? ` (Note: ${o.notes})` : ""}`;
}
