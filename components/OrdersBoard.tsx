"use client";
import { useState } from "react";
import type { Order } from "@/lib/db";
import { fmtCountdown, fmtMoney, fmtTime, fmtWhen, STATUS_LABEL } from "@/lib/fmt";
import type { ClientSettings } from "@/lib/settings";
import { runAction, useNow, useOrders } from "./useOrders";

const DONE = ["collected", "no_show", "released", "cancelled"];

export function OrdersBoard({ settings }: { settings: ClientSettings }) {
  const { orders, messages, loaded, offline, refresh } = useOrders();
  const now = useNow();
  const [error, setError] = useState("");
  const money = (p: number) => fmtMoney(p, settings.currency);

  const awaiting = orders.filter((o) => o.status === "awaiting_payment").sort(by("pay_by"));
  const active = orders.filter((o) => o.status === "confirmed" || o.status === "ready").sort(by("pickup_at"));
  const done = orders.filter((o) => DONE.includes(o.status)).sort(by("updated_at")).reverse();

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const today = orders.filter((o) => new Date(o.created_at) >= startOfDay);
  const secured = today.reduce((sum, o) => sum + (o.captured_pence ?? 0), 0);
  const noShows = today.filter((o) => o.status === "no_show");
  const released = today.filter((o) => o.status === "released");

  async function act(o: Order, action: string) {
    setError("");
    const err = await runAction(o.id, action);
    if (err) setError(`#${o.code}: ${err}`);
    refresh();
  }

  return (
    <>
      <div className="stats">
        <Stat label="Orders today" value={String(today.length)} />
        <Stat label="Money secured today" value={money(secured)} />
        <Stat label="No-shows covered" value={`${noShows.length} · ${money(noShows.reduce((s, o) => s + (o.captured_pence ?? 0), 0))}`} />
        <Stat label="Unpaid, never cooked" value={`${released.length} · ${money(released.reduce((s, o) => s + o.total_pence, 0))}`} />
      </div>

      {offline && <div className="error" style={{ marginBottom: 12 }}>Can&rsquo;t reach the server, retrying…</div>}
      {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="grid-3">
        <section>
          <div className="col-head">
            <h2>Awaiting deposit</h2>
            <span className="count">{awaiting.length}</span>
          </div>
          {awaiting.length === 0 && <div className="empty">{loaded ? "Nothing waiting on payment" : "Loading…"}</div>}
          {awaiting.map((o) => {
            const left = new Date(o.pay_by).getTime() - now;
            return (
              <OrderCard key={o.id} o={o} settings={settings}>
                <div className="order-meta">
                  <span>
                    Pays {money(o.deposit_pence)} {o.mode === "hold" ? "(hold)" : ""}
                  </span>
                  <span>
                    Releases in <span className={`countdown ${left < 5 * 60_000 ? "late" : ""}`}>{fmtCountdown(Math.max(0, left))}</span>
                  </span>
                </div>
                <div className="order-actions">
                  <ActionButton onClick={() => act(o, "resend_link")}>Resend link</ActionButton>
                  <ActionButton danger confirm onClick={() => act(o, "cancel")}>
                    Cancel
                  </ActionButton>
                </div>
              </OrderCard>
            );
          })}
        </section>

        <section>
          <div className="col-head">
            <h2>Confirmed</h2>
            <span className="count">{active.length}</span>
          </div>
          {active.length === 0 && <div className="empty">{loaded ? "No confirmed orders yet" : "Loading…"}</div>}
          {active.map((o) => {
            const balance = o.mode === "hold" ? o.total_pence : o.total_pence - o.deposit_pence;
            return (
              <OrderCard key={o.id} o={o} settings={settings}>
                <div className="order-meta">
                  <span>
                    {o.mode === "hold" ? `Card held: ${money(o.total_pence)}` : `Deposit paid: ${money(o.deposit_pence)}`}
                  </span>
                  <strong style={{ color: "var(--ink)" }}>
                    {o.mode === "hold" ? "Charge on collection" : balance > 0 ? `Take ${money(balance)} at pickup` : "Fully paid"}
                  </strong>
                </div>
                <div className="order-actions">
                  {o.status === "confirmed" && <ActionButton onClick={() => act(o, "ready")}>Ready</ActionButton>}
                  <ActionButton ok onClick={() => act(o, "collected")}>
                    Collected
                  </ActionButton>
                  <ActionButton danger confirm onClick={() => act(o, "no_show")}>
                    No-show
                  </ActionButton>
                  <ActionButton danger confirm onClick={() => act(o, "cancel")}>
                    Cancel &amp; refund
                  </ActionButton>
                </div>
              </OrderCard>
            );
          })}
        </section>

        <section>
          <div className="col-head">
            <h2>Finished</h2>
            <span className="count">{done.length}</span>
          </div>
          {done.length === 0 && <div className="empty">{loaded ? "Nothing finished in the last 24h" : "Loading…"}</div>}
          {done.slice(0, 25).map((o) => (
            <OrderCard key={o.id} o={o} settings={settings}>
              <div className="order-meta">
                {o.status === "no_show" && <span>Kept {money(o.captured_pence ?? 0)}</span>}
                {o.status === "collected" && <span>Total {money(o.total_pence)}</span>}
                {o.status === "released" && <span>Never paid, never cooked</span>}
                {o.status === "cancelled" && <span>{o.paid_at ? "Refunded" : "Cancelled before payment"}</span>}
                <span>· {fmtTime(o.updated_at, settings.tz)}</span>
              </div>
            </OrderCard>
          ))}
        </section>
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <div className="card-title">
          <h2>Messages</h2>
          <span className="muted small">{settings.demoSms ? "Demo mode: these are logged, not sent" : "Latest 30"}</span>
        </div>
        {messages.length === 0 && <div className="empty">No messages yet</div>}
        {messages.map((m) => (
          <div className="msg" key={m.id}>
            <div className="msg-head">
              <span>{fmtTime(m.at, settings.tz)}</span>
              <span className={`chan chan-${m.channel}`}>{m.channel === "whatsapp" ? "WhatsApp" : "SMS"}</span>
              <span>→ {m.to_phone}</span>
              <span>{m.kind.replaceAll("_", " ")}</span>
              {m.delivery.startsWith("fallback") && <span>fallback</span>}
              {m.delivery.startsWith("error") && <span style={{ color: "var(--bad)" }}>{m.delivery}</span>}
            </div>
            <div>{m.body}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function by<K extends keyof Order>(k: K) {
  return (a: Order, b: Order) => String(a[k]).localeCompare(String(b[k]));
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}

function OrderCard({ o, settings, children }: { o: Order; settings: ClientSettings; children?: React.ReactNode }) {
  return (
    <article className="order">
      <div className="order-top">
        <span className="order-code">#{o.code}</span>
        <strong>{o.customer_name}</strong>
        <span className="spacer" />
        <span className={`badge s-${o.status}`}>{STATUS_LABEL[o.status]}</span>
      </div>
      <div className="order-meta">
        <span>Pickup {fmtWhen(o.pickup_at, settings.tz)}</span>
        <a href={`tel:${o.phone}`}>{o.phone}</a>
        <span title="Messaging channel">{o.channel === "both" ? "WhatsApp + SMS" : o.channel === "whatsapp" ? "WhatsApp" : "SMS"}</span>
        <span>{fmtMoney(o.total_pence, settings.currency)}</span>
      </div>
      <div className="order-items">{o.items}</div>
      {o.notes && <div className="small" style={{ color: "var(--warn)" }}>Note: {o.notes}</div>}
      {children}
    </article>
  );
}

function ActionButton({
  children,
  onClick,
  danger,
  ok,
  confirm,
}: {
  children: React.ReactNode;
  onClick: () => Promise<void>;
  danger?: boolean;
  ok?: boolean;
  confirm?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const cls = `btn btn-sm ${danger ? "btn-bad" : ok ? "btn-ok" : "btn-ghost"}`;
  return (
    <button
      className={cls}
      disabled={busy}
      onBlur={() => setArmed(false)}
      onClick={async () => {
        // Destructive actions need a second tap — no pop-up dialogs on a busy tablet.
        if (confirm && !armed) {
          setArmed(true);
          setTimeout(() => setArmed(false), 4000);
          return;
        }
        setBusy(true);
        await onClick();
        setBusy(false);
        setArmed(false);
      }}
    >
      {busy ? "…" : armed ? "Tap again to confirm" : children}
    </button>
  );
}
