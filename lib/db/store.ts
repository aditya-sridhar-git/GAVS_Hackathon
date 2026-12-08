import type {
  AgentRun,
  AppUser,
  Batch,
  Bill,
  CreditEntry,
  DealStatus,
  Distributor,
  JointProposal,
  Listing,
  MarketDeal,
  Order,
  OrderStatus,
  Shop,
  Sku,
  SkuAlias,
  StockEvent,
  TransportBooking,
} from "../types";

export interface SeedData {
  shops: Shop[];
  distributors: Distributor[];
  batches: Batch[];
  events: StockEvent[];
  bills: Bill[];
  credit: CreditEntry[];
  orders: Order[];
  aliases: SkuAlias[];
  customSkus: Sku[];
  listings: Listing[];
  deals: MarketDeal[];
}

export interface ListingFilter {
  sellerIds?: string[];
  status?: Listing["status"];
}

/** Persistence boundary. Supabase in production, in-memory for local/demo. */
export interface Store {
  readonly kind: "supabase" | "memory";

  /**
   * First-time demo seeding, safe when several server instances start at once: exactly one
   * of them seeds ("seeded"); the others get "busy" and should wait for the demo to appear.
   */
  seedDemo(data: SeedData): Promise<"seeded" | "busy">;
  listShops(): Promise<Shop[]>;
  getShop(id: string): Promise<Shop | null>;
  findShopByPhone(phone: string): Promise<Shop | null>;
  findShopByLinkCode(code: string): Promise<Shop | null>;
  findShopByTelegram(chatId: string): Promise<Shop | null>;
  createShop(shop: Shop, distributors: Distributor[]): Promise<void>;
  /** Undo createShop for a brand-new shop (sign-up rollback). Only removes the shop and its distributors. */
  deleteNewShop(id: string): Promise<void>;
  updateShop(id: string, patch: Partial<Shop>): Promise<void>;

  createUser(user: AppUser): Promise<void>;
  findUserByUsername(username: string): Promise<AppUser | null>;
  getUser(id: string): Promise<AppUser | null>;

  listCustomSkus(shopId: string): Promise<Sku[]>;
  addCustomSku(sku: Sku): Promise<void>;
  listAliases(shopId: string): Promise<SkuAlias[]>;
  addAliases(aliases: SkuAlias[]): Promise<void>;

  listDistributors(shopId: string): Promise<Distributor[]>;
  addDistributor(d: Distributor): Promise<void>;

  listBatches(shopId: string): Promise<Batch[]>;
  addBatches(batches: Batch[]): Promise<void>;

  listEvents(shopId: string): Promise<StockEvent[]>;
  addEvents(events: StockEvent[]): Promise<void>;

  addBill(bill: Bill): Promise<void>;
  listBills(shopId: string): Promise<Bill[]>;

  listCredit(shopId: string): Promise<CreditEntry[]>;
  addCredit(entries: CreditEntry[]): Promise<void>;

  listOrders(shopId: string): Promise<Order[]>;
  getOrder(id: string): Promise<Order | null>;
  addOrder(order: Order): Promise<void>;
  updateOrder(id: string, patch: Partial<Order>, expectStatus?: OrderStatus): Promise<boolean>;

  /** Neighbour market. Writes go through lib/marketplace.ts only. */
  listListings(filter?: ListingFilter): Promise<Listing[]>;
  getListing(id: string): Promise<Listing | null>;
  addListing(listing: Listing): Promise<void>;
  /** Conditional update: applies only if every field in `expect` still matches. */
  updateListing(id: string, patch: Partial<Listing>, expect?: Partial<Pick<Listing, "status" | "qty_available">>): Promise<boolean>;
  /** Deals where the shop is buyer or seller, newest first. */
  listDeals(shopId: string): Promise<MarketDeal[]>;
  getDeal(id: string): Promise<MarketDeal | null>;
  addDeal(deal: MarketDeal): Promise<void>;
  updateDeal(id: string, patch: Partial<MarketDeal>, expectStatus?: DealStatus): Promise<boolean>;
  /**
   * Sets an accepted deal's vehicle booking, only if its current booking id is
   * still `expectId` (null = none). False when someone else changed it first.
   */
  setDealTransport(id: string, transport: TransportBooking, expectId: string | null): Promise<boolean>;

  /** Joint orders. Writes go through lib/joint.ts only. Open or recent proposals, newest first. */
  listJointProposals(): Promise<JointProposal[]>;
  getJointProposal(id: string): Promise<JointProposal | null>;
  addJointProposal(p: JointProposal): Promise<void>;
  /** Compare-and-set: applies only if the row is still at `expectVersion`, and bumps the version. */
  updateJointProposal(id: string, patch: Partial<JointProposal>, expectVersion: number): Promise<boolean>;

  addAgentRun(run: AgentRun): Promise<void>;
  listAgentRuns(shopId: string, limit?: number): Promise<AgentRun[]>;

  /** Replaces the demo shops' data only. Real shops and accounts are never touched. */
  resetDemo(data: SeedData): Promise<void>;

  /** Throws if the database is missing tables/columns this version needs. */
  checkSchema(): Promise<void>;

  /** Optional: keep the original bill/khata photo. Returns the storage path. */
  uploadImage?(path: string, data: Uint8Array, contentType: string): Promise<string>;
}
