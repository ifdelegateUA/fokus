-- Колір проєкту й повторення задачі. month:31 означає «щомісяця 31-го або в останній день місяця».
alter table public.projects
  add column color text not null default '' check (color ~ '^[a-z]{0,12}$');
alter table public.tasks
  add column repeat text not null default '' check (repeat ~ '^(day|workday|week|month:([1-9]|[12][0-9]|3[01]))?$');
