-- Rollback for migrations/20261215000000_fix_upi_vpa_check.sql
-- Restores the original (broken) constraint. Only possible while every
-- upi_vpa is NULL; afterwards there is no reason to roll this back.
-- Then: delete from supabase_migrations.schema_migrations where version = '20261215000000';
begin;
alter table public.shops drop constraint if exists shops_upi_vpa_check;
alter table public.shops
  add constraint shops_upi_vpa_check
  check (upi_vpa is null or upi_vpa ~ '^[A-Za-z0-9._-]{1,256}@[A-Za-z][A-Za-z0-9.-]{1,64}$') not valid;
commit;
