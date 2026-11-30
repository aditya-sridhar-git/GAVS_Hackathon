-- Neighbour market: shops sell dead / near-expiry stock to nearby shops at a discount.
-- Safe to run on a database that already has 0001 + 0002.

alter table shops add column if not exists lat double precision;
alter table shops add column if not exists lng double precision;
alter table shops add column if not exists market_radius_km numeric not null default 3;

-- Demo shops (Koramangala). The HSR demo shop is created by the seed itself.
update shops set lat = 12.9346, lng = 77.619 where id = 'shop-sharma';
update shops set lat = 12.94, lng = 77.626 where id = 'shop-lakshmi';
update shops set lat = 12.928, lng = 77.628 where id = 'shop-balaji';

create table if not exists market_listings (
  id text primary key,
  seller_shop_id text not null references shops(id) on delete cascade,
  sku_id text not null,
  name text not null,
  qty_available integer not null check (qty_available >= 0),
  unit_price numeric not null check (unit_price > 0),
  seller_unit_cost numeric not null,
  mrp numeric not null,
  expiry_date date,
  reason text not null,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists market_listings_seller_idx on market_listings(seller_shop_id);
create index if not exists market_listings_status_idx on market_listings(status);

create table if not exists market_deals (
  id text primary key,
  listing_id text not null references market_listings(id) on delete cascade,
  seller_shop_id text not null references shops(id) on delete cascade,
  buyer_shop_id text not null references shops(id) on delete cascade,
  sku_id text not null,
  name text not null,
  qty integer not null check (qty > 0),
  unit_price numeric not null,
  total numeric not null,
  expiry_date date,
  status text not null default 'requested',
  order_id text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists market_deals_buyer_idx on market_deals(buyer_shop_id);
create index if not exists market_deals_seller_idx on market_deals(seller_shop_id);

-- Server-only access, like every other table.
alter table market_listings enable row level security;
alter table market_deals enable row level security;
