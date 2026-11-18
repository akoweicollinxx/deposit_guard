import { NextResponse } from "next/server";
import { config, isDemoPayments } from "@/lib/config";
import { getOrder } from "@/lib/db";
import { confirmOrder } from "@/lib/orders";

// Demo mode only: stands in for Stripe Checkout so the whole flow can be tried without keys.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isDemoPayments()) return NextResponse.json({ error: "Demo payments are disabled" }, { status: 404 });
  const { id } = await params;
  const order = getOrder(id);
  if (!order || Date.parse(order.pay_by) < Date.now()) return NextResponse.redirect(`${config.baseUrl}/o/${id}`, 303);
  await confirmOrder(id, { paymentIntentId: `demo_pi_${id}`, source: "demo payment" });
  return NextResponse.redirect(`${config.baseUrl}/o/${id}?paid=1`, 303);
}
