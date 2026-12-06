-- Separate, explicit consent for the distributor demand view (/insights).
-- Off by default: buying with neighbours no longer implies publishing demand.
alter table shops add column if not exists share_insights boolean not null default false;
-- The demo shops exist to show the feature.
update shops set share_insights = true where is_demo;
