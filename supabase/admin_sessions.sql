-- Aadar Foundation — admin login sessions.
-- Run once in Supabase → SQL Editor. Do not run this from the app.
--
-- Adds public.admin_sessions. Does not change public.donations.
-- Does not rename or drop columns. Does not change receipt numbers,
-- payment_id, amount_paise, amount_inr, or paid_at_ist.
--
-- The browser never reads or writes this table.
-- The Node API stores only hashes of the session identifier and CSRF token.

create table if not exists public.admin_sessions (
  id bigint generated always as identity primary key,
  token_hash text not null,
  csrf_hash text not null,
  username text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint admin_sessions_token_hash_key unique (token_hash)
);

create index if not exists admin_sessions_expires_at_idx
  on public.admin_sessions (expires_at);

create index if not exists admin_sessions_username_idx
  on public.admin_sessions (username, created_at desc);

comment on table public.admin_sessions is
  'Server-side admin login sessions. Stores hashes only; the raw session id stays in an HttpOnly cookie.';

comment on column public.admin_sessions.token_hash is
  'SHA-256 hash of the random session identifier sent in the HttpOnly cookie.';

comment on column public.admin_sessions.csrf_hash is
  'SHA-256 hash of the CSRF token bound to this session.';

alter table public.admin_sessions enable row level security;

-- No public policies. anon and authenticated have no access.
-- The Node API uses the service role, which bypasses RLS, and needs grants.
grant select, insert, update on table public.admin_sessions to service_role;
grant usage, select on all sequences in schema public to service_role;
