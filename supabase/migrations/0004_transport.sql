-- Goods vehicle booked for an accepted market deal (seller → buyer).
-- Holds the provider's booking with its locked fare; null when none is booked.
alter table market_deals add column if not exists transport jsonb;
