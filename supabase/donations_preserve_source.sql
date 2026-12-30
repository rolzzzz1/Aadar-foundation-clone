-- Aadar Foundation — keep the original public.donations.source.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Does not insert, update, or delete any donation row.
-- Does not change amount_paise, amount_inr, paid_at_ist, created_at,
-- payment_id, or receipt_no.
--
-- The first non-empty source stays on the row. A later update, including a
-- Razorpay webhook, cannot replace verify with webhook. An empty source can
-- still be filled. Allowed source values remain the check from
-- supabase/donations_checks.sql.
--
-- Safe to re-run: the function is replaced and the trigger is recreated.

create or replace function public.donations_preserve_source()
returns trigger
language plpgsql
as $$
begin
  if old.source is not null and btrim(old.source) <> '' then
    new.source := old.source;
  end if;
  return new;
end;
$$;

drop trigger if exists donations_preserve_source_trg on public.donations;

create trigger donations_preserve_source_trg
  before update on public.donations
  for each row
  execute function public.donations_preserve_source();

comment on function public.donations_preserve_source() is
  'Keeps the first non-empty donations.source. Later updates cannot overwrite it.';
