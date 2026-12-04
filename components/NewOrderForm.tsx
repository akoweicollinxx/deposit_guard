"use client";
import { useMemo, useRef, useState } from "react";
import { planDeposit, tierPct, type DepositChoice } from "@/lib/deposit";
import { fmtMoney, fmtWhen } from "@/lib/fmt";
import type { ClientSettings } from "@/lib/settings";
import type { ChannelChoice, Order } from "@/lib/db";

const CHANNEL_LABEL: Record<ChannelChoice, string> = { whatsapp: "WhatsApp", sms: "Text (SMS)", both: "Both" };
const CHANNEL_SAY: Record<ChannelChoice, string> = {
  whatsapp: "a WhatsApp message",
  sms: "a text",
  both: "a WhatsApp message and a text",
};

const pad = (n: number) => String(n).padStart(2, "0");
function toLocalInput(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function inMinutes(mins: number) {
  const d = new Date(Date.now() + mins * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return toLocalInput(d);
}

const QUICK_TIMES = [20, 30, 45, 60, 90];

export function NewOrderForm({ settings }: { settings: ClientSettings }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [items, setItems] = useState("");
  const [notes, setNotes] = useState("");
  const [total, setTotal] = useState("");
  const [pickup, setPickup] = useState(() => inMinutes(30));
  const [choice, setChoice] = useState<DepositChoice>("auto");
  const [channel, setChannel] = useState<ChannelChoice>(settings.defaultChannel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<Order | null>(null);
  const [copied, setCopied] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const totalPence = Math.round((Number(total) || 0) * 100);
  const plan = useMemo(
    () => planDeposit(totalPence, choice, { tiers: settings.tiers, minDepositPence: settings.minDepositPence }),
    [totalPence, choice, settings]
  );
  const autoPct = tierPct(totalPence, settings.tiers);
  const money = (p: number) => fmtMoney(p, settings.currency);

  const choices: { id: DepositChoice; label: string }[] = [
    { id: "auto", label: `Auto (${totalPence ? autoPct : "–"}%)` },
    { id: "10", label: "10%" },
    { id: "20", label: "20%" },
    { id: "50", label: "50%" },
    { id: "full", label: "Pay in full" },
    { id: "hold", label: "Card hold" },
  ];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/staff/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer_name: name,
          phone,
          items,
          notes,
          total: Number(total),
          pickup_at: new Date(pickup).toISOString(),
          deposit_choice: choice,
          channel,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Couldn't create the order");
      setSent(json.order);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setName("");
    setPhone("");
    setItems("");
    setNotes("");
    setTotal("");
    setPickup(inMinutes(30));
    setChoice("auto");
    setChannel(settings.defaultChannel);
    setSent(null);
    setCopied(false);
    setTimeout(() => nameRef.current?.focus(), 0);
  }

  if (sent) {
    const link = `${window.location.origin}/o/${sent.id}`;
    const confirmedNow = sent.status === "confirmed";
    return (
      <div className="card stack">
        <div className="big-status">
          <div className="icon">{confirmedNow ? "✅" : "📲"}</div>
          <h2>{confirmedNow ? "Order confirmed — no deposit needed" : `Payment link sent by ${sent.channel === "both" ? "WhatsApp and text" : CHANNEL_LABEL[sent.channel]}`}</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            Order <strong className="order-code">#{sent.code}</strong> for {sent.customer_name}, {sent.phone}
          </p>
        </div>
        {!confirmedNow && (
          <>
            <p>
              Tell the customer: <em>&ldquo;You&rsquo;ll get {CHANNEL_SAY[sent.channel]} now. Your order is held for {settings.holdMinutes} minutes —
              it goes to the kitchen as soon as the {sent.mode === "hold" ? "card is secured" : "deposit is paid"}.&rdquo;</em>
            </p>
            <dl className="kv">
              <dt>{sent.mode === "hold" ? "Card hold" : "Deposit"}</dt>
              <dd>{money(sent.deposit_pence)}</dd>
              <dt>Order total</dt>
              <dd>{money(sent.total_pence)}</dd>
              <dt>Must pay by</dt>
              <dd>{fmtWhen(sent.pay_by, settings.tz)}</dd>
            </dl>
            <div className="row">
              <input readOnly value={link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0 }} />
              <button
                type="button"
                className="btn btn-ghost"
                onClick={async () => {
                  await navigator.clipboard?.writeText(link);
                  setCopied(true);
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            {settings.demoPayments && (
              <a className="btn btn-ghost" href={link} target="_blank">
                Open customer page (demo)
              </a>
            )}
          </>
        )}
        <button className="btn btn-primary btn-lg" onClick={reset} autoFocus>
          Take next order
        </button>
      </div>
    );
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="field-row">
        <label>
          Customer name
          <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} autoFocus required autoComplete="off" />
        </label>
        <label>
          Mobile number
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            type="tel"
            inputMode="tel"
            placeholder="07…"
            required
            autoComplete="off"
          />
        </label>
      </div>

      <label>
        Order
        <textarea
          value={items}
          onChange={(e) => setItems(e.target.value)}
          placeholder={"2x jollof rice & chicken\n1x pepper soup"}
          required
        />
      </label>

      <div className="field-row">
        <label>
          Order total
          <div className="money-input">
            <span>£</span>
            <input value={total} onChange={(e) => setTotal(e.target.value)} type="number" step="0.01" min="0.5" inputMode="decimal" required />
          </div>
        </label>
        <label>
          Pickup time
          <input type="datetime-local" value={pickup} onChange={(e) => setPickup(e.target.value)} required />
        </label>
      </div>
      <div className="chips" aria-label="Quick pickup times">
        {QUICK_TIMES.map((m) => (
          <button type="button" key={m} className="chip" onClick={() => setPickup(inMinutes(m))}>
            +{m < 60 ? `${m} min` : `${m / 60}h`.replace(".5h", "½h")}
          </button>
        ))}
      </div>

      <label>
        Kitchen note <span className="hint">optional, e.g. allergies or &ldquo;extra spicy&rdquo;</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      <div className="stack" style={{ gap: 8 }}>
        <strong style={{ fontSize: "0.9rem" }}>Deposit</strong>
        <div className="chips">
          {choices.map((c) => (
            <button type="button" key={c.id} className="chip" aria-pressed={choice === c.id} onClick={() => setChoice(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {settings.whatsappEnabled && (
        <div className="stack" style={{ gap: 8 }}>
          <strong style={{ fontSize: "0.9rem" }}>Send link by</strong>
          <div className="chips">
            {(["whatsapp", "sms", "both"] as const).map((c) => (
              <button type="button" key={c} className="chip" aria-pressed={channel === c} onClick={() => setChannel(c)}>
                {CHANNEL_LABEL[c]}
              </button>
            ))}
          </div>
          {channel === "whatsapp" && settings.smsFallback && (
            <span className="small muted">If they&rsquo;re not on WhatsApp, it goes by text instead.</span>
          )}
        </div>
      )}

      <div className="preview">
        {totalPence > 0 ? (
          plan.amountPence === 0 ? (
            <p>
              <strong>No deposit needed</strong> for orders this size. It goes straight to the kitchen.
            </p>
          ) : (
            <>
              <div className="row">
                <div>
                  <div className="muted small">{plan.mode === "hold" ? "Held on card (charged at pickup)" : `Deposit to pay now (${plan.pct}%)`}</div>
                  <div className="preview-amount">{money(plan.amountPence)}</div>
                </div>
                <div className="spacer" />
                <dl className="kv" style={{ minWidth: 200 }}>
                  <dt>Order total</dt>
                  <dd>{money(totalPence)}</dd>
                  <dt>{plan.mode === "hold" ? "Charged at pickup" : "Due on collection"}</dt>
                  <dd>{money(plan.mode === "hold" ? totalPence : totalPence - plan.amountPence)}</dd>
                  <dt>Must pay within</dt>
                  <dd>{settings.holdMinutes} min</dd>
                </dl>
              </div>
            </>
          )
        ) : (
          <p className="muted">Enter the total to see the deposit.</p>
        )}
      </div>

      {error && <div className="error">{error}</div>}
      <button className="btn btn-primary btn-lg" disabled={busy}>
        {busy ? "Sending…" : plan.amountPence === 0 && totalPence > 0 ? "Confirm order" : "Send payment link"}
      </button>
    </form>
  );
}
