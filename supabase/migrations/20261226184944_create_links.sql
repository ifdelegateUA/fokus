-- Вкладка «Tools»: корисні посилання. Кожен рядок бачить лише його власник.
create table public.links (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null default '' check (char_length(name) <= 60),
  url text not null default '' check (char_length(url) <= 2000 and url ~ '^(https?://.+)?$'),
  color text not null default '' check (color ~ '^([a-z]{0,12}|#[0-9a-f]{6})$'),
  pos double precision not null default 0,
  deleted boolean not null default false,
  changed_at bigint not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index links_user_synced on public.links (user_id, synced_at);

create trigger links_keep_newest before insert or update on public.links
  for each row execute function public.keep_newest();

alter table public.links enable row level security;
revoke all on public.links from anon, authenticated;
grant select, insert, update on public.links to authenticated;

create policy "own links: read" on public.links for select to authenticated using ((select auth.uid()) = user_id);
create policy "own links: add" on public.links for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own links: change" on public.links for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
