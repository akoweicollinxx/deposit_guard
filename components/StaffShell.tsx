import type { ReactNode } from "react";
import { clientSettings } from "@/lib/settings";
import { NavLinks } from "./NavLinks";

export function StaffShell({ children }: { children: ReactNode }) {
  const s = clientSettings();
  const demo = [s.demoPayments && "payments", s.demoSms && "text messages"].filter(Boolean).join(" and ");
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">£</span>
          DepositGuard <small>{s.restaurantName}</small>
        </div>
        <NavLinks />
      </header>
      {demo && (
        <div className="demo-banner">
          Demo mode: {demo} are simulated. Add your Stripe{s.demoSms ? " and ClickSend" : ""} keys in <code>.env.local</code> to go live.
        </div>
      )}
      {children}
    </>
  );
}
