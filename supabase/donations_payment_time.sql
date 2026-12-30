-- Aadar Foundation — payment time stored in public.donations.created_at.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Does not insert, update, or delete any donation row.
-- Does not change amount_paise, amount_inr, paid_at_ist, payment_id, or receipt_no.
-- The existing donations keep the created_at value they already have.
--
-- New Razorpay checkout, webhook, sync, and static QR rows write Razorpay's
-- payment time into created_at (server/_lib/donationRecord.js). If Razorpay
-- does not send a time, the column default now() is still the insert time.
-- paid_at_ist stays a generated column and follows created_at.
-- Admin UPI and bank receipts still store the payment date the admin enters.

comment on column public.donations.created_at is
  'UTC time of the payment. New Razorpay rows store the Razorpay payment time. Existing rows are left as stored. paid_at_ist is derived from this value.';
