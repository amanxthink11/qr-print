-- ============================================================================
-- Phase 5: shop business features.
--
-- Additive. Plan entitlements unchanged (Free 100 / Pro 10,000 jobs a month).
-- Rollback: supabase/rollback/20261214000000_down.sql
--
--  * More pricing options (two-sided rates, paper surcharges), set by owners.
--  * Page ranges, the selected page count and a frozen ESTIMATED charge per
--    job (computed by submit-job from the shop's prices at that moment).
--  * Payment state per job: unpaid / unverified (customer says they paid) /
--    paid (shop confirmed). A UPI link click never changes it.
--  * Daily figures per shop, with estimated charges and confirmed payments
--    kept apart. Job details are still deleted after 30 days; before that,
--    their numbers (no names, no files) are rolled up into shop_daily_totals.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Pricing
-- ---------------------------------------------------------------------------
alter table public.shops
  add column price_bw_duplex_paise    integer check (price_bw_duplex_paise    is null or price_bw_duplex_paise    between 0 and 100000),
  add column price_color_duplex_paise integer check (price_color_duplex_paise is null or price_color_duplex_paise between 0 and 100000),
  add column price_letter_extra_paise integer check (price_letter_extra_paise is null or price_letter_extra_paise between 0 and 100000),
  add column price_legal_extra_paise  integer check (price_legal_extra_paise  is null or price_legal_extra_paise  between 0 and 100000);

grant update (price_bw_duplex_paise, price_color_duplex_paise, price_letter_extra_paise, price_legal_extra_paise)
  on public.shops to authenticated;

-- ---------------------------------------------------------------------------
-- Jobs: page selection, estimate, payment
-- ---------------------------------------------------------------------------
alter table public.print_jobs
  add column page_ranges          text check (page_ranges is null or (char_length(page_ranges) <= 100 and page_ranges ~ '^[0-9]+(-[0-9]*)?(,[0-9]+(-[0-9]*)?)*$')),
  add column selected_pages       integer check (selected_pages is null or selected_pages >= 1),
  add column estimated_paise      integer check (estimated_paise is null or estimated_paise between 0 and 100000000),
  add column payment_status       text not null default 'unpaid' check (payment_status in ('unpaid', 'unverified', 'paid')),
  add column payment_method       text check (payment_method is null or payment_method in ('upi', 'cash', 'other')),
  add column payment_amount_paise integer check (payment_amount_paise is null or payment_amount_paise between 0 and 100000000),
  add column payment_claimed_at   timestamptz,
  add column payment_confirmed_at timestamptz,
  add constraint print_jobs_paid_consistent check (
    (payment_status = 'paid') = (payment_confirmed_at is not null)
    and (payment_status <> 'paid' or (payment_method is not null and payment_amount_paise is not null))
  );

grant update (payment_status, payment_method, payment_amount_paise) on public.print_jobs to authenticated;

-- Owners may confirm payment, correct it, or undo it; they cannot claim a
-- payment on the customer's behalf ("unverified" comes only from the customer).
create function public.enforce_payment_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.payment_status, new.payment_method, new.payment_amount_paise)
     is not distinct from (old.payment_status, old.payment_method, old.payment_amount_paise) then
    return new;
  end if;

  if current_user = 'authenticated' then
    if old.status = 'uploading' then
      raise exception 'payment cannot be recorded before the upload is complete' using errcode = 'check_violation';
    end if;
    if new.payment_status = 'unverified' and old.payment_status <> 'unverified' then
      raise exception 'only the customer can report a payment' using errcode = 'check_violation';
    end if;
  end if;

  if new.payment_status = 'paid' then
    new.payment_amount_paise := coalesce(new.payment_amount_paise, old.estimated_paise);
    if new.payment_method is null or new.payment_amount_paise is null then
      raise exception 'confirming a payment needs a method and an amount' using errcode = 'check_violation';
    end if;
    new.payment_confirmed_at := now();
  else
    new.payment_method := null;
    new.payment_amount_paise := null;
    new.payment_confirmed_at := null;
    if new.payment_status = 'unpaid' then
      new.payment_claimed_at := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger print_jobs_payment
  before update on public.print_jobs
  for each row execute function public.enforce_payment_change();

-- The customer (holder of the job token) reports "I have paid".
create function public.job_claim_payment(p_job_id uuid, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.print_jobs%rowtype;
begin
  select * into j from public.print_jobs
   where id = p_job_id
     and p_token is not null
     and char_length(p_token) between 20 and 200
     and status_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
   for update;
  if not found then
    return null;
  end if;
  if j.payment_status = 'unpaid' and j.status in ('pending', 'printing', 'printed') then
    update public.print_jobs
       set payment_status = 'unverified', payment_claimed_at = now()
     where id = j.id;
    return 'unverified';
  end if;
  return j.payment_status;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deterministic sheet count (same formula as sheetsFor() in jobRules.ts;
-- tests check they agree).
-- ---------------------------------------------------------------------------
create function public.job_sheets(p_pages integer, p_copies integer, p_duplex boolean)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_duplex then ((p_pages + 1) / 2) * p_copies else p_pages * p_copies end;
$$;

-- ---------------------------------------------------------------------------
-- Daily totals that survive the 30-day deletion of job details.
-- ---------------------------------------------------------------------------
create table public.shop_daily_totals (
  shop_id               text not null references public.shops (id) on delete cascade,
  day                   date not null,
  jobs_received         integer not null default 0,
  jobs_printed          integer not null default 0,
  jobs_rejected         integer not null default 0,
  sides_printed         integer not null default 0,
  sheets_printed        integer not null default 0,
  estimated_paise       bigint  not null default 0,
  printed_without_price integer not null default 0,
  paid_jobs             integer not null default 0,
  confirmed_paise       bigint  not null default 0,
  unverified_jobs       integer not null default 0,
  outstanding_paise     bigint  not null default 0,
  primary key (shop_id, day)
);
alter table public.shop_daily_totals enable row level security;
revoke all on public.shop_daily_totals from anon, authenticated;
grant select, insert, update, delete on public.shop_daily_totals to service_role;

-- Per-day figures computed from job rows (used for live data and rollups).
create function public.job_day_figures(p_shop_id text, p_from date, p_to date)
returns setof public.shop_daily_totals
language sql
stable
security definer
set search_path = ''
as $$
  select j.shop_id,
         (j.created_at at time zone 'Asia/Kolkata')::date,
         count(*) filter (where j.status <> 'uploading')::integer,
         count(*) filter (where j.status = 'printed')::integer,
         count(*) filter (where j.status = 'rejected')::integer,
         coalesce(sum(coalesce(j.selected_pages, j.page_count) * j.copies) filter (where j.status = 'printed'), 0)::integer,
         coalesce(sum(public.job_sheets(coalesce(j.selected_pages, j.page_count), j.copies, j.duplex)) filter (where j.status = 'printed'), 0)::integer,
         coalesce(sum(j.estimated_paise) filter (where j.status = 'printed'), 0)::bigint,
         count(*) filter (where j.status = 'printed' and j.estimated_paise is null)::integer,
         count(*) filter (where j.payment_status = 'paid')::integer,
         coalesce(sum(j.payment_amount_paise) filter (where j.payment_status = 'paid'), 0)::bigint,
         count(*) filter (where j.payment_status = 'unverified')::integer,
         coalesce(sum(j.estimated_paise) filter (where j.status = 'printed' and j.payment_status <> 'paid'), 0)::bigint
  from public.print_jobs j
  where (p_shop_id is null or j.shop_id = p_shop_id)
    and j.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
    and j.created_at <  ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  group by 1, 2;
$$;

-- Owner report: one row per day in [p_from, p_to] (India time), max 92 days.
-- estimated_* = what the shop's price list says; confirmed_* = what the shop
-- marked as received. They are never mixed.
create function public.shop_daily_stats(p_from date, p_to date)
returns setof public.shop_daily_totals
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop text;
begin
  select id into v_shop from public.shops where owner_id = (select auth.uid());
  if v_shop is null then
    return;
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 91 then
    raise exception 'date range must be 1 to 92 days' using errcode = 'check_violation';
  end if;
  return query
    select v_shop, d.day,
           sum(d.jobs_received)::integer, sum(d.jobs_printed)::integer, sum(d.jobs_rejected)::integer,
           sum(d.sides_printed)::integer, sum(d.sheets_printed)::integer, sum(d.estimated_paise)::bigint,
           sum(d.printed_without_price)::integer, sum(d.paid_jobs)::integer, sum(d.confirmed_paise)::bigint,
           sum(d.unverified_jobs)::integer, sum(d.outstanding_paise)::bigint
    from (
      select * from public.job_day_figures(v_shop, p_from, p_to)
      union all
      select * from public.shop_daily_totals t where t.shop_id = v_shop and t.day between p_from and p_to
    ) d
    group by d.day
    order by d.day;
end;
$$;

-- Purge now rolls the numbers of rows it deletes into shop_daily_totals first.
create or replace function public.purge_expired_metadata()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  cutoff timestamptz := now() - interval '30 days';
begin
  insert into public.shop_daily_totals as t
  select j.shop_id,
         (j.created_at at time zone 'Asia/Kolkata')::date,
         count(*) filter (where j.status <> 'uploading'),
         count(*) filter (where j.status = 'printed'),
         count(*) filter (where j.status = 'rejected'),
         coalesce(sum(coalesce(j.selected_pages, j.page_count) * j.copies) filter (where j.status = 'printed'), 0),
         coalesce(sum(public.job_sheets(coalesce(j.selected_pages, j.page_count), j.copies, j.duplex)) filter (where j.status = 'printed'), 0),
         coalesce(sum(j.estimated_paise) filter (where j.status = 'printed'), 0),
         count(*) filter (where j.status = 'printed' and j.estimated_paise is null),
         count(*) filter (where j.payment_status = 'paid'),
         coalesce(sum(j.payment_amount_paise) filter (where j.payment_status = 'paid'), 0),
         count(*) filter (where j.payment_status = 'unverified'),
         coalesce(sum(j.estimated_paise) filter (where j.status = 'printed' and j.payment_status <> 'paid'), 0)
  from public.print_jobs j
  where j.created_at < cutoff and j.file_deleted_at is not null
  group by 1, 2
  on conflict (shop_id, day) do update set
    jobs_received         = t.jobs_received + excluded.jobs_received,
    jobs_printed          = t.jobs_printed + excluded.jobs_printed,
    jobs_rejected         = t.jobs_rejected + excluded.jobs_rejected,
    sides_printed         = t.sides_printed + excluded.sides_printed,
    sheets_printed        = t.sheets_printed + excluded.sheets_printed,
    estimated_paise       = t.estimated_paise + excluded.estimated_paise,
    printed_without_price = t.printed_without_price + excluded.printed_without_price,
    paid_jobs             = t.paid_jobs + excluded.paid_jobs,
    confirmed_paise       = t.confirmed_paise + excluded.confirmed_paise,
    unverified_jobs       = t.unverified_jobs + excluded.unverified_jobs,
    outstanding_paise     = t.outstanding_paise + excluded.outstanding_paise;

  delete from public.print_jobs
   where created_at < cutoff
     and file_deleted_at is not null;
  get diagnostics n = row_count;
  delete from public.cleanup_runs where started_at < now() - interval '90 days';
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs: expose the new price settings and the job's payment state.
-- Return types change, so drop and recreate (same names and arguments).
-- ---------------------------------------------------------------------------
drop function public.shop_public(text);
create function public.shop_public(p_shop_id text)
returns table (
  id text,
  name text,
  accepting_jobs boolean,
  is_live boolean,
  price_bw_paise integer,
  price_color_paise integer,
  upi_enabled boolean,
  price_bw_duplex_paise integer,
  price_color_duplex_paise integer,
  price_letter_extra_paise integer,
  price_legal_extra_paise integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.name,
         s.accepting_jobs,
         coalesce(s.last_seen_at > now() - interval '90 seconds', false),
         s.price_bw_paise,
         s.price_color_paise,
         s.upi_vpa is not null and public.effective_plan(s.plan, s.plan_expires_at) = 'pro',
         s.price_bw_duplex_paise,
         s.price_color_duplex_paise,
         s.price_letter_extra_paise,
         s.price_legal_extra_paise
  from public.shops s
  where s.id = p_shop_id;
$$;

drop function public.job_status_public(uuid, text);
create function public.job_status_public(p_job_id uuid, p_token text)
returns table (
  status public.job_status,
  reject_reason text,
  file_name text,
  page_count integer,
  copies integer,
  color boolean,
  duplex boolean,
  paper text,
  created_at timestamptz,
  shop_id text,
  shop_name text,
  price_bw_paise integer,
  price_color_paise integer,
  upi_vpa text,
  upi_name text,
  page_ranges text,
  selected_pages integer,
  estimated_paise integer,
  payment_status text,
  payment_method text
)
language sql
stable
security definer
set search_path = ''
as $$
  select j.status, j.reject_reason, j.file_name, j.page_count, j.copies,
         j.color, j.duplex, j.paper, j.created_at, s.id, s.name,
         s.price_bw_paise, s.price_color_paise,
         case when public.effective_plan(s.plan, s.plan_expires_at) = 'pro' then s.upi_vpa end,
         case when public.effective_plan(s.plan, s.plan_expires_at) = 'pro' then coalesce(s.upi_name, s.name) end,
         j.page_ranges, j.selected_pages, j.estimated_paise, j.payment_status, j.payment_method
  from public.print_jobs j
  join public.shops s on s.id = j.shop_id
  where j.id = p_job_id
    and p_token is not null
    and char_length(p_token) between 20 and 200
    and j.status_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.shop_public(text)                       from public;
revoke execute on function public.job_status_public(uuid, text)           from public;
revoke execute on function public.job_claim_payment(uuid, text)           from public;
revoke execute on function public.shop_daily_stats(date, date)            from public, anon;
revoke execute on function public.job_day_figures(text, date, date)       from public, anon, authenticated;
revoke execute on function public.purge_expired_metadata()                from public, anon, authenticated;
revoke execute on function public.enforce_payment_change()                from public, anon, authenticated;

grant execute on function public.shop_public(text)                to anon, authenticated;
grant execute on function public.job_status_public(uuid, text)    to anon, authenticated;
grant execute on function public.job_claim_payment(uuid, text)    to anon, authenticated;
grant execute on function public.shop_daily_stats(date, date)     to authenticated;
grant execute on function public.job_day_figures(text, date, date) to service_role;
grant execute on function public.purge_expired_metadata()         to service_role;
grant execute on function public.job_sheets(integer, integer, boolean) to anon, authenticated, service_role;
