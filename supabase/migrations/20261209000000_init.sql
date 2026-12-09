-- ============================================================================
-- QR Print: initial schema
--
-- Security model (the whole point of this file):
--   * anon (customers) has NO direct table access. Customers only reach the
--     database through:
--       - shop_public()       read a shop's name / live status
--       - job_status_public() read ONE job, and only with its secret token
--       - Edge Functions      create-job / submit-job (service role, validated)
--   * authenticated shop owners see and update only their own shop and jobs,
--     and may only move a job through legal status transitions.
--   * documents live in a PRIVATE bucket; owners read them via short-lived
--     signed URLs; the cleanup function deletes them after printing / expiry.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Shops
-- ---------------------------------------------------------------------------
create table public.shops (
  id                 text primary key
                     check (id ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  owner_id           uuid not null unique default auth.uid()
                     references auth.users (id) on delete cascade,
  name               text not null check (char_length(name) between 2 and 80),
  accepting_jobs     boolean not null default true,
  -- Optional per-page prices shown to customers (in paise / cents).
  price_bw_paise     integer check (price_bw_paise is null or price_bw_paise between 0 and 100000),
  price_color_paise  integer check (price_color_paise is null or price_color_paise between 0 and 100000),
  -- Written only by shop_heartbeat(), always with the database clock.
  last_seen_at       timestamptz,
  created_at         timestamptz not null default now()
);

alter table public.shops enable row level security;

create policy "owner reads own shop"
  on public.shops for select to authenticated
  using (owner_id = (select auth.uid()));

create policy "owner creates own shop"
  on public.shops for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "owner updates own shop"
  on public.shops for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Column-level privileges: an owner can never change id / owner_id / last_seen_at.
revoke all on public.shops from anon, authenticated;
grant select on public.shops to authenticated;
grant insert (id, name, accepting_jobs, price_bw_paise, price_color_paise) on public.shops to authenticated;
grant update (name, accepting_jobs, price_bw_paise, price_color_paise) on public.shops to authenticated;

-- ---------------------------------------------------------------------------
-- Print jobs
-- ---------------------------------------------------------------------------
create type public.job_status as enum
  ('uploading', 'pending', 'printing', 'printed', 'rejected', 'expired');

create table public.print_jobs (
  id                 uuid primary key default gen_random_uuid(),
  shop_id            text not null references public.shops (id) on delete cascade,
  customer_name      text not null check (char_length(customer_name) between 1 and 60),
  file_name          text not null check (char_length(file_name) between 1 and 120),
  storage_path       text not null unique,
  size_bytes         integer,
  page_count         integer check (page_count is null or page_count > 0),
  -- Structured print options (never encoded into the customer name).
  copies             integer not null default 1 check (copies between 1 and 50),
  color              boolean not null default false,
  duplex             boolean not null default false,
  paper              text not null default 'A4' check (paper in ('A4', 'Letter', 'Legal')),
  orientation        text not null default 'portrait' check (orientation in ('portrait', 'landscape')),
  status             public.job_status not null default 'uploading',
  reject_reason      text check (reject_reason is null or char_length(reject_reason) <= 200),
  -- sha256(hex) of the random token only the customer holds.
  status_token_hash  text not null,
  -- sha256(salt || ip): used for rate limiting without storing raw IPs.
  client_ip_hash     text,
  file_deleted_at    timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  expires_at         timestamptz not null default now() + interval '24 hours'
);

create index print_jobs_shop_status_idx on public.print_jobs (shop_id, status, created_at desc);
create index print_jobs_ip_recent_idx   on public.print_jobs (client_ip_hash, created_at desc);
create index print_jobs_cleanup_idx     on public.print_jobs (expires_at) where file_deleted_at is null;

alter table public.print_jobs enable row level security;

create policy "owner reads own jobs"
  on public.print_jobs for select to authenticated
  using (shop_id in (select s.id from public.shops s where s.owner_id = (select auth.uid())));

create policy "owner updates own jobs"
  on public.print_jobs for update to authenticated
  using (shop_id in (select s.id from public.shops s where s.owner_id = (select auth.uid())))
  with check (shop_id in (select s.id from public.shops s where s.owner_id = (select auth.uid())));

-- Owners may read jobs and change status / reject_reason. Nothing else.
-- No INSERT or DELETE for anyone but the service role (Edge Functions).
revoke all on public.print_jobs from anon, authenticated;
grant select on public.print_jobs to authenticated;
grant update (status, reject_reason) on public.print_jobs to authenticated;

-- Legal status transitions for shop owners. The service role (Edge Functions,
-- cleanup) is not restricted.
create function public.enforce_job_transition()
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
       ('printing'::public.job_status, 'pending'::public.job_status),   -- print failed, back to queue
       ('printing'::public.job_status, 'rejected'::public.job_status)
     ) then
    return new;
  end if;
  raise exception 'illegal job status change % -> %', old.status, new.status
    using errcode = 'check_violation';
end;
$$;

create trigger print_jobs_transition
  before update on public.print_jobs
  for each row execute function public.enforce_job_transition();

-- Shop owners get live updates of their queue (Realtime respects RLS).
alter publication supabase_realtime add table public.print_jobs;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Public shop card for the customer portal. Liveness uses the DB clock only.
create function public.shop_public(p_shop_id text)
returns table (
  id text,
  name text,
  accepting_jobs boolean,
  is_live boolean,
  price_bw_paise integer,
  price_color_paise integer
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
         s.price_color_paise
  from public.shops s
  where s.id = p_shop_id;
$$;

-- Desktop app heartbeat: stamps the shop with the DATABASE clock.
create function public.shop_heartbeat()
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  update public.shops
     set last_seen_at = now()
   where owner_id = (select auth.uid())
  returning last_seen_at;
$$;

-- One job's status, only for the holder of its secret token.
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
  shop_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select j.status, j.reject_reason, j.file_name, j.page_count, j.copies,
         j.color, j.duplex, j.paper, j.created_at, s.id, s.name
  from public.print_jobs j
  join public.shops s on s.id = j.shop_id
  where j.id = p_job_id
    and p_token is not null
    and char_length(p_token) between 20 and 200
    and j.status_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Service-role helpers for the cleanup Edge Function.
create function public.jobs_needing_cleanup(p_limit integer default 200)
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
  order by j.created_at
  limit least(greatest(p_limit, 1), 1000);
$$;

create function public.mark_jobs_cleaned(p_ids uuid[])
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
         status = case
                    when status in ('uploading', 'pending', 'printing') then 'expired'::public.job_status
                    else status
                  end
   where id = any (p_ids);
  get diagnostics n = row_count;

  -- Job metadata (customer names) is kept 30 days, then removed entirely.
  delete from public.print_jobs
   where created_at < now() - interval '30 days'
     and file_deleted_at is not null;

  return n;
end;
$$;

-- Supabase grants EXECUTE to anon/authenticated by default: be explicit.
revoke execute on function public.shop_public(text)                from public;
revoke execute on function public.shop_heartbeat()                 from public, anon;
revoke execute on function public.job_status_public(uuid, text)    from public;
revoke execute on function public.jobs_needing_cleanup(integer)    from public, anon, authenticated;
revoke execute on function public.mark_jobs_cleaned(uuid[])        from public, anon, authenticated;
revoke execute on function public.enforce_job_transition()         from public, anon, authenticated;

grant execute on function public.shop_public(text)             to anon, authenticated;
grant execute on function public.job_status_public(uuid, text) to anon, authenticated;
grant execute on function public.shop_heartbeat()              to authenticated;
grant execute on function public.jobs_needing_cleanup(integer) to service_role;
grant execute on function public.mark_jobs_cleaned(uuid[])     to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private bucket, PDFs only, 25 MB cap (also enforced in Edge Functions)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('jobs', 'jobs', false, 26214400, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Uploads happen ONLY through signed upload URLs minted by create-job, so there
-- is deliberately no INSERT policy. Owners can read and delete their files.
create policy "owner reads own job files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'jobs'
    and (storage.foldername(name))[1] in
        (select s.id from public.shops s where s.owner_id = (select auth.uid()))
  );

create policy "owner deletes own job files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'jobs'
    and (storage.foldername(name))[1] in
        (select s.id from public.shops s where s.owner_id = (select auth.uid()))
  );
