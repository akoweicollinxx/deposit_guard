import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { config } from "@/lib/config";
import { forgetWebhook, getOrder, getOrderBySession, markWebhookProcessed } from "@/lib/db";
import { confirmOrder, releaseOrder } from "@/lib/orders";
import { stripe } from "@/lib/stripe";

export const dynamic = "force-dynamic";

// Listen for: checkout.session.completed, checkout.session.expired
export async function POST(req: Request) {
  if (!config.stripeSecretKey || !config.stripeWebhookSecret) {
    return NextResponse.json({ error: "Stripe is not configured" }, { status: 400 });
  }
  const sig = req.headers.get("stripe-signature");
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, sig ?? "", config.stripeWebhookSecret);
  } catch (err) {
    return NextResponse.json({ error: `Bad signature: ${(err as Error).message}` }, { status: 400 });
  }

  if (!markWebhookProcessed(event.id)) return NextResponse.json({ received: true, duplicate: true });

  try {
    if (event.type === "checkout.session.completed") {
      const s = event.data.object;
      const order = findOrder(s);
      const piId = typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id;
      if (order && piId) {
        // Deposit mode: PI is "succeeded". Card-hold mode: PI is "requires_capture".
        const pi = await stripe().paymentIntents.retrieve(piId);
        if (pi.status === "succeeded" || pi.status === "requires_capture") {
          await confirmOrder(order.id, { paymentIntentId: piId, source: `stripe ${pi.status}` });
        }
      }
    } else if (event.type === "checkout.session.expired") {
      const order = findOrder(event.data.object);
      if (order) await releaseOrder(order.id, "stripe checkout expired");
    }
  } catch (err) {
    console.error("[webhook] handler error", err);
    // 500 makes Stripe retry later; un-mark so the retry is processed.
    forgetWebhook(event.id);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}

function findOrder(s: Stripe.Checkout.Session) {
  const id = s.metadata?.order_id;
  return (id && getOrder(id)) || getOrderBySession(s.id);
}
