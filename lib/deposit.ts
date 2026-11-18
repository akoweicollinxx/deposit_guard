// Pure deposit maths — shared by the server (authoritative) and the order form (live preview).
import type { DepositTier } from "./config";

/** What staff picked on the order form. */
export type DepositChoice = "auto" | "10" | "20" | "50" | "full" | "hold";

export type DepositPlan = { mode: "deposit" | "hold"; pct: number; amountPence: number };

export type DepositRules = { tiers: DepositTier[]; minDepositPence: number };

export function tierPct(totalPence: number, tiers: DepositTier[]): number {
  for (const t of tiers) {
    if (t.upToPence === null || totalPence <= t.upToPence) return t.pct;
  }
  return tiers[tiers.length - 1]?.pct ?? 20;
}

export function planDeposit(totalPence: number, choice: DepositChoice, rules: DepositRules): DepositPlan {
  if (choice === "hold") {
    // Authorise the full amount now; capture at collection (or on no-show).
    return { mode: "hold", pct: 100, amountPence: totalPence };
  }
  const pct = choice === "auto" ? tierPct(totalPence, rules.tiers) : choice === "full" ? 100 : Number(choice);
  // A 0% tier means "no deposit needed" — the order is confirmed straight away.
  if (pct <= 0) return { mode: "deposit", pct: 0, amountPence: 0 };
  let amount = Math.round((totalPence * pct) / 100);
  // Never below the minimum (card fees make tiny deposits pointless), never above the total.
  amount = Math.min(totalPence, Math.max(amount, rules.minDepositPence));
  return { mode: "deposit", pct, amountPence: amount };
}
