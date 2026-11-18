"use client";
import { useEffect, useRef, useState } from "react";
import { fmtTime, fmtWhen } from "@/lib/fmt";
import type { ClientSettings } from "@/lib/settings";
import { runAction, useNow, useOrders } from "./useOrders";

export function KitchenBoard({ settings }: { settings: ClientSettings }) {
  const { orders, loaded, refresh } = useOrders(5000);
  const now = useNow(15_000);
  const [sound, setSound] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const audio = useRef<AudioContext | null>(null);

  const tickets = orders
    .filter((o) => o.status === "confirmed" || o.status === "ready")
    .sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));

  // Chime when a newly paid order arrives.
  useEffect(() => {
    if (!loaded) return;
    const ids = new Set(tickets.map((t) => t.id));
    if (seen.current && sound && audio.current) {
      const fresh = [...ids].some((id) => !seen.current!.has(id));
      if (fresh) chime(audio.current);
    }
    seen.current = ids;
  }, [tickets, loaded, sound]);

  return (
    <div className="kitchen">
      <header className="topbar" style={{ background: "#000" }}>
        <div className="brand">
          <span className="brand-mark">£</span>Kitchen <small>{settings.restaurantName}</small>
        </div>
        <nav className="nav">
          <button
            onClick={() => {
              audio.current ??= new AudioContext();
              setSound((s) => !s);
            }}
            style={{ color: sound ? "#fff" : undefined }}
          >
            {sound ? "🔔 Sound on" : "🔕 Tap for sound"}
          </button>
          <a href="/orders">Orders</a>
        </nav>
      </header>
      <main className="shell" style={{ paddingTop: 20 }}>
        <p style={{ color: "#a69c8f", marginBottom: 16 }}>
          Only paid orders show here. Cook in pickup order. {tickets.length} to go.
        </p>
        {loaded && tickets.length === 0 && (
          <div className="empty" style={{ borderColor: "#3a332b", color: "#a69c8f" }}>
            No paid orders right now
          </div>
        )}
        <div className="tickets">
          {tickets.map((o) => {
            const mins = (new Date(o.pickup_at).getTime() - now) / 60_000;
            const cls = o.status === "ready" ? "is-ready" : mins < 0 ? "overdue" : mins < 15 ? "soon" : "";
            return (
              <article key={o.id} className={`ticket ${cls}`}>
                <div className="row">
                  <div className="ticket-time">{fmtTime(o.pickup_at, settings.tz)}</div>
                  <span className="spacer" />
                  <span className="order-code" style={{ fontSize: "1.1rem" }}>
                    #{o.code}
                  </span>
                </div>
                <div className="muted small">
                  {o.customer_name} ·{" "}
                  {mins < 0 ? `${Math.round(-mins)} min late` : mins <= 180 ? `in ${Math.round(mins)} min` : fmtWhen(o.pickup_at, settings.tz)}
                </div>
                <div className="ticket-items">{o.items}</div>
                {o.notes && <div className="ticket-note">⚠ {o.notes}</div>}
                {o.status === "confirmed" ? (
                  <button
                    className="btn btn-ok btn-lg"
                    onClick={async () => {
                      await runAction(o.id, "ready");
                      refresh();
                    }}
                  >
                    Mark ready
                  </button>
                ) : (
                  <div className="badge s-ready" style={{ justifySelf: "start" }}>
                    Ready, waiting for pickup
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}

function chime(ctx: AudioContext) {
  const t = ctx.currentTime;
  [880, 1320].forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.18);
    o.stop(t + i * 0.18 + 0.4);
  });
}
