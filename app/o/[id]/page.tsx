import { notFound } from "next/navigation";
import { config, isDemoPayments } from "@/lib/config";
import { getOrder } from "@/lib/db";
import { syncCheckout } from "@/lib/orders";
import { dayAndTime, money } from "@/lib/format";
import { fmtTime } from "@/lib/fmt";

export const dynamic = "force-dynamic";

export const metadata = { robots: { index: false } };

export default async function CustomerOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; terms?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  // Coming back from Stripe Checkout: check with Stripe directly instead of waiting on the webhook.
  const o = sp.paid === "1" ? await syncCheckout(id) : getOrder(id);
  if (!o) notFound();

  const hold = o.mode === "hold";
  const balance = hold ? o.total_pence : o.total_pence - o.deposit_pence;
  const waitingForWebhook = o.status === "awaiting_payment" && sp.paid === "1";
  const expired = o.status === "awaiting_payment" && new Date(o.pay_by).getTime() < Date.now();

  return (
    <main className="customer">
      {waitingForWebhook && <meta httpEquiv="refresh" content="3" />}
      <div className="customer-brand">
        <h1>{config.restaurantName}</h1>
        <p className="muted">
          Order <span className="order-code">#{o.code}</span>
        </p>
      </div>

      <div className="card stack">
        {o.status === "awaiting_payment" && !waitingForWebhook && !expired && (
          <>
            <div>
              <h2>Hi {o.customer_name}, your order is on hold</h2>
              <p className="muted" style={{ marginTop: 4 }}>
                {hold ? "Secure it with your card" : "Pay the deposit"} by <strong>{fmtTime(o.pay_by, config.timezone)}</strong> and
                we&rsquo;ll start preparing it. Unpaid orders are released automatically.
              </p>
            </div>
            <OrderSummary o={o} />
            <form method="post" action={`/api/public/orders/${o.id}/pay`} className="stack">
              <div className="terms">
                <strong>Before you pay</strong>
                <ul>
                  {hold ? (
                    <>
                      <li>
                        We&rsquo;ll <strong>hold {money(o.total_pence)}</strong> on your card. You&rsquo;re not charged until you collect.
                      </li>
                      <li>
                        If you don&rsquo;t collect, we&rsquo;ll charge{" "}
                        {config.noShowCapturePct === 100 ? "the full amount" : `${config.noShowCapturePct}% of the order`}, because
                        the food will already have been made.
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        Your <strong>{money(o.deposit_pence)} deposit</strong> comes off the bill.{" "}
                        {balance > 0 ? `You pay the remaining ${money(balance)} when you collect.` : ""}
                      </li>
                      <li>If you don&rsquo;t collect, the deposit isn&rsquo;t refunded, because the food will already have been made.</li>
                    </>
                  )}
                  <li>If we have to cancel, you get a full refund.</li>
                  {config.restaurantPhone && <li>Questions? Call {config.restaurantPhone}.</li>}
                </ul>
              </div>
              <label className="check">
                <input type="checkbox" name="agree" required />
                <span>I agree to these terms</span>
              </label>
              {sp.terms === "1" && <div className="error">Please tick the box to agree to the terms.</div>}
              <button className="btn btn-primary btn-lg">
                {hold ? `Secure order with card` : `Pay ${money(o.deposit_pence)} deposit`}
              </button>
              <p className="small muted" style={{ textAlign: "center" }}>
                {isDemoPayments() ? "Demo mode: no real payment is taken." : "Secure payment by Stripe."}
              </p>
            </form>
          </>
        )}

        {waitingForWebhook && (
          <Status icon="⏳" title="Confirming your payment…" text="This takes a few seconds. The page will update by itself." />
        )}

        {expired && !waitingForWebhook && (
          <Status icon="⌛" title="Payment time has run out" text={`Call ${config.restaurantName}${config.restaurantPhone ? ` on ${config.restaurantPhone}` : ""} if you still want this order.`} />
        )}

        {(o.status === "confirmed" || o.status === "ready") && (
          <>
            <Status
              icon={o.status === "ready" ? "🛍️" : "✅"}
              title={o.status === "ready" ? "Your order is ready" : "Order confirmed"}
              text={`Collect ${dayAndTime(o.pickup_at)}. Show order #${o.code} at the counter.`}
            />
            <OrderSummary o={o} />
            <div className="notice">
              {hold
                ? `Your card will be charged ${money(o.total_pence)} when you collect.`
                : balance > 0
                  ? `Deposit paid. ${money(balance)} is due when you collect.`
                  : "Paid in full."}
            </div>
          </>
        )}

        {o.status === "collected" && <Status icon="🙌" title="Collected. Enjoy your meal!" text="Thanks for ordering with us." />}
        {o.status === "no_show" && (
          <Status icon="ℹ️" title="This order wasn't collected" text="As agreed, the deposit has been kept. Get in touch if something went wrong." />
        )}
        {o.status === "released" && (
          <Status
            icon="⌛"
            title="This order was released"
            text={`We didn't receive payment in time, so it wasn't prepared. Call us${config.restaurantPhone ? ` on ${config.restaurantPhone}` : ""} to order again.`}
          />
        )}
        {o.status === "cancelled" && (
          <Status icon="✖️" title="This order was cancelled" text={o.paid_at ? "Your payment has been refunded." : "No payment was taken."} />
        )}
      </div>
    </main>
  );
}

function Status({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="big-status stack" style={{ gap: 6 }}>
      <div className="icon">{icon}</div>
      <h2>{title}</h2>
      <p className="muted">{text}</p>
    </div>
  );
}

function OrderSummary({ o }: { o: NonNullable<ReturnType<typeof getOrder>> }) {
  return (
    <div className="preview stack" style={{ gap: 10 }}>
      <div className="order-items">{o.items}</div>
      <dl className="kv">
        <dt>Pickup</dt>
        <dd>{dayAndTime(o.pickup_at)}</dd>
        <dt>Order total</dt>
        <dd>{money(o.total_pence)}</dd>
        <dt>{o.mode === "hold" ? "Held on card" : "Deposit"}</dt>
        <dd>{money(o.deposit_pence)}</dd>
      </dl>
    </div>
  );
}
