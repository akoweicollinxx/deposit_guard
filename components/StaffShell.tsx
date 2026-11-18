import type { ReactNode } from "react";
import { clientSettings } from "@/lib/settings";
import { NavLinks } from "./NavLinks";

export function StaffShell({ children }: { children: ReactNode }) {
  const s = clientSettings();
  const demo = [s.demoPayments && "payments", s.demoSms && "WhatsApp/SMS messages"].filter(Boolean).join(" and ");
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
          Demo mode: {demo} are simulated. Add Stripe keys{s.demoSms ? " and MAKE_WEBHOOK_URL (or Twilio)" : ""} in <code>.env</code> to go live.
        </div>
      )}
      {children}
    </>
  );
}
