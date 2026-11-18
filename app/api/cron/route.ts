import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { sweep } from "@/lib/orders";

export const dynamic = "force-dynamic";

/**
 * Hit this every minute (Vercel Cron, cron-job.org, Make.com, a VPS crontab…).
 * Releases unpaid orders and sends pickup reminders even when no staff screen is open.
 * Auth: "Authorization: Bearer <CRON_SECRET>" or ?secret=<CRON_SECRET>.
 */
export async function GET(req: Request) {
  if (!config.cronSecret) return NextResponse.json({ error: "Set CRON_SECRET to enable" }, { status: 403 });
  const url = new URL(req.url);
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (bearer !== config.cronSecret && url.searchParams.get("secret") !== config.cronSecret) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }
  return NextResponse.json(await sweep(true));
}
