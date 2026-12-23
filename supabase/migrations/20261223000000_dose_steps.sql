-- Кроки дози уколу: «з цього дня така доза» (або нова ручка на тій самій дозі).
-- Наявні таблиці й записи не змінюються.
create table public.dose_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  med_id uuid not null references public.meds (id) on delete cascade,
  dose_mg numeric not null check (dose_mg > 0 and dose_mg <= 100),
  start_day date not null,
  pen_doses smallint check (pen_doses between 1 and 12),
  created_at timestamptz not null default now(),
  unique (med_id, start_day)
);
create index dose_steps_user_id_idx on public.dose_steps (user_id);

alter table public.dose_steps enable row level security;
create policy "own dose steps" on public.dose_steps for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.dose_steps from anon;
grant select, insert, update, delete on public.dose_steps to authenticated;
grant all on public.dose_steps to service_role;

-- Перший крок береться з найпершого відміченого уколу (доза й день), нічого не вигадується.
insert into public.dose_steps (user_id, med_id, dose_mg, start_day)
select distinct on (i.med_id) i.user_id, i.med_id, i.dose_mg, i.day
from public.intakes i
join public.meds m on m.id = i.med_id
where m.track_sites and i.status = 'taken' and i.dose_mg is not null
order by i.med_id, i.day;
