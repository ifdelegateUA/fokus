-- Колір плитки нотатки; порожній рядок означає «без кольору».
alter table public.notes add column color text not null default '' check (color ~ '^([a-z]{0,12}|#[0-9a-f]{6})$');
