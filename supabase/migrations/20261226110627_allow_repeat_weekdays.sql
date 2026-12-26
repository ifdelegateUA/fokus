-- Щотижня в обрані дні: week:1,4 означає понеділок і четвер (1 = понеділок, 7 = неділя).
alter table public.tasks drop constraint tasks_repeat_check;
alter table public.tasks add constraint tasks_repeat_check
  check (repeat ~ '^(day|workday|week(:[1-7](,[1-7]){0,6})?|month:([1-9]|[12][0-9]|3[01]))?$');
