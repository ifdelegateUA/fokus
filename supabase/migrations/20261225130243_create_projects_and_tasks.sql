-- «Фокус»: проєкти й задачі. Кожен рядок належить одному користувачу.
create table public.projects (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null default '' check (char_length(name) <= 60),
  pos double precision not null default 0,
  deleted boolean not null default false,
  changed_at bigint not null,
  primary key (user_id, id)
);

create table public.tasks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  body text not null default '' check (char_length(body) <= 300),
  place text not null default 'next' check (place in ('focus', 'next', 'wait', 'done')),
  project_id text not null default '',
  due_date date,
  due_time text not null default '' check (due_time ~ '^(([01][0-9]|2[0-3]):[0-5][0-9])?$'),
  note text not null default '' check (char_length(note) <= 2000),
  done_at bigint not null default 0,
  pos double precision not null default 0,
  deleted boolean not null default false,
  changed_at bigint not null,
  primary key (user_id, id)
);

-- Старіша зміна з іншого пристрою не затирає новішу.
create function public.keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.changed_at < old.changed_at then return null; end if;
  return new;
end $$;
revoke execute on function public.keep_newest() from public, anon, authenticated;

create trigger projects_keep_newest before update on public.projects
  for each row execute function public.keep_newest();
create trigger tasks_keep_newest before update on public.tasks
  for each row execute function public.keep_newest();

alter table public.projects enable row level security;
alter table public.tasks enable row level security;

revoke all on public.projects, public.tasks from anon, authenticated;
grant select, insert, update on public.projects, public.tasks to authenticated;

create policy "own projects: read" on public.projects for select to authenticated using ((select auth.uid()) = user_id);
create policy "own projects: add" on public.projects for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own projects: change" on public.projects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own tasks: read" on public.tasks for select to authenticated using ((select auth.uid()) = user_id);
create policy "own tasks: add" on public.tasks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own tasks: change" on public.tasks for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
