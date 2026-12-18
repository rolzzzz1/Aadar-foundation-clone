-- Aadar Foundation — receipt email delivery attempts.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Adds public.receipt_email_attempts. Does not change public.donations.
-- Does not rename or drop columns. Does not change receipt numbers,
-- payment_id, amount_paise, amount_inr, or paid_at_ist.
--
-- One donation can have many attempts. donation_id is not unique.
-- Rows are inserted only by the server, using the service-role key.
-- The React app never reads or writes this table.

create table if not exists public.receipt_email_attempts (
  id bigint generated always as identity primary key,
  donation_id bigint not null,
  attempted_at timestamptz not null default now(),
  status text not null,
  error_message text,
  provider_message_id text,
  constraint receipt_email_attempts_donation_id_fkey
    foreign key (donation_id) references public.donations (id) on delete restrict,
  constraint receipt_email_attempts_status_check
    check (status in ('sent', 'failed'))
);

create index if not exists receipt_email_attempts_donation_id_idx
  on public.receipt_email_attempts (donation_id, attempted_at desc);

create index if not exists receipt_email_attempts_status_attempted_idx
  on public.receipt_email_attempts (status, attempted_at desc);

comment on table public.receipt_email_attempts is
  'One row per receipt-email send. Written by the server after Resend accepts or rejects the message.';

comment on column public.receipt_email_attempts.status is
  'sent when Resend accepted the email. failed when the send or the PDF build failed.';

comment on column public.receipt_email_attempts.provider_message_id is
  'Resend message id when status is sent.';

comment on column public.receipt_email_attempts.error_message is
  'Failure reason when status is failed. Empty when the send was accepted.';

alter table public.receipt_email_attempts enable row level security;

-- No public policies. anon and authenticated have no access.
-- The Node API uses the service role, which bypasses RLS, and needs grants.
grant select, insert on table public.receipt_email_attempts to service_role;
grant usage, select on all sequences in schema public to service_role;
