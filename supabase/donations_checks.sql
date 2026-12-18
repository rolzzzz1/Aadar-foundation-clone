-- Aadar Foundation — validation checks on public.donations.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Adds four CHECK constraints. Does not update, delete, or rewrite any row.
-- Does not change amount_inr, paid_at_ist, payment_id, receipt_no, or RLS.
--
-- Safe to re-run: each constraint is added only when that name is missing.
-- If the review below finds a row that would fail, the script stops before
-- any constraint is added. Fix those rows by hand, then run this file again.
--
-- Values verified in the application (not guessed):
--
-- amount_paise
--   Checkout, confirm, webhook, and sync persist only after the payment amount
--   is greater than zero. Static QR rows are dropped when amount is not > 0.
--   Admin UPI and bank receipts require at least ₹1 (100 paise).
--   amount_inr stays a generated column and is not constrained here.
--
-- currency
--   Orders reject anything other than INR. Manual and UPI receipts store 'INR'.
--   Razorpay rows store payment.currency, which the order API only creates as INR.
--
-- status  (exact lowercase values the webhook and builders write)
--   captured   checkout, QR, sync, subscription charge, admin UPI, bank, dispute won
--   failed     payment.failed webhook, and only on a row that is not already captured
--   refunded   refund.processed webhook
--   disputed   dispute webhook
--   Razorpay statuses such as authorized, created, and pending are not stored.
--
-- source  (exact values written onto public.donations)
--   verify                 server/handlers/razorpay-verify.js
--   confirm                server/handlers/donation-confirm.js
--   webhook                api/razorpay-webhook.js
--   razorpay_qr            static QR webhook and QR sync
--   razorpay_sync          order-payment sync
--   subscription_webhook   subscription.charged webhook
--   subscription_verify    membership payment verify
--   bank_transfer          admin bank receipt
--   upi_qr                 admin UPI receipt and the UPI receipt builder
--   Admin create does not use a separate source name. Bank is bank_transfer.
--   UPI is upi_qr.
--   membership "create" and subscription-record "verify" are written to
--   membership_subscriptions, not to this table, so they are not listed.
--   scripts/seed-test-qr-payment.js writes source razorpay_qr_test. That
--   value is intentionally excluded. The seed script will be rejected.

-- Distinct values currently stored. Empty result means the table has no rows.
select 'currency' as column_name, coalesce(currency, '(null)') as value, count(*) as row_count
from public.donations
group by currency
union all
select 'status', coalesce(status, '(null)'), count(*)
from public.donations
group by status
union all
select 'source', coalesce(nullif(source, ''), '(empty)'), count(*)
from public.donations
group by source
order by 1, 3 desc;

-- Rows that would violate the new checks. This must return zero rows.
select
  id,
  payment_id,
  amount_paise,
  currency,
  status,
  source
from public.donations
where amount_paise is null
   or amount_paise <= 0
   or currency is distinct from 'INR'
   or status is null
   or status not in ('captured', 'failed', 'refunded', 'disputed')
   or source is null
   or source not in (
        'verify',
        'confirm',
        'webhook',
        'razorpay_qr',
        'razorpay_sync',
        'subscription_webhook',
        'subscription_verify',
        'bank_transfer',
        'upi_qr'
      );

do $$
declare
  bad_amount integer;
  bad_currency integer;
  bad_status integer;
  bad_source integer;
begin
  select count(*) into bad_amount
  from public.donations
  where amount_paise is null or amount_paise <= 0;

  select count(*) into bad_currency
  from public.donations
  where currency is distinct from 'INR';

  select count(*) into bad_status
  from public.donations
  where status is null
     or status not in ('captured', 'failed', 'refunded', 'disputed');

  select count(*) into bad_source
  from public.donations
  where source is null
     or source not in (
       'verify',
       'confirm',
       'webhook',
       'razorpay_qr',
       'razorpay_sync',
       'subscription_webhook',
       'subscription_verify',
       'bank_transfer',
       'upi_qr'
     );

  if bad_amount + bad_currency + bad_status + bad_source > 0 then
    raise exception
      'donations checks not added. Invalid rows: amount %, currency %, status %, source %. Review the select above, correct those rows manually, then run this script again.',
      bad_amount, bad_currency, bad_status, bad_source;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'donations_amount_paise_positive'
      and conrelid = 'public.donations'::regclass
  ) then
    alter table public.donations
      add constraint donations_amount_paise_positive
      check (amount_paise > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'donations_currency_inr'
      and conrelid = 'public.donations'::regclass
  ) then
    alter table public.donations
      add constraint donations_currency_inr
      check (currency = 'INR');
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'donations_status_check'
      and conrelid = 'public.donations'::regclass
  ) then
    alter table public.donations
      add constraint donations_status_check
      check (status in ('captured', 'failed', 'refunded', 'disputed'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'donations_source_check'
      and conrelid = 'public.donations'::regclass
  ) then
    alter table public.donations
      add constraint donations_source_check
      check (source in (
        'verify',
        'confirm',
        'webhook',
        'razorpay_qr',
        'razorpay_sync',
        'subscription_webhook',
        'subscription_verify',
        'bank_transfer',
        'upi_qr'
      ));
  end if;
end $$;

comment on constraint donations_amount_paise_positive on public.donations is
  'Donation amount must be a positive number of paise. amount_inr is unchanged.';

comment on constraint donations_currency_inr on public.donations is
  'Donations are INR only.';

comment on constraint donations_status_check on public.donations is
  'Payment status stored by checkout, QR, sync, and the Razorpay webhook.';

comment on constraint donations_source_check on public.donations is
  'Writer that stored the row: verify, confirm, webhook, QR, sync, subscription, bank, or UPI.';
