-- Rollback for migrations/20261213000000_phase4_billing_cleanup_ops.sql
--
-- NOT a migration (kept outside supabase/migrations on purpose). Run in the SQL
-- editor ONLY after redeploying the previous Edge Functions (billing-webhook,
-- cleanup) from the Phase 3 commit, otherwise the new functions would call
-- RPCs that no longer exist. Then delete the migration row:
--   delete from supabase_migrations.schema_migrations where version = '20261213000000';
--
-- Data impact: drops the cleanup run log and the new tracking columns
-- (attempt counters, processing outcome). Shops, plans, jobs and billing
-- events themselves are kept.

begin;

drop function if exists public.ops_health();
drop function if exists public.orphan_job_objects(integer);
drop function if exists public.record_cleanup_failure(uuid[], text);
drop function if exists public.record_billing_failure(text, text, text);
drop function if exists public.apply_billing_event(text, text, text, text, timestamptz, timestamptz, jsonb);

-- Restore the original cleanup functions (from the init migration).
create or replace function public.jobs_needing_cleanup(p_limit integer default 200)
returns table (id uuid, storage_path text)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.storage_path
  from public.print_jobs j
  where j.file_deleted_at is null
    and (
         j.expires_at < now()
      or (j.status in ('printed', 'rejected') and j.updated_at < now() - interval '10 minutes')
      or (j.status = 'uploading' and j.created_at < now() - interval '1 hour')
    )
  order by j.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

create or replace function public.mark_jobs_cleaned(p_ids uuid[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  update public.print_jobs
     set file_deleted_at = now(),
         status = case
                    when status in ('uploading', 'pending', 'printing') then 'expired'::public.job_status
                    else status
                  end
   where id = any (p_ids);
  get diagnostics n = row_count;
  delete from public.print_jobs
   where created_at < now() - interval '30 days'
     and file_deleted_at is not null;
  return n;
end;
$$;

create or replace function public.enforce_job_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if current_user <> 'authenticated' or old.status = new.status then
    return new;
  end if;
  if (old.status, new.status) in (
       ('pending'::public.job_status,  'printing'::public.job_status),
       ('pending'::public.job_status,  'rejected'::public.job_status),
       ('printing'::public.job_status, 'printed'::public.job_status),
       ('printing'::public.job_status, 'pending'::public.job_status),
       ('printing'::public.job_status, 'rejected'::public.job_status)
     ) then
    return new;
  end if;
  raise exception 'illegal job status change % -> %', old.status, new.status
    using errcode = 'check_violation';
end;
$$;

drop function if exists public.purge_expired_metadata();
drop table if exists public.cleanup_runs;

alter table public.print_jobs
  drop column if exists cleanup_attempts,
  drop column if exists cleanup_attempted_at,
  drop column if exists cleanup_error;

alter table public.shops drop column if exists billing_event_at;

drop index if exists public.billing_events_unprocessed_idx;
alter table public.billing_events
  drop column if exists processed_at,
  drop column if exists outcome,
  drop column if exists error,
  drop column if exists attempts,
  drop column if exists subscription_id,
  drop column if exists event_created_at;

revoke update on public.billing_events from service_role;

commit;
