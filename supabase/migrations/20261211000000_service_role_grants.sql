-- The Edge Functions use the service role. Supabase projects created with
-- "Grant API access to new tables automatically" turned off give service_role
-- no privileges on new tables, so grant them explicitly instead of relying on
-- default privileges. RLS is bypassed by service_role, the status-transition
-- trigger only restricts `authenticated`.
grant select, insert, update, delete on public.shops      to service_role;
grant select, insert, update, delete on public.print_jobs to service_role;
grant usage on type public.job_status to service_role, authenticated, anon;
