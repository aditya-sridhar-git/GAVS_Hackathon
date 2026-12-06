import { isNeighbour, nearbySnapshots, type NearbySnapshot } from "./cluster";
import type { Store } from "./db/store";
import { GuardrailError, assertWithinBudget, budgetView } from "./guardrails";
import { withShopLock } from "./shop-lock";
import { buildSnapshot, type ShopSnapshot } from "./snapshot";
import { dealWeight, quoteVehicles } from "./transport";
import { MARKET_ORDER_NOTE, type Batch, type Listing, type ListingReason, type MarketDeal, type Order, type Shop, type StockEvent } from "./types";
import { DAY_MS, addDays, daysBetween, round, uid } from "./util";

// Neighbour market: a shop lists dead / slow / near-expiry stock at a discount,
// nearby shops that can actually sell it get it recommended, and the deal runs
// in-app. Both owners decide: the buyer requests, the seller accepts. The agent
// can only recommend. These are the only code paths that write listings/deals.

/** Lowest price a listing may ask, as a share of the seller's landed cost. */
export const MIN_PRICE_RATIO = 0.4;
const MAX_LISTING_DAYS = 14;
/** Too close to expiry to hand to someone else. */
const MIN_DAYS_TO_EXPIRY = 3;
/** Horizon for items without an expiry date. */
const NO_EXPIRY_HORIZON = 21;

// ---------------------------------------------------------------------------
// Seller side: what should I list?
// ---------------------------------------------------------------------------

export interface LikelyBuyer {
  shop_name: string;
  distance_km: number | null;
  qty: number;
}

export interface ListingSuggestion {
  sku_id: string;
  name: string;
  qty: number;
  unit_cost: number;
  unit_price: number;
  discount_pct: number;
  mrp: number;
  expiry_date: string | null;
  days_to_expiry: number | null;
  reason: Exclude<ListingReason, "manual">;
  why: string;
  why_hi: string;
  likely_buyers: LikelyBuyer[];
}

function discountFor(reason: ListingSuggestion["reason"], daysToExpiry: number | null): number {
  if (reason === "near_expiry") return daysToExpiry !== null && daysToExpiry <= 7 ? 25 : daysToExpiry !== null && daysToExpiry <= 30 ? 15 : 10;
  return reason === "dead" ? 20 : 10;
}

/** Neighbours who would sell `qty` of this item before `horizonDays` run out. */
function likelyBuyers(skuId: string, horizonDays: number, neighbours: NearbySnapshot[], meId: string): LikelyBuyer[] {
  return neighbours
    .filter((n) => n.shop.id !== meId)
    .map((n) => {
      const row = n.inventory.find((r) => r.sku.id === skuId);
      const v = row?.stats.velocity ?? 0;
      const room = v * Math.min(horizonDays, 30) - (row?.stats.stock ?? 0);
      return { shop_name: n.shop.name, distance_km: n.distance_km === null ? null : round(n.distance_km, 1), qty: Math.floor(room) };
    })
    .filter((b) => b.qty >= 1)
    .sort((a, b) => b.qty - a.qty);
}

/** Dead, slow and near-expiry stock worth offering to neighbours, with a suggested price. */
export function suggestListings(me: ShopSnapshot, neighbours: NearbySnapshot[], myActive: Listing[] = []): ListingSuggestion[] {
  const listed = new Set(myActive.filter((l) => l.status === "active").map((l) => l.sku_id));
  const out: ListingSuggestion[] = [];
  for (const row of me.inventory) {
    if (listed.has(row.sku.id)) continue;
    const stock = Math.floor(row.stats.stock);
    if (stock < 2) continue;
    const live = row.risks.filter((r) => !r.expired && r.units_at_risk > 0);
    const v = row.stats.velocity;

    let reason: ListingSuggestion["reason"] | null = null;
    let qty = 0;
    let expiry: string | null = null;
    let dte: number | null = null;
    let why = "";
    let whyHi = "";

    if (live.length) {
      const first = live.reduce((a, b) => (a.days_to_expiry <= b.days_to_expiry ? a : b));
      if (first.days_to_expiry < MIN_DAYS_TO_EXPIRY) continue;
      reason = "near_expiry";
      qty = live.reduce((s, r) => s + r.units_at_risk, 0);
      expiry = first.expiry_date;
      dte = first.days_to_expiry;
      why = `${qty} won't sell here before expiry in ${dte} days`;
      whyHi = `${qty} पीस ${dte} दिन में एक्सपायरी से पहले यहां नहीं बिकेंगे`;
    } else {
      const excess = Math.floor(row.stats.stock - v * 30);
      if (excess < 2 || (row.status !== "slow" && v >= 0.05)) continue;
      reason = v < 0.05 ? "dead" : "slow";
      qty = excess;
      const dated = row.risks.filter((r) => !r.expired).sort((a, b) => a.days_to_expiry - b.days_to_expiry)[0];
      expiry = dated?.expiry_date ?? null;
      dte = dated?.days_to_expiry ?? null;
      if (dte !== null && dte < MIN_DAYS_TO_EXPIRY) continue;
      why = reason === "dead" ? "No sales seen recently" : `More than a month of stock (${Math.round(row.stats.days_cover)} days of cover)`;
      whyHi = reason === "dead" ? "हाल में कोई बिक्री नहीं" : `एक महीने से ज़्यादा का स्टॉक (${Math.round(row.stats.days_cover)} दिन)`;
    }

    qty = Math.min(qty, stock);
    if (qty < 2) continue;
    const discount = discountFor(reason, dte);
    out.push({
      sku_id: row.sku.id,
      name: row.sku.name,
      qty,
      unit_cost: row.unit_cost,
      unit_price: round(row.unit_cost * (1 - discount / 100), 2),
      discount_pct: discount,
      mrp: row.sku.mrp,
      expiry_date: expiry,
      days_to_expiry: dte,
      reason,
      why,
      why_hi: whyHi,
      likely_buyers: likelyBuyers(row.sku.id, dte ?? NO_EXPIRY_HORIZON, neighbours, me.shop.id),
    });
  }
  return out.sort((a, b) => Number(b.likely_buyers.length > 0) - Number(a.likely_buyers.length > 0) || b.qty * b.unit_cost - a.qty * a.unit_cost);
}

// ---------------------------------------------------------------------------
// Buyer side: which listings should I buy?
// ---------------------------------------------------------------------------

export interface DealRecommendation {
  listing: Listing;
  seller_name: string;
  distance_km: number | null;
  suggested_qty: number;
  my_unit_cost: number;
  pct_off: number;
  saving: number;
  days_to_expiry: number | null;
  in_plan: boolean;
  why: string;
  why_hi: string;
  score: number;
  /** Price saving before delivery. `saving` is after the estimated delivery fare. */
  gross_saving: number;
  /** Cheapest vehicle that fits, for the estimated road distance; null when either shop has no location. */
  delivery_est: number | null;
}

/** Roads wind: straight-line distance times this is a fair road-distance guess (the booking uses the real route). */
const ROAD_FACTOR = 1.3;

/** Fare of the smallest vehicle that carries `qty` of this item over `km` (straight line). */
export function deliveryEstimate(km: number | null, qty: number, sku: { pack: string; name: string } | null): number | null {
  if (km === null) return null;
  const kg = dealWeight(qty, sku).total_kg;
  const v = quoteVehicles(km * ROAD_FACTOR, kg).find((q) => q.recommended);
  return v ? v.fare.total : null;
}

export function listingLive(l: Listing, now: Date): boolean {
  if (l.status !== "active" || l.qty_available <= 0) return false;
  if (Date.parse(l.expires_at) <= now.getTime()) return false;
  return !l.expiry_date || daysBetween(now, l.expiry_date) >= 1;
}

/**
 * Listings from neighbours that I can sell before they expire and that cost
 * less than I usually pay. Ranked by saving, boosted when the item is already
 * on my reorder list or I'm running low.
 */
export function recommendDeals(me: ShopSnapshot, listings: Listing[], sellers: Map<string, { name: string; distance_km: number | null }>, now: Date = me.now): DealRecommendation[] {
  const out: DealRecommendation[] = [];
  for (const l of listings) {
    if (l.seller_shop_id === me.shop.id || !listingLive(l, now)) continue;
    const seller = sellers.get(l.seller_shop_id);
    if (!seller) continue;
    const row = me.inventory.find((r) => r.sku.id === l.sku_id);
    const v = row?.stats.velocity ?? 0;
    if (v < 0.05) continue; // I can't sell it either
    const dte = l.expiry_date ? daysBetween(now, l.expiry_date) : null;
    const horizon = Math.min(dte !== null ? dte - 1 : NO_EXPIRY_HORIZON, 30);
    const room = Math.floor(v * horizon - (row?.stats.stock ?? 0));
    const planLine = me.plan.lines.find((p) => p.sku_id === l.sku_id);
    const want = Math.max(room, planLine && dte !== null && dte > 7 ? Math.min(planLine.qty, Math.floor(v * horizon)) : 0);
    const qty = Math.min(l.qty_available, want);
    if (qty < 1) continue;
    const myCost = me.lastCost.get(l.sku_id) ?? row?.sku.cost ?? l.seller_unit_cost;
    const gross = Math.round((myCost - l.unit_price) * qty);
    // A discount that the delivery eats isn't a deal: judge it after the cheapest vehicle's fare.
    const delivery = deliveryEstimate(seller.distance_km, qty, row?.sku ?? { pack: "", name: l.name });
    const saving = gross - (delivery ?? 0);
    if (saving <= 0) continue;
    const urgent = row?.status === "out" || row?.status === "low";
    const clears = Math.max(1, Math.round(((row?.stats.stock ?? 0) + qty) / v));
    const supplier = planLine?.distributor_name.split(" (")[0];
    // English for the agent and chat bots; Devanagari for Hindi screens.
    const parts = [`You sell ~${round(v * 7, 1)}/week, so ${qty} clears in ${clears} days`];
    const partsHi = [`आप हफ़्ते में ~${round(v * 7, 1)} बेचते हैं, ${qty} पीस ${clears} दिन में निकल जाएंगे`];
    if (planLine) {
      parts.push(`already on your reorder list from ${supplier}`);
      partsHi.push(`${supplier} के ऑर्डर में पहले से है`);
    }
    if (urgent) {
      parts.push(row?.status === "out" ? "you're out of it" : "you're running low");
      partsHi.push(row?.status === "out" ? "आपके पास खत्म है" : "आपके पास कम है");
    }
    if (delivery !== null) {
      parts.push(`after ~₹${delivery} delivery`);
      partsHi.push(`~₹${delivery} डिलीवरी के बाद`);
    }
    out.push({
      listing: l,
      seller_name: seller.name,
      gross_saving: gross,
      delivery_est: delivery,
      distance_km: seller.distance_km === null ? null : round(seller.distance_km, 1),
      suggested_qty: qty,
      my_unit_cost: round(myCost, 2),
      pct_off: Math.round((1 - l.unit_price / myCost) * 100),
      saving,
      days_to_expiry: dte,
      in_plan: !!planLine,
      why: parts.join("; "),
      why_hi: partsHi.join("; "),
      score: saving * (planLine ? 1.5 : 1) * (urgent ? 1.3 : 1),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Loading the market for one shop
// ---------------------------------------------------------------------------

/** Marks listings past their end date as expired. Returns the ones still live. */
async function expireStale(store: Store, listings: Listing[], now: Date): Promise<Listing[]> {
  const live: Listing[] = [];
  for (const l of listings) {
    if (l.status === "active" && !listingLive(l, now)) {
      await store.updateListing(l.id, { status: l.qty_available <= 0 ? "sold_out" : "expired" }, { status: "active" });
    } else live.push(l);
  }
  return live;
}

export interface MarketView {
  me: NearbySnapshot;
  neighbours: NearbySnapshot[];
  /** Live listings from neighbours (not mine). */
  listings: (Listing & { seller_name: string; distance_km: number | null })[];
  myListings: Listing[];
  recommendations: DealRecommendation[];
  suggestions: ListingSuggestion[];
  incoming: MarketDeal[];
  outgoing: MarketDeal[];
  pastDeals: MarketDeal[];
  shopNames: Map<string, string>;
}

export async function loadMarket(store: Store, shop: Shop, now: Date = new Date()): Promise<MarketView | null> {
  const snaps = await nearbySnapshots(store, shop, now);
  const me = snaps.find((s) => s.shop.id === shop.id);
  if (!me) return null;
  const neighbours = snaps.filter((s) => s.shop.id !== shop.id);
  const sellers = new Map(neighbours.map((n) => [n.shop.id, { name: n.shop.name, distance_km: n.distance_km }]));
  const [theirs, mine, deals, allShops] = await Promise.all([
    neighbours.length ? store.listListings({ sellerIds: [...sellers.keys()], status: "active" }) : Promise.resolve([]),
    store.listListings({ sellerIds: [shop.id] }),
    store.listDeals(shop.id),
    store.listShops(),
  ]);
  const live = await expireStale(store, theirs, now);
  const myLive = await expireStale(store, mine, now);
  const shopNames = new Map(allShops.map((s) => [s.id, s.name]));
  const outgoing = deals.filter((d) => d.buyer_shop_id === shop.id && d.status === "requested");
  const alreadyAsked = new Set(outgoing.map((d) => d.listing_id));
  return {
    me,
    neighbours,
    listings: live.map((l) => ({ ...l, seller_name: sellers.get(l.seller_shop_id)!.name, distance_km: sellers.get(l.seller_shop_id)!.distance_km })),
    myListings: myLive.filter((l) => l.status === "active" || Date.parse(l.created_at) >= now.getTime() - 7 * DAY_MS),
    recommendations: recommendDeals(me, live, sellers, now).filter((r) => !alreadyAsked.has(r.listing.id)),
    suggestions: suggestListings(me, snaps, myLive),
    incoming: deals.filter((d) => d.seller_shop_id === shop.id && d.status === "requested"),
    outgoing,
    pastDeals: deals.filter((d) => d.status !== "requested").slice(0, 15),
    shopNames,
  };
}

// ---------------------------------------------------------------------------
// Actions (owner only; called from API routes)
// ---------------------------------------------------------------------------

function listingEnd(expiry: string | null, now: Date): string {
  const cap = addDays(now, MAX_LISTING_DAYS).getTime();
  // Stop listing 2 days before expiry (end of that IST day).
  const beforeExpiry = expiry ? Date.parse(`${expiry}T00:00:00+05:30`) - 2 * DAY_MS : Infinity;
  return new Date(Math.min(cap, beforeExpiry)).toISOString();
}

function checkPrice(price: number, unitCost: number, name: string): number {
  const p = round(price, 2);
  if (!Number.isFinite(p) || p <= 0) throw new GuardrailError("Enter a price", "invalid_item");
  if (p > unitCost + 0.005) throw new GuardrailError(`Price for ${name} must be at or below your cost (₹${round(unitCost, 2)}). The market is for clearing stock.`, "invalid_item");
  if (p < unitCost * MIN_PRICE_RATIO) throw new GuardrailError(`₹${p} is too low for ${name}. Minimum is ₹${Math.ceil(unitCost * MIN_PRICE_RATIO)}.`, "invalid_item");
  return p;
}

function checkQty(qty: number, max: number, name: string): number {
  const q = Math.round(Number(qty));
  if (!Number.isFinite(q) || q < 1) throw new GuardrailError("Quantity must be at least 1", "invalid_item");
  if (q > max) throw new GuardrailError(`You have about ${max} of ${name}`, "invalid_item");
  return q;
}

export async function publishListing(
  store: Store,
  snap: ShopSnapshot,
  req: { sku_id: string; qty: number; unit_price?: number },
  now: Date = new Date(),
): Promise<Listing> {
  if (!snap.shop.open_to_joint_orders) throw new GuardrailError("Turn on 'Work with neighbour shops' in Settings to use the market", "not_allowed");
  const row = snap.inventory.find((r) => r.sku.id === req.sku_id);
  if (!row || row.stats.stock < 1) throw new GuardrailError("This item isn't in your stock", "invalid_item");
  const mine = await store.listListings({ sellerIds: [snap.shop.id], status: "active" });
  if (mine.some((l) => l.sku_id === req.sku_id)) throw new GuardrailError(`${row.sku.name} is already listed. Edit that listing instead.`, "invalid_item");

  const suggestion = suggestListings(snap, [], []).find((s) => s.sku_id === req.sku_id);
  const qty = checkQty(req.qty, Math.max(1, Math.round(row.stats.stock)), row.sku.name);
  const unit_price = checkPrice(req.unit_price ?? suggestion?.unit_price ?? row.unit_cost * 0.9, row.unit_cost, row.sku.name);
  const firstLive = row.risks.filter((r) => !r.expired).sort((a, b) => a.days_to_expiry - b.days_to_expiry)[0];
  const expiry = firstLive?.expiry_date ?? null;
  if (expiry && daysBetween(now, expiry) < MIN_DAYS_TO_EXPIRY) throw new GuardrailError(`${row.sku.name} expires too soon to pass on. Discount it at the counter instead.`, "invalid_item");

  const listing: Listing = {
    id: uid("lst"),
    seller_shop_id: snap.shop.id,
    sku_id: row.sku.id,
    name: row.sku.name,
    qty_available: qty,
    unit_price,
    seller_unit_cost: round(row.unit_cost, 2),
    mrp: row.sku.mrp,
    expiry_date: expiry,
    reason: suggestion?.reason ?? "manual",
    status: "active",
    created_at: now.toISOString(),
    expires_at: listingEnd(expiry, now),
  };
  await store.addListing(listing);
  return listing;
}

/** Seller edits quantity/price, or withdraws (which declines any open requests). */
export async function updateMyListing(
  store: Store,
  shopId: string,
  listingId: string,
  change: { action: "withdraw" } | { action: "edit"; qty?: number; unit_price?: number },
  now: Date = new Date(),
  /** Called for each open request a withdrawal declines (so the buyer can be told). */
  onDeclined?: (d: MarketDeal) => void,
): Promise<Listing> {
  const l = await store.getListing(listingId);
  if (!l || l.seller_shop_id !== shopId) throw new GuardrailError("Listing not found", "not_allowed");
  if (l.status !== "active") throw new GuardrailError("This listing is no longer active", "bad_transition");
  if (change.action === "withdraw") {
    if (!(await store.updateListing(l.id, { status: "withdrawn" }, { status: "active" }))) throw new GuardrailError("Listing changed, try again", "bad_transition");
    for (const d of await store.listDeals(shopId)) {
      if (d.listing_id === l.id && d.status === "requested" && (await store.updateDeal(d.id, { status: "declined", decided_at: now.toISOString() }, "requested"))) {
        onDeclined?.({ ...d, status: "declined", decided_at: now.toISOString() });
      }
    }
    return { ...l, status: "withdrawn" };
  }
  const snap = await buildSnapshot(store, shopId, now);
  const stock = Math.max(1, Math.round(snap?.inventory.find((r) => r.sku.id === l.sku_id)?.stats.stock ?? l.qty_available));
  const patch: Partial<Listing> = {};
  if (change.qty !== undefined) patch.qty_available = checkQty(change.qty, Math.max(stock, l.qty_available), l.name);
  if (change.unit_price !== undefined) patch.unit_price = checkPrice(change.unit_price, l.seller_unit_cost, l.name);
  if (!(await store.updateListing(l.id, patch, { status: "active", qty_available: l.qty_available }))) throw new GuardrailError("Listing changed, try again", "bad_transition");
  return { ...l, ...patch };
}

/** Buyer asks for `qty` of a listing. Price comes from the listing; budget is checked now and again on accept. */
export async function requestDeal(store: Store, buyerShopId: string, listingId: string, qty: number, now: Date = new Date()): Promise<MarketDeal> {
  const [snap, l] = await Promise.all([buildSnapshot(store, buyerShopId, now), store.getListing(listingId)]);
  if (!snap) throw new GuardrailError("Shop not found", "not_allowed");
  if (!l || !listingLive(l, now)) throw new GuardrailError("This listing is no longer available", "bad_transition");
  if (l.seller_shop_id === buyerShopId) throw new GuardrailError("You can't buy your own listing", "not_allowed");
  const seller = await store.getShop(l.seller_shop_id);
  if (!seller || !isNeighbour(snap.shop, seller)) throw new GuardrailError("This shop is outside your market radius", "not_allowed");
  const q = checkQty(qty, l.qty_available, l.name);

  const deals = await store.listDeals(buyerShopId);
  const open = deals.filter((d) => d.buyer_shop_id === buyerShopId && d.status === "requested");
  if (open.some((d) => d.listing_id === l.id)) throw new GuardrailError("You've already asked for this. Wait for the seller or cancel it.", "bad_transition");

  const total = Math.round(q * l.unit_price);
  const committed = snap.pending.reduce((s, o) => s + o.total, 0) + open.reduce((s, d) => s + d.total, 0);
  assertWithinBudget(total + committed, snap.budget, committed ? "This purchase plus your drafts and open requests" : "This purchase");

  const deal: MarketDeal = {
    id: uid("deal"),
    listing_id: l.id,
    seller_shop_id: l.seller_shop_id,
    buyer_shop_id: buyerShopId,
    sku_id: l.sku_id,
    name: l.name,
    qty: q,
    unit_price: l.unit_price,
    total,
    expiry_date: l.expiry_date,
    status: "requested",
    order_id: null,
    created_at: now.toISOString(),
    decided_at: null,
  };
  await store.addDeal(deal);
  return deal;
}

/**
 * Seller accepts/declines, buyer cancels. Accepting moves the stock: the
 * listing goes down, the buyer gets an approved order (so it counts against
 * their weekly budget) and a batch with the same expiry, and the seller's
 * stock drops by a transfer_out event.
 */
export async function decideDeal(
  store: Store,
  shopId: string,
  dealId: string,
  action: "accept" | "decline" | "cancel",
  now: Date = new Date(),
  /** Called for other buyers' requests this decision declines (so they can be told). */
  onDeclined?: (d: MarketDeal) => void,
): Promise<MarketDeal> {
  const deal = await store.getDeal(dealId);
  if (!deal || (deal.seller_shop_id !== shopId && deal.buyer_shop_id !== shopId)) throw new GuardrailError("Deal not found", "not_allowed");
  const mustBe = action === "cancel" ? deal.buyer_shop_id : deal.seller_shop_id;
  if (shopId !== mustBe) throw new GuardrailError(action === "cancel" ? "Only the buyer can cancel a request" : "Only the seller can accept or decline", "not_allowed");
  if (deal.status !== "requested") throw new GuardrailError(`This request was already ${deal.status}`, "bad_transition");
  const at = now.toISOString();

  if (action !== "accept") {
    const status = action === "decline" ? "declined" : "cancelled";
    if (!(await store.updateDeal(deal.id, { status, decided_at: at }, "requested"))) throw new GuardrailError("This request was already decided", "bad_transition");
    return { ...deal, status, decided_at: at };
  }
  // Accepting commits the buyer's money: serialise with the buyer's own approvals (lib/orders.ts).
  return withShopLock(deal.buyer_shop_id, () => acceptDeal(store, deal, now, onDeclined));
}

async function acceptDeal(store: Store, deal: MarketDeal, now: Date, onDeclined?: (d: MarketDeal) => void): Promise<MarketDeal> {
  const at = now.toISOString();
  const [l, buyer, sellerSnap] = await Promise.all([store.getListing(deal.listing_id), buildSnapshot(store, deal.buyer_shop_id, now), buildSnapshot(store, deal.seller_shop_id, now)]);
  if (!l || l.status !== "active") throw new GuardrailError("This listing is no longer active", "bad_transition");
  if (l.qty_available < deal.qty) throw new GuardrailError(`Only ${l.qty_available} left on this listing`, "bad_transition");
  if (!buyer || !sellerSnap) throw new GuardrailError("Shop not found", "not_allowed");
  // The listing may be older than what's really on the shelf (counter sales since). Don't hand over stock that isn't there.
  const have = Math.floor((sellerSnap.inventory.find((r) => r.sku.id === deal.sku_id)?.stats.stock ?? 0) + 0.5);
  if (have < deal.qty) {
    throw new GuardrailError(`You have about ${have} ${deal.name} left, fewer than the ${deal.qty} asked. Edit the listing or decline.`, "bad_transition");
  }
  if (deal.total > buyer.budget.available) {
    throw new GuardrailError(`${buyer.shop.name} has only ₹${buyer.budget.available.toLocaleString("en-IN")} left in this week's budget`, "over_budget");
  }

  if (!(await store.updateDeal(deal.id, { status: "accepted", decided_at: at }, "requested"))) throw new GuardrailError("This request was already decided", "bad_transition");
  const left = l.qty_available - deal.qty;
  const claimed = await store.updateListing(l.id, { qty_available: left, status: left === 0 ? "sold_out" : "active" }, { status: "active", qty_available: l.qty_available });
  if (!claimed) {
    await store.updateDeal(deal.id, { status: "requested", decided_at: null }, "accepted");
    throw new GuardrailError("The listing changed while accepting. Try again.", "bad_transition");
  }

  const order: Order = {
    id: uid("ord"),
    shop_id: deal.buyer_shop_id,
    distributor_id: null,
    distributor_name: `Neighbour: ${sellerSnap.shop.name}`,
    status: "approved",
    total: deal.total,
    items: [{ sku_id: deal.sku_id, name: deal.name, qty: deal.qty, unit_cost: deal.unit_price, reason: "Neighbour market" }],
    created_by: "owner",
    note: `${MARKET_ORDER_NOTE}${deal.id}`,
    joint_group_id: null,
    created_at: deal.created_at,
    decided_at: at,
  };
  let orderSaved = false;
  // Undo in reverse if any later step fails, so a half-done accept doesn't leave stock "moved"
  // with no order (the stores have no transactions). A buyer batch already written can't be
  // removed, so the stock writes come last.
  const undo = async () => {
    if (orderSaved) await store.updateOrder(order.id, { status: "cancelled" }, "approved");
    await store.updateListing(l.id, { qty_available: l.qty_available, status: "active" }, { qty_available: left });
    await store.updateDeal(deal.id, { status: "requested", decided_at: null }, "accepted");
  };
  try {
    await store.addOrder(order);
    orderSaved = true;
    // Same re-check as order approval: another commitment may have landed on another server.
    const [credit, orders] = await Promise.all([store.listCredit(deal.buyer_shop_id), store.listOrders(deal.buyer_shop_id)]);
    const after = budgetView(buyer.shop, credit, orders, now);
    if (after.committed_7d > after.usable) {
      await undo();
      throw new GuardrailError(`${buyer.shop.name} just approved other orders, and this one no longer fits this week's budget.`, "over_budget");
    }
    const batch: Batch = {
      id: uid("bat"),
      shop_id: deal.buyer_shop_id,
      sku_id: deal.sku_id,
      qty_in: deal.qty,
      unit_cost: deal.unit_price,
      expiry_date: deal.expiry_date,
      purchased_at: at,
      bill_id: null,
      distributor_id: null,
    };
    const out: StockEvent = { id: uid("ev"), shop_id: deal.seller_shop_id, sku_id: deal.sku_id, type: "transfer_out", qty: deal.qty, source: "web", ts: at };
    await store.updateDeal(deal.id, { order_id: order.id }, "accepted");
    await store.addEvents([out]);
    await store.addBatches([batch]);
  } catch (e) {
    if (!(e instanceof GuardrailError)) {
      console.error("deal accept failed, rolling back", deal.id, e);
      await undo().catch((u) => console.error("deal rollback failed", deal.id, u));
    }
    throw e;
  }

  // Other requests that no longer fit what's left are declined, and their buyers told.
  for (const d of await store.listDeals(deal.seller_shop_id)) {
    if (d.listing_id === l.id && d.status === "requested" && d.qty > left && (await store.updateDeal(d.id, { status: "declined", decided_at: at }, "requested"))) {
      onDeclined?.({ ...d, status: "declined", decided_at: at });
    }
  }
  return { ...deal, status: "accepted", decided_at: at, order_id: order.id };
}

// ---------------------------------------------------------------------------
// Demo
// ---------------------------------------------------------------------------

/** Publishes each demo shop's top suggestions (that have likely buyers), so the market isn't empty. */
export async function seedDemoListings(store: Store, now: Date = new Date(), perShop = 2): Promise<number> {
  const shops = (await store.listShops()).filter((s) => s.is_demo);
  let n = 0;
  for (const shop of shops) {
    if ((await store.listListings({ sellerIds: [shop.id], status: "active" })).length) continue;
    const snaps = await nearbySnapshots(store, shop, now);
    const me = snaps.find((s) => s.shop.id === shop.id);
    if (!me) continue;
    const picks = suggestListings(me, snaps).filter((s) => s.likely_buyers.length > 0).slice(0, perShop);
    for (const p of picks) {
      try {
        await publishListing(store, me, { sku_id: p.sku_id, qty: p.qty, unit_price: p.unit_price }, now);
        n++;
      } catch {
        // A suggestion that fails validation is simply skipped.
      }
    }
  }
  return n;
}

