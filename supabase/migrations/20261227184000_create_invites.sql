-- Одноразові запрошення для реєстрації. Зберігаємо лише SHA-256 коду, сам код є тільки в посиланні.
-- Доступ має тільки функція join, застосунок цієї таблиці не бачить.
create table public.invites (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated, service_role;
grant select, update on public.invites to service_role;
