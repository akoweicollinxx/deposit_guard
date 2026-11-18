import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { getOrder, logEvent, updateOrder } from "@/lib/db";

// The customer ticks "I agree to the deposit terms" on /o/[id] and is sent to checkout.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const form = await req.formData();
  const back = `${config.baseUrl}/o/${id}`;
  const order = getOrder(id);
  if (!order) return NextResponse.redirect(back, 303);
  if (form.get("agree") !== "on") return NextResponse.redirect(`${back}?terms=1`, 303);
  if (order.status !== "awaiting_payment" || !order.checkout_url || Date.parse(order.pay_by) < Date.now()) return NextResponse.redirect(back, 303);

  if (!order.terms_accepted_at) {
    updateOrder(id, { terms_accepted_at: new Date().toISOString() });
    logEvent(id, "terms_accepted", req.headers.get("user-agent")?.slice(0, 200) ?? "");
  }
  return NextResponse.redirect(order.checkout_url, 303);
}
