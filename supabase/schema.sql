create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  track text not null check (track in ('work','training')),
  title text not null,
  company text not null,
  url text not null,
  city text,
  training_start text,
  deadline date,
  german_level text not null default 'unspecified' check (german_level in ('A1','A2','B1','B2','C1','C2','not_required','unspecified')),
  german_text text,
  abroad text not null default 'unclear' check (abroad in ('available','unavailable','unclear')),
  abroad_excerpt text,
  suitability text not null default 'needs_review' check (suitability in ('suitable','needs_review','not_suitable')),
  status text not null default 'researching' check (status in ('researching','preparing','applied','following_up','interview','accepted','rejected','withdrawn')),
  applied_on date,
  next_follow_up date,
  follow_up_done_on date,
  next_step text,
  notes text,
  archived boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.status_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_at timestamptz not null default now()
);

alter table public.opportunities enable row level security;
alter table public.status_changes enable row level security;

create index if not exists opportunities_user_idx on public.opportunities(user_id, created_at desc);
create index if not exists status_changes_opp_idx on public.status_changes(opportunity_id, changed_at);

drop policy if exists own_opportunities_select on public.opportunities;
create policy own_opportunities_select on public.opportunities for select using (auth.uid() = user_id);
drop policy if exists own_opportunities_insert on public.opportunities;
create policy own_opportunities_insert on public.opportunities for insert with check (auth.uid() = user_id);
drop policy if exists own_opportunities_update on public.opportunities;
create policy own_opportunities_update on public.opportunities for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_opportunities_delete on public.opportunities;
create policy own_opportunities_delete on public.opportunities for delete using (auth.uid() = user_id);

drop policy if exists own_status_changes_select on public.status_changes;
create policy own_status_changes_select on public.status_changes for select using (auth.uid() = user_id);
drop policy if exists own_status_changes_insert on public.status_changes;
create policy own_status_changes_insert on public.status_changes for insert with check (auth.uid() = user_id);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.opportunities to authenticated;
grant select, insert on public.status_changes to authenticated;

select 'schema ready' as result;
