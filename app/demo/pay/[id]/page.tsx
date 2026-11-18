import { notFound } from "next/navigation";
import { config, isDemoPayments } from "@/lib/config";
import { getOrder } from "@/lib/db";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

// Stand-in for Stripe Checkout in demo mode.
export default async function DemoCheckout({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = getOrder(id);
  if (!o || !isDemoPayments()) notFound();
  return (
    <main className="customer">
      <div className="card stack">
        <div className="badge s-awaiting_payment" style={{ justifySelf: "start" }}>
          Demo checkout
        </div>
        <div>
          <p className="muted">{config.restaurantName}</p>
          <div className="preview-amount">{money(o.deposit_pence)}</div>
          <p className="muted small">
            {o.mode === "hold" ? "Card hold" : "Deposit"} for order #{o.code}
          </p>
        </div>
        <label>
          Card number
          <input defaultValue="4242 4242 4242 4242" readOnly />
        </label>
        <div className="field-row">
          <label>
            Expiry
            <input defaultValue="12 / 34" readOnly />
          </label>
          <label>
            CVC
            <input defaultValue="123" readOnly />
          </label>
        </div>
        <form method="post" action={`/api/public/demo/pay/${o.id}`}>
          <button className="btn btn-primary btn-lg" disabled={o.status !== "awaiting_payment"}>
            {o.status === "awaiting_payment" ? `Pay ${money(o.deposit_pence)}` : "Already processed"}
          </button>
        </form>
        <p className="small muted">
          This page replaces Stripe Checkout while no <code>STRIPE_SECRET_KEY</code> is set. No money moves.
        </p>
      </div>
    </main>
  );
}
