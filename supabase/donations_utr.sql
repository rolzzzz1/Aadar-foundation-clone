-- Aadar Foundation — dedicated UTR column on public.donations.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Safe to re-run until the unique index exists:
--   * add column if not exists
--   * backfill only fills blank utr values
--   * index creation is skipped if donations_utr_key already exists
--
-- Does not rename or drop columns. Does not change amount_paise, amount_inr,
-- paid_at_ist, or the payment_id unique constraint.
--
-- Where UTR lives today (reviewed in code, not guessed):
--   Static Razorpay QR rows (server/_lib/donationRecord.js buildRecordFromRazorpayQr)
--     purpose text, middle-dot separated, for example:
--     "Razorpay Static QR donation · UTR 123456789012 · VPA name@upi"
--     The marker is the letters UTR, a space, then 10–22 letters or digits.
--     See extractUtrFromPurpose in server/_lib/manualReceipt.js.
--   Admin-issued UPI receipts (server/_lib/manualReceipt.js, server/_lib/upiReceipt.js)
--     payment_id is "upi_" plus that same 10–22 character value.
--     purpose is the donor note and does not contain the UTR marker.
--   Bank transfer receipts use payment_id "bank_{reference}" (6–30 characters).
--     Those references are not UTRs and are not copied into this column.
--   Razorpay checkout rows have no UTR. Leave utr null.

alter table public.donations
  add column if not exists utr text;

comment on column public.donations.utr is
  'UPI UTR or RRN when the payment has one. Null when there is no UTR. Empty string is treated as missing. The purpose text still keeps "UTR {value}" for older QR rows.';

-- Review queries. They do not stop the script.
-- If a purpose marker or upi_ suffix is shared by more than one row, the
-- backfill below leaves utr null on those rows and keeps the original purpose
-- text. The unique index is still created. Read the result of these selects
-- in the SQL Editor and fix any listed rows by hand if one of them should
-- own the UTR.
-- Static QR duplicates (same "UTR …" marker in purpose):
select
  upper((regexp_match(purpose, 'UTR[[:space:]]+([A-Za-z0-9]{10,22})'))[1]) as utr,
  count(*) as row_count,
  array_agg(id order by id) as donation_ids,
  array_agg(payment_id order by id) as payment_ids
from public.donations
where purpose ~* 'UTR[[:space:]]+[A-Za-z0-9]{10,22}'
group by 1
having count(*) > 1;

-- Manual UPI duplicates (same upi_ payment id suffix). payment_id is already
-- unique, so this is only a conflict with a QR row that already has that UTR.
select
  upper(substring(payment_id from 5)) as utr,
  count(*) as row_count,
  array_agg(id order by id) as donation_ids,
  array_agg(payment_id order by id) as payment_ids
from public.donations
where payment_id ~ '^upi_[A-Za-z0-9]{10,22}$'
group by 1
having count(*) > 1;

-- Copy a UTR out of purpose only when that value appears on exactly one row
-- and the column is still empty. Duplicate markers are left null so the
-- unique index can be created; purpose still has the original text.
with extracted as (
  select
    id,
    upper((regexp_match(purpose, 'UTR[[:space:]]+([A-Za-z0-9]{10,22})'))[1]) as extracted
  from public.donations
  where purpose ~* 'UTR[[:space:]]+[A-Za-z0-9]{10,22}'
),
unique_extracted as (
  select extracted
  from extracted
  group by extracted
  having count(*) = 1
)
update public.donations as donation
set utr = extracted.extracted
from extracted
join unique_extracted on unique_extracted.extracted = extracted.extracted
where donation.id = extracted.id
  and (donation.utr is null or btrim(donation.utr) = '');

-- Copy UTR from upi_{value} payment ids when the column is still empty and
-- no other row already stored that value (including a QR row backfilled above).
update public.donations as donation
set utr = upper(substring(donation.payment_id from 5))
where donation.payment_id ~ '^upi_[A-Za-z0-9]{10,22}$'
  and (donation.utr is null or btrim(donation.utr) = '')
  and not exists (
    select 1
    from public.donations as other
    where other.id <> donation.id
      and upper(btrim(other.utr)) = upper(substring(donation.payment_id from 5))
  );

update public.donations
set utr = null
where utr is not null and btrim(utr) = '';

-- Abort the unique index if any non-empty UTR is still shared.
-- Fix those rows, then run this file again.
do $$
declare
  dup_count integer;
begin
  select count(*) into dup_count
  from (
    select upper(btrim(utr)) as utr_key
    from public.donations
    where utr is not null and btrim(utr) <> ''
    group by 1
    having count(*) > 1
  ) duplicates;

  if dup_count > 0 then
    raise exception
      'Found % duplicated UTR value(s). Review the duplicate queries above, keep one row per UTR, then run this script again.',
      dup_count;
  end if;
end $$;

create unique index if not exists donations_utr_key
  on public.donations (utr)
  where utr is not null and btrim(utr) <> '';
