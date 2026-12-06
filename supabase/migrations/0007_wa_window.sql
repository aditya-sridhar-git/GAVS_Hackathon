-- When the linked owner last messaged on WhatsApp. The morning brief uses it to know whether
-- WhatsApp's 24-hour window is open (free text and buttons) or an approved template is needed.
alter table shops add column if not exists wa_last_inbound timestamptz;
