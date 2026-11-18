import { NextResponse } from "next/server";
import { getOrder, listEvents, listMessages } from "@/lib/db";
import { OrderError, staffAction, type StaffAction } from "@/lib/orders";

export const dynamic = "force-dynamic";

const ACTIONS: StaffAction[] = ["ready", "collected", "no_show", "cancel", "resend_link"];

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = getOrder(id);
  if (!order) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ order, events: listEvents(id), messages: listMessages(50, id) });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { action } = (await req.json().catch(() => ({}))) as { action?: StaffAction };
  if (!action || !ACTIONS.includes(action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  try {
    const order = await staffAction(id, action);
    return NextResponse.json({ order });
  } catch (err) {
    if (err instanceof OrderError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: `Couldn't complete that: ${(err as Error).message}` }, { status: 500 });
  }
}
