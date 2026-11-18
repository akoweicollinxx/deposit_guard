import { Fragment } from "react";
import { StaffShell } from "@/components/StaffShell";
import { NewOrderForm } from "@/components/NewOrderForm";
import { clientSettings } from "@/lib/settings";
import { fmtMoney } from "@/lib/fmt";

export const dynamic = "force-dynamic";

export default function NewOrderPage() {
  const s = clientSettings();
  const tiers = s.tiers.map((t, i) => {
    const prev = s.tiers[i - 1]?.upToPence;
    const range =
      t.upToPence === null
        ? prev
          ? `Over ${fmtMoney(prev, s.currency)}`
          : "All orders"
        : prev
          ? `${fmtMoney(prev + 1, s.currency)} – ${fmtMoney(t.upToPence, s.currency)}`
          : `Up to ${fmtMoney(t.upToPence, s.currency)}`;
    return { range, pct: t.pct };
  });

  return (
    <StaffShell>
      <main className="shell">
        <div className="page-head">
          <div>
            <h1>New phone order</h1>
            <p>Take the order, send the link. Nothing gets cooked until the deposit lands.</p>
          </div>
        </div>
        <div className="grid-2">
          <NewOrderForm settings={s} />
          <aside className="stack">
            <div className="card stack">
              <h2>How it works</h2>
              <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
                <li>The customer gets a text with a secure payment link.</li>
                <li>
                  They have <strong>{s.holdMinutes} minutes</strong> to pay. If they don&rsquo;t, the order is released
                  automatically and they&rsquo;re told by text.
                </li>
                <li>Once paid, the order appears on the <strong>Kitchen</strong> screen.</li>
                <li>They get a reminder text before pickup.</li>
                <li>At pickup, take the balance. No-show? The deposit is kept.</li>
              </ol>
            </div>
            <div className="card stack">
              <h2>Deposit rules</h2>
              <dl className="kv">
                {tiers.map((t) => (
                  <Fragment key={t.range}>
                    <dt>{t.range}</dt>
                    <dd>{t.pct === 0 ? "No deposit" : `${t.pct}%`}</dd>
                  </Fragment>
                ))}
                <dt>Minimum deposit</dt>
                <dd>{fmtMoney(s.minDepositPence, s.currency)}</dd>
              </dl>
              <p className="small muted">
                <strong>Card hold</strong> authorises the full amount without charging it. You capture it when they collect,
                or keep it if they don&rsquo;t show up. Use it for big or catering orders.
              </p>
            </div>
          </aside>
        </div>
      </main>
    </StaffShell>
  );
}
