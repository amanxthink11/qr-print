-- Rollback for migrations/20261214000000_phase5_business.sql
--
-- NOT a migration. Order:
--   1. Redeploy the Phase 4 Edge Functions (create-job, submit-job) and the
--      previous web portal + desktop build (they read the new columns).
--   2. Run this script.
--   3. delete from supabase_migrations.schema_migrations where version = '20261214000000';
--
-- Data impact: drops payment states, page ranges, estimates, the extra price
-- settings and the daily rollup table. Shops, plans and jobs are kept. Export
-- shop_daily_totals first if the figures are needed.

begin;

drop function if exists public.shop_daily_stats(date, date);
drop function if exists public.job_day_figures(text, date, date);
drop function if exists public.job_claim_payment(uuid, text);
drop trigger if exists print_jobs_payment on public.print_jobs;
drop function if exists public.enforce_payment_change();

-- Phase 4 purge (without the rollup).
create or replace function public.purge_expired_metadata()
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

drop table if exists public.shop_daily_totals;
drop function if exists public.job_sheets(integer, integer, boolean);

-- Previous public RPCs (from the plans migration).
drop function public.shop_public(text);
create function public.shop_public(p_shop_id text)
returns table (id text, name text, accepting_jobs boolean, is_live boolean,
               price_bw_paise integer, price_color_paise integer, upi_enabled boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.name, s.accepting_jobs,
         coalesce(s.last_seen_at > now() - interval '90 seconds', false),
         s.price_bw_paise, s.price_color_paise,
         s.upi_vpa is not null and public.effective_plan(s.plan, s.plan_expires_at) = 'pro'
  from public.shops s where s.id = p_shop_id;
$$;

drop function public.job_status_public(uuid, text);
create function public.job_status_public(p_job_id uuid, p_token text)
returns table (status public.job_status, reject_reason text, file_name text, page_count integer,
               copies integer, color boolean, duplex boolean, paper text, created_at timestamptz,
               shop_id text, shop_name text, price_bw_paise integer, price_color_paise integer,
               upi_vpa text, upi_name text)
language sql stable security definer set search_path = ''
as $$
  select j.status, j.reject_reason, j.file_name, j.page_count, j.copies,
         j.color, j.duplex, j.paper, j.created_at, s.id, s.name,
         s.price_bw_paise, s.price_color_paise,
         case when public.effective_plan(s.plan, s.plan_expires_at) = 'pro' then s.upi_vpa end,
         case when public.effective_plan(s.plan, s.plan_expires_at) = 'pro' then coalesce(s.upi_name, s.name) end
  from public.print_jobs j join public.shops s on s.id = j.shop_id
  where j.id = p_job_id and p_token is not null and char_length(p_token) between 20 and 200
    and j.status_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

revoke execute on function public.shop_public(text) from public;
revoke execute on function public.job_status_public(uuid, text) from public;
grant execute on function public.shop_public(text) to anon, authenticated;
grant execute on function public.job_status_public(uuid, text) to anon, authenticated;

alter table public.print_jobs
  drop constraint if exists print_jobs_paid_consistent,
  drop column if exists page_ranges,
  drop column if exists selected_pages,
  drop column if exists estimated_paise,
  drop column if exists payment_status,
  drop column if exists payment_method,
  drop column if exists payment_amount_paise,
  drop column if exists payment_claimed_at,
  drop column if exists payment_confirmed_at;

alter table public.shops
  drop column if exists price_bw_duplex_paise,
  drop column if exists price_color_duplex_paise,
  drop column if exists price_letter_extra_paise,
  drop column if exists price_legal_extra_paise;

commit;
