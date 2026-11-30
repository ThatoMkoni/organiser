-- Gmail sync: what the "mail" function found in recruitment emails, waiting for
-- you to apply or dismiss in the app. Same shape as apps/tasks/slots, so the
-- app reads it the same way. Only the classification is stored (company, step,
-- deadline, subject, link), never the email body. Safe to run more than once.
-- The row with id "_status" records when Gmail was last checked.

create table if not exists public.mail (like public.apps including all);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mail_user_id_fkey') then
    alter table public.mail add constraint mail_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
  end if;
end $$;

-- You can read and mark (add/dismiss) your own rows; the app saves with an upsert, which needs insert. Row-level security still limits you to your own rows.
grant select, insert, update, delete on public.mail to authenticated;
revoke all on public.mail from anon;
grant select, insert, update, delete on public.mail to service_role;
alter table public.mail enable row level security;
drop policy if exists "own rows" on public.mail;
create policy "own rows" on public.mail for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop trigger if exists touch_updated_at on public.mail;
create trigger touch_updated_at before update on public.mail
  for each row execute function public.touch_updated_at();

-- Live updates, so a new email shows up in the open app straight away.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'mail') then
    alter publication supabase_realtime add table public.mail;
  end if;
end $$;
