-- Organiser database: one table per board (apps, tasks, slots).
-- Each row is one card, stored as JSON in `data`, exactly the shape the app
-- already uses. Row-level security means each signed-in user can only see
-- and change their own rows. Safe to run more than once.

create table if not exists public.apps (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create table if not exists public.tasks (like public.apps including all);
create table if not exists public.slots (like public.apps including all);

-- `like ... including all` copies columns, defaults and the primary key, but
-- not the foreign key, so add it to the two copies.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_user_id_fkey') then
    alter table public.tasks add constraint tasks_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'slots_user_id_fkey') then
    alter table public.slots add constraint slots_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
  end if;
end $$;

-- Table access for signed-in users only (row-level security below still limits
-- each user to their own rows). Signed-out visitors get no access at all.
grant select, insert, update, delete on public.apps, public.tasks, public.slots to authenticated;
revoke all on public.apps, public.tasks, public.slots from anon;

-- Sets updated_at to now on every change (used by the triggers below).
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Only the signed-in owner of a row can read, add, change or delete it.
do $$
declare t text;
begin
  foreach t in array array['apps', 'tasks', 'slots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
    -- Keep updated_at current on every change.
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format(
      'create trigger touch_updated_at before update on public.%I
         for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Live updates: the app is told when any of its rows change.
do $$
declare t text;
begin
  foreach t in array array['apps', 'tasks', 'slots'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
