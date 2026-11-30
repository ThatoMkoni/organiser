-- Stage 6: phone notifications. Safe to run more than once.
-- The daily job's secret is NOT in this file: it is stored in Supabase Vault
-- (as organiser_cron_secret) separately, so this file can live in the repo.

-- Where to send notifications: one row per phone or browser that turned them on.
create table if not exists public.push_subs (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint   text not null,
  sub        jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
grant select, insert, update, delete on public.push_subs to authenticated;
revoke all on public.push_subs from anon;
-- The daily notify function runs as service_role (server-side only): it reads
-- everyone's deadlines and subscriptions, and removes dead subscriptions.
grant select on public.apps, public.tasks, public.push_subs to service_role;
grant delete on public.push_subs to service_role;
alter table public.push_subs enable row level security;
drop policy if exists "own rows" on public.push_subs;
create policy "own rows" on public.push_subs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Daily job: pg_cron runs it, pg_net makes the web request to the function.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 07:30 UTC = 07:30 in winter (GMT), 08:30 in summer (BST).
select cron.unschedule('organiser-daily') where exists (select 1 from cron.job where jobname = 'organiser-daily');
select cron.schedule('organiser-daily', '30 7 * * *', $job$
  select net.http_post(
    url := 'https://ybquloeeqtrvqwqsqdpy.supabase.co/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'organiser_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$job$);
