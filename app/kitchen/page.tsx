import { KitchenBoard } from "@/components/KitchenBoard";
import { clientSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default function KitchenPage() {
  return <KitchenBoard settings={clientSettings()} />;
}
