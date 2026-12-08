-- Joint orders: one shop proposes ordering items together for the bulk rate, every
-- neighbour shop is notified and can add its own quantity per item.
-- Pledges are kept inside the row (jsonb); `version` lets the app update it with
-- compare-and-set so two neighbours adding at once don't overwrite each other.

create table if not exists joint_proposals (
  id text primary key,
  shop_id text not null references shops(id) on delete cascade,
  shop_name text not null,
  status text not null default 'open',
  items jsonb not null default '[]'::jsonb,
  pledges jsonb not null default '[]'::jsonb,
  sent_to text[] not null default '{}',
  version integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists joint_proposals_shop_idx on joint_proposals(shop_id);
create index if not exists joint_proposals_created_idx on joint_proposals(created_at desc);

alter table joint_proposals enable row level security;
