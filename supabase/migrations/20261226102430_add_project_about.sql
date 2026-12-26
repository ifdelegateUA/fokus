-- Опис проєкту.
alter table public.projects
  add column about text not null default '' check (char_length(about) <= 1000);
