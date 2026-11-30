import { Handshake, Settings } from "lucide-react";
import Link from "next/link";
import { BottomNav } from "@/components/nav";
import { getStore } from "@/lib/db";
import { t } from "@/lib/i18n";
import { requireShop } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const shop = await requireShop();
  const store = getStore();
  const [orders, deals] = await Promise.all([store.listOrders(shop.id), store.listDeals(shop.id)]);
  const pending = orders.filter((o) => o.status === "pending_approval").length;
  const marketRequests = deals.filter((d) => d.seller_shop_id === shop.id && d.status === "requested").length;
  const L = shop.language;
  const initials = shop.name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("");
  return (
    <div className="min-h-dvh pb-28">
      <header className="sticky top-0 z-10 bg-bg/80 backdrop-blur-xl" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5">
            <span className="font-display grid h-10 w-10 shrink-0 place-items-center rounded-full bg-navy text-sm font-bold text-white ring-2 ring-white shadow-md shadow-navy/20">{initials}</span>
            <span className="min-w-0">
              <span className="block truncate text-xs leading-tight text-brand">{shop.locality}</span>
              <span className="block truncate text-[15px] font-semibold leading-tight">{shop.name}</span>
            </span>
          </Link>
          {shop.is_demo && <span className="ml-auto shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-ink-2">demo</span>}
          <Link
            href="/market"
            aria-label={marketRequests ? `Neighbour market, ${marketRequests} requests waiting` : "Neighbour market"}
            className={`${shop.is_demo ? "" : "ml-auto"} paper relative grid h-10 w-10 place-items-center rounded-full text-ink-2 transition hover:text-brand`}
          >
            <Handshake className="h-5 w-5" />
            {marketRequests > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[10px] font-bold text-white">{marketRequests}</span>
            )}
          </Link>
          <Link
            href="/settings"
            aria-label={t("settings", L)}
            className={`paper grid h-10 w-10 place-items-center rounded-full text-ink-2 transition hover:text-brand`}
          >
            <Settings className="h-5 w-5" />
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-5 pt-2">{children}</main>
      <BottomNav labels={{ home: t("home", L), scan: t("scan", L), stock: t("stock", L), orders: t("orders", L), chat: t("chat", L) }} pending={pending} />
    </div>
  );
}
