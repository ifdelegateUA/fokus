-- Колір проєкту: готова назва або будь-який #rrggbb з палітри.
alter table public.projects drop constraint projects_color_check;
alter table public.projects add constraint projects_color_check check (color ~ '^([a-z]{0,12}|#[0-9a-f]{6})$');
