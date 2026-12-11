-- ============================================================================
-- Phase 4: billing webhook integrity, observable cleanup, operational health.
--
-- Additive only: no column is dropped or renamed, no existing row loses data,
-- plan entitlements are unchanged. Rollback: supabase/rollback/20261213000000_down.sql
--
-- 1. Billing: one transaction records AND applies a Razorpay event, so a
--    recorded event can never hide a failed plan update. Events older than
--    the last one applied to a shop are recorded as "stale" and change nothing
--    (out-of-order delivery). Duplicates are no-ops.
-- 2. Cleanup: per-file retry with backoff, failure tracking, a run log,
--    orphaned-object detection, and metadata purge on every run.
-- 3. ops_health(): one call that says whether retention promises and billing
--    processing are being kept. Service role only.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Billing
-- ---------------------------------------------------------------------------
alter table public.billing_events
  add column processed_at     timestamptz,
  add column outcome          text,
  add column error            text,
  add column attempts         integer not null default 1,
  add column subscription_id  text,
  add column event_created_at timestamptz;

-- Rows written by the old webhook were handled (or skipped) at insert time.
update public.billing_events
   set processed_at = created_at, outcome = coalesce(outcome, 'legacy')
 where processed_at is null;

create index billing_events_unprocessed_idx on public.billing_events (created_at) where processed_at is null;

-- Last Razorpay event time applied to the shop's plan (out-of-order guard).
alter table public.shops add column billing_event_at timestamptz;

create function public.apply_billing_event(
  p_event_id        text,
  p_event           text,
  p_subscription_id text,
  p_customer_id     text,
  p_period_end      timestamptz,
  p_event_at        timestamptz,
  p_payload         jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev      public.billing_events%rowtype;
  shop    public.shops%rowtype;
  result  text;
begin
  if p_event_id is null or char_length(p_event_id) not between 1 and 200 then
    raise exception 'invalid event id' using errcode = 'check_violation';
  end if;

  -- Serialise deliveries of the same event.
  perform pg_advisory_xact_lock(hashtext('billing:' || p_event_id));

  select * into ev from public.billing_events where event_id = p_event_id for update;
  if found and ev.processed_at is not null then
    return 'duplicate';
  end if;

  if found then
    -- A retry of a delivery that failed earlier (or was only logged as failed).
    update public.billing_events
       set attempts = attempts + 1,
           event = p_event,
           payload = coalesce(p_payload, payload),
           subscription_id = coalesce(p_subscription_id, subscription_id),
           event_created_at = coalesce(p_event_at, event_created_at)
     where id = ev.id;
  else
    insert into public.billing_events (event_id, event, payload, subscription_id, event_created_at)
    values (p_event_id, p_event, coalesce(p_payload, '{}'::jsonb), p_subscription_id, p_event_at);
  end if;

  -- Only a subscription this service created can change a shop's plan.
  if p_subscription_id is not null then
    select * into shop from public.shops where razorpay_subscription_id = p_subscription_id for update;
  end if;

  if shop.id is null then
    result := 'unknown_subscription';
  elsif shop.billing_event_at is not null and p_event_at < shop.billing_event_at then
    result := 'stale';
  elsif p_event in ('subscription.activated', 'subscription.charged', 'subscription.resumed') then
    update public.shops
       set plan = 'pro',
           -- Never shorten time already paid for; 3 days grace for late renewals.
           plan_expires_at = case
             when p_period_end is null then null
             when plan = 'pro' and plan_expires_at is not null
               then greatest(plan_expires_at, p_period_end + interval '3 days')
             else p_period_end + interval '3 days'
           end,
           razorpay_customer_id = coalesce(p_customer_id, razorpay_customer_id),
           billing_event_at = greatest(coalesce(billing_event_at, p_event_at), p_event_at)
     where id = shop.id;
    result := 'applied';
  elsif p_event in ('subscription.cancelled', 'subscription.completed', 'subscription.halted', 'subscription.paused') then
    -- Paid time is honoured: Pro stays until the end of the current period.
    update public.shops
       set plan_expires_at = coalesce(p_period_end, now()),
           billing_event_at = greatest(coalesce(billing_event_at, p_event_at), p_event_at)
     where id = shop.id;
    result := 'applied';
  else
    result := 'ignored_event';
  end if;

  update public.billing_events
     set processed_at = now(),
         outcome = result,
         shop_id = shop.id,
         error = null
   where event_id = p_event_id;
  return result;
end;
$$;

-- Called (in its own transaction) when apply_billing_event failed, so the
-- failure is visible to operators. The event stays unprocessed; Razorpay's
-- retry then applies it.
create function public.record_billing_failure(p_event_id text, p_event text, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.billing_events (event_id, event, payload, error)
  values (p_event_id, coalesce(p_event, 'unknown'), '{}'::jsonb, left(p_error, 500))
  on conflict (event_id) do update
    set error = left(excluded.error, 500)
    where public.billing_events.processed_at is null;
$$;

-- ---------------------------------------------------------------------------
-- 2. Cleanup
-- ---------------------------------------------------------------------------
alter table public.print_jobs
  add column cleanup_attempts     integer not null default 0,
  add column cleanup_attempted_at timestamptz,
  add column cleanup_error        text;

-- Same transition rules as before; cleanup bookkeeping (attempt counters)
-- no longer moves updated_at, which drives the 10-minute reprint window.
create or replace function public.enforce_job_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.status, new.reject_reason, new.page_count, new.size_bytes, new.file_deleted_at)
     is distinct from (old.status, old.reject_reason, old.page_count, old.size_bytes, old.file_deleted_at) then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  if current_user <> 'authenticated' or old.status = new.status then
    return new;
  end if;
  if (old.status, new.status) in (
       ('pending'::public.job_status,  'printing'::public.job_status),
       ('pending'::public.job_status,  'rejected'::public.job_status),
       ('printing'::public.job_status, 'printed'::public.job_status),
       ('printing'::public.job_status, 'pending'::public.job_status),   -- print failed, back to queue
       ('printing'::public.job_status, 'rejected'::public.job_status)
     ) then
    return new;
  end if;
  raise exception 'illegal job status change % -> %', old.status, new.status
    using errcode = 'check_violation';
end;
$$;
revoke execute on function public.enforce_job_transition() from public, anon, authenticated;

create table public.cleanup_runs (
  id              bigint generated always as identity primary key,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  cleaned         integer not null default 0,
  failed          integer not null default 0,
  orphans_removed integer not null default 0,
  error           text
);
alter table public.cleanup_runs enable row level security;
revoke all on public.cleanup_runs from anon, authenticated;
grant select, insert, update, delete on public.cleanup_runs to service_role;

-- Same signature as before. Files that failed to delete are retried with a
-- growing delay (10 min x attempts, max 2 h) and never starve other files.
create or replace function public.jobs_needing_cleanup(p_limit integer default 200)
returns table (id uuid, storage_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.storage_path
  from public.print_jobs j
  where j.file_deleted_at is null
    and (
         j.expires_at < now()
      or (j.status in ('printed', 'rejected') and j.updated_at < now() - interval '10 minutes')
      or (j.status = 'uploading' and j.created_at < now() - interval '1 hour')
    )
    and (
         j.cleanup_attempted_at is null
      or j.cleanup_attempted_at < now() - interval '10 minutes' * least(j.cleanup_attempts, 12)
    )
  order by j.cleanup_attempts, j.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

create function public.record_cleanup_failure(p_ids uuid[], p_error text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.print_jobs
     set cleanup_attempts = cleanup_attempts + 1,
         cleanup_attempted_at = now(),
         cleanup_error = left(p_error, 300)
   where id = any (p_ids) and file_deleted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Job metadata (customer names) is kept 30 days; run logs 90 days; billing
-- events keep only minimal fields (see billing-webhook) and are kept for
-- accounting.
create function public.purge_expired_metadata()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.print_jobs
   where created_at < now() - interval '30 days'
     and file_deleted_at is not null;
  get diagnostics n = row_count;
  delete from public.cleanup_runs where started_at < now() - interval '90 days';
  return n;
end;
$$;

-- Kept for the deployed cleanup function; now also clears the error fields.
create or replace function public.mark_jobs_cleaned(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.print_jobs
     set file_deleted_at = now(),
         cleanup_error = null,
         status = case
                    when status in ('uploading', 'pending', 'printing') then 'expired'::public.job_status
                    else status
                  end
   where id = any (p_ids) and file_deleted_at is null;
  get diagnostics n = row_count;
  perform public.purge_expired_metadata();
  return n;
end;
$$;

-- Objects in the jobs bucket that should not exist: older than the 24 h
-- retention limit, or belonging to a job already marked as cleaned (a delete
-- that silently failed), or with no job row at all.
create function public.orphan_job_objects(p_limit integer default 200)
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  left join public.print_jobs j on j.storage_path = o.name
  where o.bucket_id = 'jobs'
    and o.created_at < now() - interval '15 minutes'
    and (
         j.id is null
      or j.file_deleted_at is not null
      or o.created_at < now() - interval '25 hours'
    )
  order by o.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

-- ---------------------------------------------------------------------------
-- 3. Operational health (service role only; used by ops-health + alerts)
-- ---------------------------------------------------------------------------
create function public.ops_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'checked_at', now(),
    -- Files still stored more than 30 min past the 24 h retention limit.
    'overdue_files', (select count(*) from public.print_jobs
                       where file_deleted_at is null and expires_at < now() - interval '30 minutes'),
    'cleanup_failing_files', (select count(*) from public.print_jobs
                               where file_deleted_at is null and cleanup_attempts >= 3),
    'stored_objects_past_retention', (select count(*) from storage.objects
                                       where bucket_id = 'jobs' and created_at < now() - interval '25 hours'),
    'last_cleanup_finished_at', (select max(finished_at) from public.cleanup_runs where error is null),
    'cleanup_runs_failed_24h', (select count(*) from public.cleanup_runs
                                 where error is not null and started_at > now() - interval '24 hours'),
    'billing_unprocessed', (select count(*) from public.billing_events
                             where processed_at is null and created_at < now() - interval '30 minutes'),
    'billing_errors_24h', (select count(*) from public.billing_events
                            where error is not null and created_at > now() - interval '24 hours')
  );
$$;

-- ---------------------------------------------------------------------------
-- Privileges: every new function is service-role only.
-- ---------------------------------------------------------------------------
revoke execute on function public.apply_billing_event(text, text, text, text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;
revoke execute on function public.record_billing_failure(text, text, text) from public, anon, authenticated;
revoke execute on function public.record_cleanup_failure(uuid[], text)     from public, anon, authenticated;
revoke execute on function public.purge_expired_metadata()                 from public, anon, authenticated;
revoke execute on function public.orphan_job_objects(integer)              from public, anon, authenticated;
revoke execute on function public.ops_health()                             from public, anon, authenticated;
revoke execute on function public.jobs_needing_cleanup(integer)            from public, anon, authenticated;
revoke execute on function public.mark_jobs_cleaned(uuid[])                from public, anon, authenticated;

grant execute on function public.apply_billing_event(text, text, text, text, timestamptz, timestamptz, jsonb) to service_role;
grant execute on function public.record_billing_failure(text, text, text) to service_role;
grant execute on function public.record_cleanup_failure(uuid[], text)     to service_role;
grant execute on function public.purge_expired_metadata()                 to service_role;
grant execute on function public.orphan_job_objects(integer)              to service_role;
grant execute on function public.ops_health()                             to service_role;
grant execute on function public.jobs_needing_cleanup(integer)            to service_role;
grant execute on function public.mark_jobs_cleaned(uuid[])                to service_role;
grant update on public.billing_events to service_role;
