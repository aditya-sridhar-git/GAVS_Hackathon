import { ArrowDownLeft, ArrowUpRight, History, MapPin, PackageOpen, Sparkles, Store as StoreIcon, Tag } from "lucide-react";
import Link from "next/link";
import { DirectionsButton } from "@/components/directions";
import { DealActions, PublishListing, RequestDeal, WithdrawListing } from "@/components/market";
import { TransportButton } from "@/components/transport";
import { Badge, Card, Empty, SectionTitle } from "@/components/ui";
import { getStore } from "@/lib/db";
import { loadMarket } from "@/lib/marketplace";
import { requireShop } from "@/lib/session";
import type { ListingReason, MarketDeal } from "@/lib/types";
import { inr } from "@/lib/util";
import { shortCode } from "@/lib/wa-reply";

const km = (d: number | null) => (d === null ? "same area" : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`);
const reasonLabel: Record<ListingReason, string> = { near_expiry: "near expiry", slow: "slow mover", dead: "not selling", manual: "listed" };
const expiryText = (d: number | null) => (d === null ? null : d <= 7 ? `${d}d to expiry` : `exp. in ${d}d`);

export default async function MarketPage() {
  const shop = await requireShop();
  const m = await loadMarket(getStore(), shop);
  if (!m) return null;
  const name = (id: string) => m.shopNames.get(id) ?? "A shop";
  const saving = m.recommendations.reduce((s, r) => s + r.saving, 0);
  const recommendedIds = new Set(m.recommendations.map((r) => r.listing.id));
  const asked = new Set(m.outgoing.map((d) => d.listing_id));
  const others = m.listings.filter((l) => !recommendedIds.has(l.id) && !asked.has(l.id));
  const myActive = m.myListings.filter((l) => l.status === "active");

  if (!shop.open_to_joint_orders) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Neighbour market</h1>
        <Card className="space-y-3 text-center">
          <p className="text-ink-2">The market is off for your shop. Turn on “Work with neighbour shops” to buy and sell spare stock nearby.</p>
          <Link href="/settings" className="text-sm font-semibold text-brand">
            Open settings →
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rise flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Neighbour market</h1>
          <p className="flex items-center gap-1 text-sm text-ink-3">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {m.neighbours.length} shop{m.neighbours.length === 1 ? "" : "s"} {shop.lat !== null ? `within ${shop.market_radius_km} km` : "in your area"}
            </span>
          </p>
        </div>
        {saving > 0 && (
          <div className="shrink-0 text-right">
            <div className="text-xs text-ink-3">You could save</div>
            <div className="tabular text-lg font-semibold text-good-text">{inr(saving)}</div>
          </div>
        )}
      </div>

      {m.incoming.length > 0 && (
        <Card delay={40}>
          <SectionTitle icon={ArrowDownLeft} right={<Badge tone="warning">{m.incoming.length} waiting</Badge>}>
            Requests for your stock
          </SectionTitle>
          <ul className="space-y-2">
            {m.incoming.map((d) => (
              <li key={d.id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
                <DealLine deal={d} who={`${name(d.buyer_shop_id)} wants`} />
                <div className="-ml-2 flex flex-wrap">
                  <DirectionsButton shopId={d.buyer_shop_id} shopName={name(d.buyer_shop_id)} />
                  <TransportButton dealId={d.id} />
                </div>
                <DealActions dealId={d.id} role="seller" />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card delay={80}>
        <SectionTitle icon={Sparkles} right={m.recommendations.length > 0 && <Badge tone="good">save {inr(saving)}</Badge>}>
          Deals for you
        </SectionTitle>
        {m.recommendations.length === 0 ? (
          <Empty>{m.neighbours.length ? "No nearby listings you'd sell in time right now" : "No shops nearby yet. Try a bigger radius in Settings."}</Empty>
        ) : (
          <ul className="space-y-2">
            {m.recommendations.slice(0, 8).map((r) => (
              <li key={r.listing.id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{r.listing.name}</span>
                      <Code id={r.listing.id} />
                    </div>
                    <div className="truncate text-xs text-ink-3">
                      {r.seller_name} · {km(r.distance_km)}
                      {expiryText(r.days_to_expiry) && ` · ${expiryText(r.days_to_expiry)}`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="tabular font-semibold">
                      {inr(r.listing.unit_price, { decimals: 2 })}
                      <span className="ml-1 text-xs font-normal text-ink-3 line-through">{inr(r.my_unit_cost, { decimals: 2 })}</span>
                    </div>
                    <div className="text-xs font-medium text-good-text">−{r.pct_off}% · save {inr(r.saving)}</div>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-ink-2">{r.why}</p>
                  <div className="-mr-2 -mt-1 flex shrink-0 flex-wrap justify-end">
                    <DirectionsButton shopId={r.listing.seller_shop_id} shopName={r.seller_name} />
                    <TransportButton listingId={r.listing.id} qty={r.suggested_qty} />
                  </div>
                </div>
                <RequestDeal listingId={r.listing.id} suggested={r.suggested_qty} max={r.listing.qty_available} unitPrice={r.listing.unit_price} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {m.outgoing.length > 0 && (
        <Card delay={120}>
          <SectionTitle icon={ArrowUpRight}>Your requests</SectionTitle>
          <ul className="space-y-2">
            {m.outgoing.map((d) => (
              <li key={d.id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
                <DealLine deal={d} who={`From ${name(d.seller_shop_id)}`} />
                <div className="-ml-2 flex flex-wrap">
                  <DirectionsButton shopId={d.seller_shop_id} shopName={name(d.seller_shop_id)} />
                  <TransportButton dealId={d.id} />
                </div>
                <DealActions dealId={d.id} role="buyer" />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card delay={160}>
        <SectionTitle icon={Tag}>Sell your spare stock</SectionTitle>
        {m.suggestions.length === 0 ? (
          <Empty>Nothing stuck on your shelves right now</Empty>
        ) : (
          <ul className="space-y-2">
            {m.suggestions.slice(0, 6).map((s) => {
              const stock = Math.max(s.qty, Math.floor(m.me.inventory.find((r) => r.sku.id === s.sku_id)?.stats.stock ?? s.qty));
              return (
                <li key={s.sku_id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.name}</div>
                      <div className="text-xs text-ink-3">{s.why}</div>
                    </div>
                    <Badge tone={s.reason === "near_expiry" ? "warning" : "neutral"}>{reasonLabel[s.reason]}</Badge>
                  </div>
                  <p className="text-xs text-ink-2">
                    {s.likely_buyers.length
                      ? `${s.likely_buyers.length > 1 ? `${s.likely_buyers.length} shops nearby sell` : "A shop nearby sells"} this faster: ${s.likely_buyers
                          .slice(0, 2)
                          .map((b) => `${b.shop_name} (${km(b.distance_km)})`)
                          .join(", ")}`
                      : "No nearby shop sells this much faster yet; listing makes it visible."}
                  </p>
                  <PublishListing skuId={s.sku_id} qty={s.qty} maxQty={stock} unitPrice={s.unit_price} unitCost={s.unit_cost} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {myActive.length > 0 && (
        <Card delay={200}>
          <SectionTitle icon={StoreIcon}>Your listings</SectionTitle>
          <ul className="space-y-1">
            {myActive.map((l) => (
              <li key={l.id} className="flex items-center gap-3 rounded-xl px-1 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium">{l.name}</span>
                    <Code id={l.id} />
                  </div>
                  <div className="tabular text-xs text-ink-3">
                    {l.qty_available} left · {inr(l.unit_price, { decimals: 2 })} each
                    {l.expiry_date && ` · exp. ${l.expiry_date}`}
                  </div>
                </div>
                <WithdrawListing listingId={l.id} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {others.length > 0 && (
        <Card delay={240}>
          <details>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-semibold">
              <span className="flex items-center gap-2">
                <PackageOpen className="h-4 w-4 text-ink-3" /> All listings nearby
              </span>
              <span className="text-xs font-normal text-ink-3">{others.length} more</span>
            </summary>
            <ul className="mt-3 space-y-2">
              {others.map((l) => (
                <li key={l.id} className="space-y-2.5 rounded-2xl bg-surface-2 p-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{l.name}</span>
                        <Code id={l.id} />
                      </div>
                      <div className="truncate text-xs text-ink-3">
                        {l.seller_name} · {km(l.distance_km)} · {l.qty_available} available
                        {l.expiry_date && ` · exp. ${l.expiry_date}`}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="tabular text-sm font-semibold">{inr(l.unit_price, { decimals: 2 })}</div>
                      <div className="-mr-2 flex flex-wrap justify-end">
                        <DirectionsButton shopId={l.seller_shop_id} shopName={l.seller_name} />
                        <TransportButton listingId={l.id} qty={1} />
                      </div>
                    </div>
                  </div>
                  <RequestDeal listingId={l.id} suggested={1} max={l.qty_available} unitPrice={l.unit_price} />
                </li>
              ))}
            </ul>
          </details>
        </Card>
      )}

      {m.pastDeals.length > 0 && (
        <Card delay={280}>
          <SectionTitle icon={History}>Past deals</SectionTitle>
          <ul className="space-y-1">
            {m.pastDeals.map((d) => {
              const bought = d.buyer_shop_id === shop.id;
              return (
                <li key={d.id} className="flex items-center justify-between gap-3 rounded-xl px-1 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm">
                        {bought ? "Bought" : "Sold"} {d.qty} × {d.name}
                      </span>
                      <Code id={d.id} />
                    </div>
                    <div className="truncate text-xs text-ink-3">
                      {bought ? "from" : "to"} {name(bought ? d.seller_shop_id : d.buyer_shop_id)}
                    </div>
                    {d.status === "accepted" && (
                      <div className="-ml-2.5 flex flex-wrap">
                        <DirectionsButton shopId={bought ? d.seller_shop_id : d.buyer_shop_id} shopName={name(bought ? d.seller_shop_id : d.buyer_shop_id)} label={bought ? "Directions to pick up" : "Directions"} />
                        <TransportButton dealId={d.id} accepted booked={d.transport} />
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="tabular text-sm">{inr(d.total)}</span>
                    <Badge tone={d.status === "accepted" ? "good" : "neutral"}>{d.status}</Badge>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function DealLine({ deal, who }: { deal: MarketDeal; who: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">
            {deal.qty} × {deal.name}
          </span>
          <Code id={deal.id} />
        </div>
        <div className="truncate text-xs text-ink-3">
          {who} · {inr(deal.unit_price, { decimals: 2 })} each
        </div>
      </div>
      <div className="tabular shrink-0 font-semibold">{inr(deal.total)}</div>
    </div>
  );
}

/** The same short code the WhatsApp bot uses, so the app and the chat name the same deal. */
function Code({ id }: { id: string }) {
  return (
    <span className="tabular shrink-0 rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-ink-3" title="Code used on WhatsApp">
      {shortCode(id)}
    </span>
  );
}
