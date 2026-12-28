-- Вкладка «Notes»: нотатки. Кожен рядок бачить лише його власник.
create table public.notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  title text not null default '' check (char_length(title) <= 120),
  -- Шматки тексту [текст, позначки, колір], див. notes.js.
  body jsonb not null default '[]' check (jsonb_typeof(body) = 'array' and octet_length(body::text) <= 2000000),
  deleted boolean not null default false,
  changed_at bigint not null,
  synced_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index notes_user_synced on public.notes (user_id, synced_at);

create trigger notes_keep_newest before insert or update on public.notes
  for each row execute function public.keep_newest();

alter table public.notes enable row level security;
revoke all on public.notes from anon, authenticated;
grant select, insert, update on public.notes to authenticated;

create policy "own notes: read" on public.notes for select to authenticated using ((select auth.uid()) = user_id);
create policy "own notes: add" on public.notes for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own notes: change" on public.notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
