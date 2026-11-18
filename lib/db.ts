import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config";

// Small repository layer over SQLite (Node's built-in driver, no native deps).
// To move to Postgres later, re-implement the functions in this file only.

export type OrderStatus =
  | "awaiting_payment" // link sent, waiting for the customer
  | "confirmed" // deposit paid / card held — kitchen can cook
  | "ready" // kitchen marked it ready
  | "collected" // customer picked up
  | "no_show" // customer never came; deposit kept / hold captured
  | "released" // customer never paid; order dropped automatically
  | "cancelled"; // restaurant cancelled; deposit refunded

export type PaymentMode = "deposit" | "hold";

/** How the customer is messaged. */
export type ChannelChoice = "whatsapp" | "sms" | "both";
export type Channel = "whatsapp" | "sms";

export type Order = {
  id: string; // unguessable id used in customer links
  code: string; // short code staff and customers read out, e.g. "K7Q2"
  created_at: string;
  customer_name: string;
  phone: string;
  items: string;
  notes: string;
  total_pence: number;
  deposit_pence: number; // amount charged now (deposit mode) or held (hold mode)
  deposit_pct: number;
  mode: PaymentMode;
  channel: ChannelChoice;
  pickup_at: string;
  status: OrderStatus;
  pay_by: string; // when an unpaid order is released
  checkout_session_id: string | null;
  checkout_url: string | null;
  payment_intent_id: string | null;
  paid_at: string | null;
  captured_pence: number | null;
  terms_accepted_at: string | null;
  reminder_sent_at: string | null;
  updated_at: string;
};

export type Message = {
  id: number;
  order_id: string | null;
  at: string;
  to_phone: string;
  body: string;
  kind: string;
  channel: Channel;
  delivery: string; // "twilio:<sid>", "make:<status>", "demo", "fallback", or "error:<msg>"
};

export type OrderEvent = { id: number; order_id: string; at: string; type: string; detail: string };

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (db) return db;
  const file = path.resolve(config.databasePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      items TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      total_pence INTEGER NOT NULL,
      deposit_pence INTEGER NOT NULL,
      deposit_pct INTEGER NOT NULL,
      mode TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      pickup_at TEXT NOT NULL,
      status TEXT NOT NULL,
      pay_by TEXT NOT NULL,
      checkout_session_id TEXT,
      checkout_url TEXT,
      payment_intent_id TEXT,
      paid_at TEXT,
      captured_pence INTEGER,
      terms_accepted_at TEXT,
      reminder_sent_at TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_pickup ON orders(pickup_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_session ON orders(checkout_session_id);
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT,
      at TEXT NOT NULL,
      to_phone TEXT NOT NULL,
      body TEXT NOT NULL,
      kind TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'sms',
      delivery TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      at TEXT NOT NULL,
      type TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS processed_webhooks (
      event_id TEXT PRIMARY KEY,
      at TEXT NOT NULL
    );
  `);
  // Migrations for databases created before a column existed.
  addColumnIfMissing(db, "orders", "channel", "TEXT NOT NULL DEFAULT 'whatsapp'");
  addColumnIfMissing(db, "messages", "channel", "TEXT NOT NULL DEFAULT 'sms'");
  return db;
}

function addColumnIfMissing(d: DatabaseSync, table: string, column: string, ddl: string) {
  const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}

const now = () => new Date().toISOString();

function shortCode(): string {
  // No 0/O/1/I to avoid confusion when read out over the phone.
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(4);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export type NewOrder = Pick<
  Order,
  "customer_name" | "phone" | "items" | "notes" | "total_pence" | "deposit_pence" | "deposit_pct" | "mode" | "channel" | "pickup_at" | "pay_by"
>;

export function createOrder(input: NewOrder): Order {
  const d = getDb();
  const id = crypto.randomBytes(12).toString("base64url");
  const ts = now();
  d.prepare(
    `INSERT INTO orders (id, code, created_at, customer_name, phone, items, notes, total_pence, deposit_pence,
      deposit_pct, mode, channel, pickup_at, status, pay_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?)`
  ).run(
    id,
    shortCode(),
    ts,
    input.customer_name,
    input.phone,
    input.items,
    input.notes,
    input.total_pence,
    input.deposit_pence,
    input.deposit_pct,
    input.mode,
    input.channel,
    input.pickup_at,
    input.pay_by,
    ts
  );
  logEvent(id, "created", `${input.mode} ${input.deposit_pence}p of ${input.total_pence}p`);
  return getOrder(id)!;
}

export function getOrder(id: string): Order | null {
  const row = getDb().prepare(`SELECT * FROM orders WHERE id = ?`).get(id);
  return (row as Order | undefined) ?? null;
}

export function getOrderBySession(sessionId: string): Order | null {
  const row = getDb().prepare(`SELECT * FROM orders WHERE checkout_session_id = ?`).get(sessionId);
  return (row as Order | undefined) ?? null;
}

export function listOrders(opts: { statuses?: OrderStatus[]; sinceIso?: string; limit?: number } = {}): Order[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.statuses?.length) {
    where.push(`status IN (${opts.statuses.map(() => "?").join(",")})`);
    args.push(...opts.statuses);
  }
  if (opts.sinceIso) {
    where.push(`(pickup_at >= ? OR created_at >= ?)`);
    args.push(opts.sinceIso, opts.sinceIso);
  }
  const sql = `SELECT * FROM orders ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY pickup_at ASC LIMIT ${Math.min(opts.limit ?? 500, 2000)}`;
  return getDb().prepare(sql).all(...args) as Order[];
}

type Patch = Partial<Omit<Order, "id" | "code" | "created_at">>;

/**
 * Update an order. If `fromStatuses` is given the update only happens when the
 * order is currently in one of them (prevents races, e.g. webhook vs. expiry sweep).
 * Returns the updated order, or null if the guard didn't match.
 */
export function updateOrder(id: string, patch: Patch, fromStatuses?: OrderStatus[]): Order | null {
  const keys = Object.keys(patch) as (keyof Patch)[];
  const sets = [...keys.map((k) => `${k} = ?`), "updated_at = ?"];
  const args: (string | number | null)[] = [...keys.map((k) => (patch[k] ?? null) as string | number | null), now()];
  let sql = `UPDATE orders SET ${sets.join(", ")} WHERE id = ?`;
  args.push(id);
  if (fromStatuses?.length) {
    sql += ` AND status IN (${fromStatuses.map(() => "?").join(",")})`;
    args.push(...fromStatuses);
  }
  const res = getDb().prepare(sql).run(...args);
  if (Number(res.changes) === 0) return null;
  return getOrder(id);
}

export function logEvent(orderId: string, type: string, detail = "") {
  getDb().prepare(`INSERT INTO order_events (order_id, at, type, detail) VALUES (?, ?, ?, ?)`).run(orderId, now(), type, detail);
}

export function listEvents(orderId: string): OrderEvent[] {
  return getDb().prepare(`SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC`).all(orderId) as OrderEvent[];
}

export function saveMessage(m: Omit<Message, "id" | "at">) {
  getDb()
    .prepare(`INSERT INTO messages (order_id, at, to_phone, body, kind, channel, delivery) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(m.order_id, now(), m.to_phone, m.body, m.kind, m.channel, m.delivery);
}

export function listMessages(limit = 50, orderId?: string): Message[] {
  if (orderId) {
    return getDb().prepare(`SELECT * FROM messages WHERE order_id = ? ORDER BY id DESC LIMIT ?`).all(orderId, limit) as Message[];
  }
  return getDb().prepare(`SELECT * FROM messages ORDER BY id DESC LIMIT ?`).all(limit) as Message[];
}

/** Returns true the first time an event id is seen; false for duplicates (Stripe retries). */
export function markWebhookProcessed(eventId: string): boolean {
  const res = getDb().prepare(`INSERT OR IGNORE INTO processed_webhooks (event_id, at) VALUES (?, ?)`).run(eventId, now());
  return Number(res.changes) > 0;
}

export function forgetWebhook(eventId: string) {
  getDb().prepare(`DELETE FROM processed_webhooks WHERE event_id = ?`).run(eventId);
}
