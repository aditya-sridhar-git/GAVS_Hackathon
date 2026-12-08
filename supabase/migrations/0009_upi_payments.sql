-- Direct UPI payments between shops (no gateway: the site records, it never moves money).
-- Safe to run on a database that already has 0001–0008.

-- Where neighbours pay this shop. Null until the owner adds one; existing shops keep working.
alter table shops add column if not exists upi_id text;
alter table shops add column if not exists upi_updated_at timestamptz;

-- Demo shops get placeholder IDs on a made-up handle (never real ones).
update shops set upi_id = replace(id, 'shop-', '') || '.demo@demoupi' where is_demo and upi_id is null;

-- Buy now holds the units on the listing straight away (reserved), and the stock moves to the
-- buyer only when the seller confirms the goods payment (stock_moved). Older requests have no
-- hold and take the units on accept, as before; already-accepted deals moved their stock then.
alter table market_deals add column if not exists reserved boolean not null default false;
alter table market_deals add column if not exists stock_moved boolean not null default false;

-- One row per amount owed on a deal: the goods (buyer → seller) and, when a registered porter
-- carries it, the delivery fee (booker → porter). payee_name/payee_upi are copied in when the
-- row is created, so a later change to the payee's UPI ID can't redirect it.
create table if not exists market_payments (
  id text primary key,
  deal_id text not null references market_deals(id) on delete cascade,
  kind text not null check (kind in ('goods', 'delivery')),
  booking_id text,
  payer_shop_id text not null references shops(id) on delete cascade,
  payee_kind text not null check (payee_kind in ('shop', 'porter')),
  payee_id text not null,
  payee_name text not null,
  payee_upi text,
  amount numeric not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'claimed', 'confirmed', 'cancelled')),
  utr text check (utr ~ '^[0-9]{12}$'),
  disputed boolean not null default false,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  confirmed_at timestamptz
);
create index if not exists market_payments_deal_idx on market_payments(deal_id);
create index if not exists market_payments_payer_idx on market_payments(payer_shop_id);
create index if not exists market_payments_payee_idx on market_payments(payee_kind, payee_id);
alter table market_payments enable row level security;

-- Deals accepted before payments existed already moved their stock. Newer orders always have a
-- payment row, so running this file again never marks an unpaid order as moved.
update market_deals d set stock_moved = true
  where d.status = 'accepted' and not exists (select 1 from market_payments p where p.deal_id = d.id);

-- A UTR (bank reference) can back one payment only, ever. The primary key makes that atomic.
-- Rows stay when a claim is rejected, so the same UTR can be re-entered on its own payment
-- but never used on another one.
create table if not exists payment_utrs (
  utr text primary key check (utr ~ '^[0-9]{12}$'),
  -- Not a foreign key on purpose: the UTR stays used even if its payment row is ever removed.
  payment_id text not null,
  created_at timestamptz not null default now()
);
alter table payment_utrs enable row level security;

-- Append-only history: every status change of every payment, who made it and when.
create table if not exists payment_events (
  id text primary key,
  payment_id text not null references market_payments(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_kind text not null check (actor_kind in ('shop', 'porter')),
  actor_id text not null,
  utr text,
  note text,
  at timestamptz not null default now()
);
create index if not exists payment_events_payment_idx on payment_events(payment_id, at);
alter table payment_events enable row level security;

-- "Report a problem" on a payment. Kept for follow-up; nothing is changed or refunded automatically.
create table if not exists payment_reports (
  id text primary key,
  payment_id text not null references market_payments(id) on delete cascade,
  reporter_kind text not null check (reporter_kind in ('shop', 'porter')),
  reporter_id text not null,
  reason text not null,
  details text not null default '' check (char_length(details) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists payment_reports_payment_idx on payment_reports(payment_id);
alter table payment_reports enable row level security;

-- Audit of every UPI ID change (made only after re-entering the account password).
create table if not exists upi_id_changes (
  id text primary key,
  owner_kind text not null check (owner_kind in ('shop', 'porter')),
  owner_id text not null,
  old_upi text,
  new_upi text not null,
  user_id text not null,
  at timestamptz not null default now()
);
create index if not exists upi_id_changes_owner_idx on upi_id_changes(owner_kind, owner_id, at);
alter table upi_id_changes enable row level security;

-- Porters: delivery drivers with their own login. Shops in the same PIN code (or within the
-- porter's service radius) can book them, and pay the delivery fee to the porter's UPI ID.
create table if not exists porters (
  id text primary key,
  name text not null,
  phone text not null,
  vehicle text not null check (vehicle in ('two_wheeler', 'three_wheeler', 'tata_ace', 'pickup_8ft', 'truck_14ft')),
  vehicle_number text not null,
  pincode text not null,
  cluster_id text not null,
  lat double precision,
  lng double precision,
  service_radius_km numeric not null default 5 check (service_radius_km > 0 and service_radius_km <= 50),
  upi_id text,
  upi_updated_at timestamptz,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists porters_cluster_idx on porters(cluster_id);
alter table porters enable row level security;

-- A login now belongs to exactly one shop or one porter.
alter table app_users alter column shop_id drop not null;
alter table app_users add column if not exists porter_id text references porters(id) on delete cascade;
create index if not exists app_users_porter_idx on app_users(porter_id);
do $$ begin
  alter table app_users add constraint app_users_one_owner check ((shop_id is null) <> (porter_id is null));
exception when duplicate_object then null; end $$;
