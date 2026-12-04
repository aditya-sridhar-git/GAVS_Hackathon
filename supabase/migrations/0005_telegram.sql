-- Telegram bot: the chat linked to each shop (via the same one-time link code as WhatsApp).
alter table shops add column if not exists telegram_chat_id text;
create unique index if not exists shops_telegram_chat_idx on shops(telegram_chat_id) where telegram_chat_id is not null;
