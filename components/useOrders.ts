"use client";
import { useCallback, useEffect, useState } from "react";
import type { Message, Order } from "@/lib/db";

/** Polls the staff orders endpoint. Polling also drives the server-side sweep (expiry + reminders). */
export function useOrders(intervalMs = 4000) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/staff/orders", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login?next=" + encodeURIComponent(window.location.pathname);
        return;
      }
      const json = await res.json();
      setOrders(json.orders);
      setMessages(json.messages);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, intervalMs);
    return () => clearInterval(t);
  }, [refresh, intervalMs]);

  return { orders, messages, loaded, offline, refresh };
}

/** Re-render every second for countdowns. */
export function useNow(tickMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}

export async function runAction(orderId: string, action: string): Promise<string | null> {
  const res = await fetch(`/api/staff/orders/${orderId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
  if (res.ok) return null;
  const json = await res.json().catch(() => ({}));
  return json.error ?? "Action failed";
}
