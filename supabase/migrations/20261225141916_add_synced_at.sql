-- Коли запис оновлено на сервері: пристрої завантажують лише новіше.
alter table public.projects add column synced_at timestamptz not null default clock_timestamp();
alter table public.tasks add column synced_at timestamptz not null default clock_timestamp();

create or replace function public.keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.changed_at < old.changed_at then return null; end if;
  new.synced_at := clock_timestamp();
  return new;
end $$;

drop trigger projects_keep_newest on public.projects;
drop trigger tasks_keep_newest on public.tasks;
create trigger projects_keep_newest before insert or update on public.projects
  for each row execute function public.keep_newest();
create trigger tasks_keep_newest before insert or update on public.tasks
  for each row execute function public.keep_newest();

create index projects_user_synced on public.projects (user_id, synced_at);
create index tasks_user_synced on public.tasks (user_id, synced_at);
