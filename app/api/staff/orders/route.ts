import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { listMessages, listOrders } from "@/lib/db";
import { OrderError, placeOrder, sweep } from "@/lib/orders";

export const dynamic = "force-dynamic";

/** Orders for the staff screens: everything picked up / created in the last 24h plus anything upcoming. */
export async function GET() {
  await sweep();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  return NextResponse.json({ orders: listOrders({ sinceIso: since }), messages: listMessages(30) });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const order = await placeOrder(body);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message ?? "Invalid order" }, { status: 400 });
    }
    if (err instanceof OrderError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong creating the order" }, { status: 500 });
  }
}
