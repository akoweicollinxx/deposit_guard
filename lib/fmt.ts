// Formatting helpers usable in both server and client components.

export const fmtMoney = (pence: number, currency = "gbp") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: currency.toUpperCase() }).format(pence / 100);

export const fmtTime = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export const fmtDay = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));

export function fmtWhen(iso: string, tz: string): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "short" }).format(d);
  return day(new Date(iso)) === day(new Date()) ? fmtTime(iso, tz) : `${fmtDay(iso, tz)} ${fmtTime(iso, tz)}`;
}

export function fmtCountdown(ms: number): string {
  const neg = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${neg ? "-" : ""}${m}:${String(r).padStart(2, "0")}`;
}

export const STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "Awaiting deposit",
  confirmed: "Confirmed",
  ready: "Ready",
  collected: "Collected",
  no_show: "No-show",
  released: "Released",
  cancelled: "Cancelled",
};
