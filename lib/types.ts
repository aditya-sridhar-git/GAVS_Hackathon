export type Lang = "en" | "hi";

export type Category =
  | "staples"
  | "oil_ghee"
  | "dairy"
  | "bakery"
  | "snacks"
  | "beverages"
  | "instant_food"
  | "spices"
  | "sweets_dryfruits"
  | "pooja"
  | "personal_care"
  | "home_care";

export interface Sku {
  id: string;
  name: string;
  brand: string;
  category: Category;
  pack: string;
  mrp: number;
  cost: number; // typical landed cost per unit for the shop
  case_qty: number; // units per case / outer the distributor sells
  shelf_life_days: number;
  base_velocity: number; // typical units/day for a small kirana (seed + cold-start prior)
  aliases: string[];
  shop_id?: string | null; // set for shop-specific custom SKUs
}

export interface Shop {
  id: string;
  name: string;
  owner_name: string;
  owner_phone: string | null; // E.164, e.g. +919812345678
  locality: string;
  pincode: string;
  region: "north" | "south" | "east" | "west";
  cluster_id: string;
  cash_budget: number; // weekly purchase budget set by the owner (₹)
  language: Lang;
  open_to_joint_orders: boolean;
  /**
   * Owner agreed to include this shop in the anonymised demand view for distributors (/insights).
   * Separate from open_to_joint_orders and off by default (supabase/migrations/0006_insights_consent.sql).
   */
  share_insights?: boolean;
  /** Shop location, used to find neighbours within `market_radius_km`. Null = fall back to the pincode cluster. */
  lat: number | null;
  lng: number | null;
  market_radius_km: number;
  is_demo: boolean;
  /** One-time code the owner sends on WhatsApp or Telegram ("LINK 12345678") to prove they own the number. */
  link_code: string | null;
  link_code_expires: string | null;
  /** Telegram chat linked to this shop (supabase/migrations/0005_telegram.sql). Optional so older databases keep working. */
  telegram_chat_id?: string | null;
  /** When the linked owner last messaged on WhatsApp (opens the 24-hour window). Migration 0007. */
  wa_last_inbound?: string | null;
  created_at: string;
}

/** A shop owner's login. One account per shop for now. */
export interface AppUser {
  id: string;
  username: string;
  password_hash: string; // scrypt$<salt b64>$<hash b64>
  shop_id: string;
  created_at: string;
}

export interface Distributor {
  id: string;
  shop_id: string;
  name: string;
  phone: string | null;
  kind: "distributor" | "wholesale" | "dairy";
  visit_days: number[]; // 0=Sun … 6=Sat
  lead_days: number; // days from order to delivery when not on a visit schedule
  accepts_returns: boolean;
  categories: Category[];
}

export interface Batch {
  id: string;
  shop_id: string;
  sku_id: string;
  qty_in: number;
  unit_cost: number;
  expiry_date: string | null; // YYYY-MM-DD
  purchased_at: string; // ISO
  bill_id: string | null;
  distributor_id: string | null;
}

/** transfer_out: units sold to a neighbour shop on the market (leaves stock, not a sale to customers). */
export type StockEventType = "stockout" | "level" | "sale" | "writeoff" | "transfer_out";

export interface StockEvent {
  id: string;
  shop_id: string;
  sku_id: string;
  type: StockEventType;
  qty: number;
  source: "seed" | "web" | "whatsapp" | "scan" | "upi";
  ts: string;
}

export interface Bill {
  id: string;
  shop_id: string;
  distributor_id: string | null;
  distributor_name: string;
  bill_date: string;
  total: number;
  image_path: string | null;
  parsed: unknown;
  created_at: string;
}

export interface CreditEntry {
  id: string;
  shop_id: string;
  customer: string;
  amount: number; // + credit given, − repaid
  ts: string;
  source: "seed" | "web" | "whatsapp" | "scan";
}

export type OrderStatus = "pending_approval" | "approved" | "rejected" | "cancelled";
export type Actor = "owner" | "agent" | "cron" | "system";

export interface OrderItem {
  sku_id: string;
  name: string;
  qty: number;
  unit_cost: number;
  reason: string;
}

export interface Order {
  id: string;
  shop_id: string;
  distributor_id: string | null;
  distributor_name: string;
  status: OrderStatus;
  total: number;
  items: OrderItem[];
  created_by: Actor;
  note: string | null;
  joint_group_id: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface SkuAlias {
  id: string;
  shop_id: string | null;
  sku_id: string;
  alias: string;
}

export interface AgentStep {
  tool: string;
  args: unknown;
  result: string; // truncated JSON summary
}

export interface AgentRun {
  id: string;
  shop_id: string;
  channel: "web" | "whatsapp" | "cron";
  input: string;
  steps: AgentStep[];
  output: string;
  created_at: string;
}

export interface Festival {
  name: string;
  date: string; // YYYY-MM-DD
  lead_days: number;
  regions: string[];
  uplift: Partial<Record<Category | "default", number>>;
  approx?: boolean;
}

export type ListingReason = "near_expiry" | "slow" | "dead" | "manual";
export type ListingStatus = "active" | "sold_out" | "withdrawn" | "expired";

/** Stock one shop offers to neighbours at a discount. */
export interface Listing {
  id: string;
  seller_shop_id: string;
  sku_id: string;
  name: string;
  qty_available: number;
  unit_price: number; // what the buyer pays per unit
  seller_unit_cost: number; // seller's landed cost, for showing the discount
  mrp: number;
  expiry_date: string | null; // YYYY-MM-DD
  reason: ListingReason;
  status: ListingStatus;
  created_at: string;
  expires_at: string; // listing auto-expires (before the goods do)
}

export type DealStatus = "requested" | "accepted" | "declined" | "cancelled";

/** A buyer's request for part of a listing. The seller accepts or declines. */
export interface MarketDeal {
  id: string;
  listing_id: string;
  seller_shop_id: string;
  buyer_shop_id: string;
  sku_id: string;
  name: string;
  qty: number;
  unit_price: number;
  total: number;
  expiry_date: string | null;
  status: DealStatus;
  order_id: string | null; // buyer's approved order, set on accept
  created_at: string;
  decided_at: string | null;
  /** Goods vehicle booked to carry this deal from seller to buyer (see lib/transport.ts). */
  transport?: TransportBooking | null;
}

export type VehicleType = "two_wheeler" | "three_wheeler" | "tata_ace" | "pickup_8ft" | "truck_14ft";

/** Final, locked fare for a booked vehicle. All amounts in ₹. */
export interface FareBreakdown {
  base: number; // includes the first `base_km`
  distance: number; // per-km charge beyond base_km
  loading_help: number;
  platform_fee: number;
  gst: number;
  total: number;
}

export interface TransportBooking {
  id: string;
  provider: "mock-porter" | "porter";
  provider_ref: string; // the provider's order id
  vehicle: VehicleType;
  weight_kg: number;
  distance_km: number;
  loading_help: boolean;
  fare: FareBreakdown;
  booked_by_shop_id: string;
  status: "booked" | "cancelled";
  booked_at: string;
  cancelled_at: string | null;
  driver: { name: string; phone: string; vehicle_number: string };
  pickup_otp: string;
  tracking_url: string | null;
  /** Mock only: how much faster than real time the simulated trip runs, fixed at booking. */
  sim_speed?: number;
}

/** Orders created by an accepted market deal carry this note prefix. Their stock is already on the shelf. */
export const MARKET_ORDER_NOTE = "market:";
export const isMarketOrder = (o: Pick<Order, "note">): boolean => !!o.note?.startsWith(MARKET_ORDER_NOTE);

/** One item in a joint order: what the shop that started it is ordering. */
export interface JointItem {
  sku_id: string;
  name: string;
  unit_cost: number;
  distributor_name: string;
  /** The starting shop's own quantity. */
  qty: number;
}

/** A neighbour's "add me in": `qty` of one item. A later pledge for the same item replaces it. */
export interface JointPledge {
  shop_id: string;
  shop_name: string;
  sku_id: string;
  qty: number;
  at: string;
}

export type JointStatus = "open" | "closed";

/**
 * "Shall we order these together?" sent by one shop to every neighbour shop.
 * Neighbours add their quantity per item; the starting shop then places one bigger order.
 * Pledges live inside the row; `version` makes concurrent pledges safe (compare-and-set).
 */
export interface JointProposal {
  id: string;
  shop_id: string;
  shop_name: string;
  status: JointStatus;
  items: JointItem[];
  pledges: JointPledge[];
  /** Neighbour shop ids it was sent to. */
  sent_to: string[];
  version: number;
  created_at: string;
  expires_at: string;
}
