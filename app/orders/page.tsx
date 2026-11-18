import { StaffShell } from "@/components/StaffShell";
import { OrdersBoard } from "@/components/OrdersBoard";
import { clientSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default function OrdersPage() {
  return (
    <StaffShell>
      <main className="shell">
        <div className="page-head">
          <div>
            <h1>Orders</h1>
            <p>Updates automatically. Unpaid orders are released when their timer runs out.</p>
          </div>
        </div>
        <OrdersBoard settings={clientSettings()} />
      </main>
    </StaffShell>
  );
}
