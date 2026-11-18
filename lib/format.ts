import { config } from "./config";
import { fmtMoney, fmtWhen } from "./fmt";

export const money = (pence: number) => fmtMoney(pence, config.currency);

/** "today 18:30" or "Fri 21 Nov 18:30" in the restaurant's time zone. */
export function dayAndTime(iso: string): string {
  const s = fmtWhen(iso, config.timezone);
  return /^\d/.test(s) ? `today ${s}` : s;
}
