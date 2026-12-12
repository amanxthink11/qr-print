-- ============================================================================
-- Fix: saving a UPI ID always failed.
--
-- The CHECK on shops.upi_vpa (plans migration 20261212000000) used the regex
-- quantifier {1,256}. PostgreSQL allows at most 255 repetitions
-- (RE_DUP_MAX), so evaluating the check raised "invalid regular expression:
-- invalid repetition count(s)" for every non-null value: no shop could store
-- a UPI ID. Rows with NULL never evaluated it, so existing data is valid.
--
-- The handle part is limited to 255 characters (well above real UPI IDs).
-- Rollback: supabase/rollback/20261215000000_down.sql (restores the broken check).
-- ============================================================================

alter table public.shops drop constraint if exists shops_upi_vpa_check;
alter table public.shops
  add constraint shops_upi_vpa_check
  check (upi_vpa is null or upi_vpa ~ '^[A-Za-z0-9._-]{1,255}@[A-Za-z][A-Za-z0-9.-]{1,64}$');
