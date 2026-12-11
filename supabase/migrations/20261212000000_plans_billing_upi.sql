-- ============================================================================
-- Plans, monthly quotas, Razorpay billing, and direct UPI payments to shops.
--
-- * plan / plan_expires_at are written ONLY by the service role (billing
--   webhook). Owners can read them but never grant themselves Pro.
-- * Customers pay the SHOP directly over UPI (upi_vpa). The platform never
--   touches print money: no commission, no payment-aggregator obligations.
-- ============================================================================

alter table public.shops
  add column plan text not null default 'free' check (plan in ('free', 'pro')),
  add column plan_expires_at timestamptz,
  add column upi_vpa text
    check (upi_vpa is null or upi_vpa ~ '^[A-Za-z0-9._-]{1,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$'),
  add column upi_name text
    check (upi_name is null or char_length(upi_name) between 1 and 60),
  add column razorpay_subscription_id text unique,
  add column razorpay_customer_id text;

-- Owners may set their own UPI details; billing columns stay service-role only.
grant update (upi_vpa, upi_name) on public.shops to authenticated;

-- Billing audit log + webhook idempotency. Service role only.
create table public.billing_events (
  id           bigint generated always as identity primary key,
  event_id     text not null unique,          -- x-razorpay-event-id
  event        text not null,
  shop_id      text references public.shops (id) on delete set null,
  payload      jsonb not null,
  created_at   timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
grant select, insert on public.billing_events to service_role;

-- ---------------------------------------------------------------------------
-- Plan limits (single source of truth for the database).
-- Keep in sync with PLAN_LIMITS in supabase/functions/_shared/jobRules.ts.
-- ---------------------------------------------------------------------------
create function public.plan_monthly_limit(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'pro' then 10000 else 100 end;
$$;

-- Pro only while paid up; anything else counts as free.
create function public.effective_plan(p_plan text, p_expires timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           when p_plan = 'pro' and (p_expires is null or p_expires > now()) then 'pro'
           else 'free'
         end;
$$;

-- Start of the current billing month, in India time.
create function public.current_month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('month', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
$$;

-- Jobs that count towards the quota: everything the shop actually received.
create function public.shop_jobs_this_month(p_shop_id text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.print_jobs j
  where j.shop_id = p_shop_id
    and j.created_at >= public.current_month_start()
    and j.status in ('pending', 'printing', 'printed', 'expired');
$$;

-- Owner dashboard: plan + usage for the signed-in owner's shop.
create function public.my_shop_billing()
returns table (
  shop_id text,
  plan text,
  plan_expires_at timestamptz,
  jobs_this_month integer,
  monthly_limit integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         public.effective_plan(s.plan, s.plan_expires_at),
         s.plan_expires_at,
         public.shop_jobs_this_month(s.id),
         public.plan_monthly_limit(public.effective_plan(s.plan, s.plan_expires_at))
  from public.shops s
  where s.owner_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Public RPCs now also expose UPI details (to show "Pay the shop" buttons).
-- Return types change, so drop and recreate.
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
  upi_enabled boolean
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
         s.upi_vpa is not null and public.effective_plan(s.plan, s.plan_expires_at) = 'pro'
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
  -- UPI payee, only for Pro shops that configured it.
  upi_vpa text,
  upi_name text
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
         case when public.effective_plan(s.plan, s.plan_expires_at) = 'pro' then coalesce(s.upi_name, s.name) end
  from public.print_jobs j
  join public.shops s on s.id = j.shop_id
  where j.id = p_job_id
    and p_token is not null
    and char_length(p_token) between 20 and 200
    and j.status_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

revoke execute on function public.shop_public(text)               from public;
revoke execute on function public.job_status_public(uuid, text)   from public;
revoke execute on function public.my_shop_billing()               from public, anon;
revoke execute on function public.shop_jobs_this_month(text)      from public, anon, authenticated;
grant execute on function public.shop_public(text)                to anon, authenticated;
grant execute on function public.job_status_public(uuid, text)    to anon, authenticated;
grant execute on function public.my_shop_billing()                to authenticated;
grant execute on function public.shop_jobs_this_month(text)       to service_role;
grant execute on function public.plan_monthly_limit(text)         to service_role, authenticated, anon;
grant execute on function public.effective_plan(text, timestamptz) to service_role, authenticated, anon;
grant execute on function public.current_month_start()            to service_role, authenticated, anon;
