# Payments: ALLOWED_ORIGINS + Razorpay webhook (Vercel)

## 1. ALLOWED_ORIGINS (Vercel)

Blocks other websites from calling your donation APIs in production.

### Production

Vercel → Project → **Settings** → **Environment Variables** → **Production**:

| Name | Value |
|------|--------|
| `ALLOWED_ORIGINS` | `https://www.aadarfoundation.org,https://aadarfoundation.org` |

- No spaces after commas (or spaces are trimmed).
- No trailing `/` on URLs.
- Mark as **Sensitive** optional (not a secret, but hides from teammates).

### Preview (optional)

Same variable for **Preview**, or add your staging domain:

`https://www.aadarfoundation.org,https://aadarfoundation.org`

Vercel **preview** deploys also auto-allow `https://<your-preview-host>.vercel.app` when `VERCEL_URL` is set.

### Local dev

Leave `ALLOWED_ORIGINS` **unset** in `.env` (all origins allowed), **or** set:

`ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`

Redeploy after changing Production variables.

---

## 2. Razorpay webhook

Backup path: saves donations to Supabase if the browser never hits `/api/razorpay-verify`.

### Razorpay Dashboard

1. **Settings** → **Webhooks** → **+ New Webhook**
2. **Webhook URL:** `https://www.aadarfoundation.org/api/razorpay-webhook`
3. **Events:** enable at minimum:
   - **`payment.captured`** (required — saves verified donations)
   - **`qr_code.credited`** (required for the Razorpay QR — saves the payment to Supabase as soon as someone pays)
   - **`payment.failed`** (updates Supabase status)
   - **`refund.created`** and **`refund.processed`** (marks donations refunded)
   - Optional: **`payment.dispute.created`** (marks disputes)
   - Recurring memberships: **`subscription.charged`**, **`subscription.activated`**,
     **`subscription.completed`**, **`subscription.cancelled`**, **`subscription.halted`**,
     **`subscription.paused`**, **`subscription.resumed`**, **`subscription.pending`**
     (same webhook + secret — see §8)
4. **Active** → Save
5. Copy **Webhook Secret** (shown once)

Use **Test mode** webhook + test secret while testing; create a separate **Live mode** webhook before real donations.

### Vercel

| Name | Environment | Notes |
|------|-------------|--------|
| `RAZORPAY_WEBHOOK_SECRET` | Production (+ Preview if testing) | Paste secret from Razorpay — **Sensitive** |

Also ensure Production has live Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `REACT_APP_RAZORPAY_KEY_ID`) and Supabase vars.

**Redeploy** after adding the secret.

### Test webhook

Razorpay → Webhooks → your webhook → **Send test webhook** (`payment.captured`).

- **200** = the secret matches. Razorpay’s sample payment is not a real charge and is not written to Supabase.
- **400 Invalid webhook signature** = the Razorpay secret and `RAZORPAY_WEBHOOK_SECRET` still differ, or the site was not redeployed after the secret changed.

A real captured QR payment, after a 200 on this test, is written to Supabase. Check `donations` for `source: webhook`.

A QR payment never comes back to the browser. The webhook writes it immediately when Razorpay calls the site. If that call is turned off, Vercel still copies recent captured payments into `donations` every two hours. Each run is its own once-a-day job so it fits the Hobby plan. That copy uses the live Razorpay keys and does not email the donor. Add `CRON_SECRET` (any long random value, Sensitive, with no spaces) on Vercel Production so the scheduled copy is accepted.

---

## 3. Quick checklist

- [ ] `ALLOWED_ORIGINS` on Vercel **Production**
- [ ] `RAZORPAY_WEBHOOK_SECRET` on Vercel **Production**
- [ ] Webhook URL in Razorpay (live mode for live site)
- [ ] Redeploy
- [ ] Test donation on live site → row in Supabase (`source: verify`)
- [ ] Optional: Razorpay test webhook → 200 response

---

## 4. Supabase (required for donation log)

Without these on Vercel **Production**, payments still appear in Razorpay but **no row** is written to Supabase:

| Name | Notes |
|------|--------|
| `SUPABASE_URL` | Project URL from Supabase → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | **service_role** key (server only — never expose to React) |
| `RECEIPT_PDF_TOKEN_SECRET` | Unique random secret, at least 32 characters. Signs receipt access tokens. Do not reuse the service-role key. Server only. |

1. In Supabase → **SQL Editor**, run `supabase/donations.sql` once.
2. Add both variables in Vercel → **Redeploy**.
3. `GET https://www.aadarfoundation.org/api/health` should show `"donation_store": true` under `integrations`.

After a test payment, check **Vercel → Logs** for `[donation]` or `[razorpay-verify]` if the row is missing.

---

## 5. Health check

`GET /api/health` returns safe flags (no secrets):

```json
"integrations": {
  "donation_store": true,
  "razorpay_webhook": true,
  "razorpay_server_keys": true
}
```

If `donation_store` is **false**, set Supabase env vars and redeploy. If `razorpay_webhook` is **false**, webhook backup saves will not run.

Locally: `http://localhost:3001/api/health` also shows `allowed_origins` details when not in production.

---

## 6. End-to-end payment flow (how it works)

```mermaid
sequenceDiagram
  participant Donor
  participant Checkout as /donate/checkout
  participant OrderAPI as POST /api/razorpay-order
  participant Razorpay
  participant VerifyAPI as POST /api/razorpay-verify
  participant Webhook as POST /api/razorpay-webhook
  participant Supabase
  participant Result as /donation/success

  Donor->>Checkout: Fill form + Pay
  Checkout->>OrderAPI: amount or purpose + donor notes
  OrderAPI->>Razorpay: orders.create (server-side amount)
  OrderAPI-->>Checkout: order_id
  Checkout->>Razorpay: Razorpay Checkout modal
  Razorpay-->>Checkout: payment_id + signature
  Checkout->>VerifyAPI: verify signature + fetch payment
  VerifyAPI->>Razorpay: payments.fetch (must be captured)
  VerifyAPI->>Supabase: insert donation (source: verify)
  VerifyAPI-->>Checkout: verified: true
  Checkout->>Result: sessionStorage receipt + PDF download
  Note over Webhook,Supabase: If browser closes before verify
  Razorpay->>Webhook: payment.captured
  Webhook->>Supabase: insert donation (source: webhook, idempotent)
```

**Security already in place:**

| Layer | What it does |
|-------|----------------|
| `ALLOWED_ORIGINS` | Blocks other sites from calling order/verify APIs |
| Server-side amounts | `purpose` → fixed `PROGRAMS` prices; custom amounts validated min/max |
| Checkout signature | HMAC `order_id\|payment_id` verified with `RAZORPAY_KEY_SECRET` |
| Capture check | Server fetches payment from Razorpay; must be `captured` and match order |
| Webhook signature | Raw body + `X-Razorpay-Signature` vs `RAZORPAY_WEBHOOK_SECRET` |
| Supabase | `service_role` only on server; RLS enabled, no public policies |
| Idempotency | `payment_id` unique — verify + webhook cannot duplicate rows |

**Receipts today:**

- After payment, donor sees `/donation/success` with on-screen receipt + **Download PDF** (English/Hindi).
- Receipt data is stored in **browser `sessionStorage`** for that tab/session only.
- Permanent copy is in **Supabase** (`donations` table) when env vars are set.
- Recovery API: `POST /api/donation-receipt` with `payment_id` and any two of the stored email, mobile, and PAN. A matching lookup returns a short-lived receipt access token. Public PDF downloads require that token.

---

## 7. Go live on Razorpay (checklist)

### A. Razorpay Dashboard (Live mode)

1. Complete **KYC / business activation** so Live mode is enabled.
2. **Settings → API Keys → Live** — generate **Live** Key ID + Secret.
3. **Settings → Webhooks** (while in **Live** mode):
   - URL: `https://www.aadarfoundation.org/api/razorpay-webhook`
   - Events: **`payment.captured`** and **`qr_code.credited`** (the QR event writes the payment to Supabase)
   - Copy **Webhook Secret** (shown once).
4. Ensure payments are set to **capture** (orders use `payment_capture: 1` in code).

### B. Vercel → Production environment variables

| Variable | Value |
|----------|--------|
| `REACT_APP_RAZORPAY_KEY_ID` | `rzp_live_...` (same as below) |
| `RAZORPAY_KEY_ID` | `rzp_live_...` |
| `RAZORPAY_KEY_SECRET` | Live secret (Sensitive) |
| `RAZORPAY_WEBHOOK_SECRET` | From Live webhook (Sensitive) |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key (Sensitive, server only) |
| `RECEIPT_PDF_TOKEN_SECRET` | Unique random secret, at least 32 characters (Sensitive, server only) |
| `ALLOWED_ORIGINS` | `https://www.aadarfoundation.org,https://aadarfoundation.org` |

**Critical:** `REACT_APP_RAZORPAY_KEY_ID` and `RAZORPAY_KEY_ID` must be the **same mode** (both live). The checkout page detects a mismatch and blocks payment.

Redeploy after changing any variable.

### C. Supabase

1. Run `supabase/donations.sql` in SQL Editor (new projects).
2. If the table already exists, also run:
   ```sql
   alter table public.donations add column if not exists receipt_no text;
   alter table public.donations add column if not exists donor_father_or_husband text;
   alter table public.donations add column if not exists donor_address text;
   alter table public.donations add column if not exists donor_state text;
   alter table public.donations add column if not exists donor_city text;
   alter table public.donations add column if not exists donor_pin text;
   alter table public.donations add column if not exists updated_at timestamptz not null default now();
   ```
3. Confirm `GET /api/health` → `"donation_store": true`.

### D. Production smoke test (real ₹1–₹10)

1. Open `https://www.aadarfoundation.org/donate` (Donate2, when payments flags are on) → Pay, or `/donate/checkout` with an amount/purpose.
2. Complete a **small live** payment.
3. Confirm:
   - Success page + PDF download works.
   - Razorpay Dashboard → Payments shows **captured**.
   - Supabase `donations` row with `source: verify` (or `webhook` if verify failed).
4. Razorpay → Webhooks → send test `payment.captured` → expect **200**.

### E. Not built yet (optional improvements)

- Email receipt to donor (needs SendGrid/Resend + template).
- Admin dashboard to list/export donations (Supabase Studio works for now).
- Public “Retrieve my receipt” page wired to `POST /api/donation-receipt`.
- `payment.failed` webhook logging (updates existing Supabase rows to `failed`).
- Refund / dispute webhooks update Supabase status to `refunded` or `disputed`.

---

## 8. Recurring memberships (Razorpay Subscriptions)

Adds monthly/yearly membership tiers (Supporter/Sustainer/Patron) alongside one-time donations,
using Razorpay's **Subscriptions API** (plans + subscriptions, auto-charged each cycle).

### How it works

```mermaid
sequenceDiagram
  participant Donor
  participant Donate2 as /donate
  participant Checkout as /donate/checkout
  participant CreateAPI as POST /api/membership-subscription-create
  participant Razorpay
  participant VerifyAPI as POST /api/membership-subscription-verify
  participant Webhook as POST /api/razorpay-webhook
  participant Supabase

  Donor->>Donate2: Pick tier + Monthly/Yearly
  Donate2->>Checkout: navigate with { membership: { tierKey, frequency } }
  Checkout->>CreateAPI: donor details + tier/frequency
  CreateAPI->>Razorpay: plans.create (cached in Supabase) + subscriptions.create
  CreateAPI->>Supabase: insert membership_subscriptions row (status: created)
  CreateAPI-->>Checkout: subscription_id
  Checkout->>Razorpay: Checkout modal (subscription_id, not order_id)
  Razorpay-->>Checkout: payment_id + signature (first authorization charge)
  Checkout->>VerifyAPI: verify signature (payment_id|subscription_id)
  VerifyAPI->>Razorpay: payments.fetch + subscriptions.fetch
  VerifyAPI->>Supabase: insert donations row (is_recurring: true) + update membership_subscriptions
  Note over Webhook,Supabase: Every future cycle (no donor action)
  Razorpay->>Webhook: subscription.charged
  Webhook->>Supabase: insert donations row for that cycle's payment
  Razorpay->>Webhook: subscription.cancelled / halted / paused / resumed
  Webhook->>Supabase: update membership_subscriptions status
```

- Each recurring charge (including the first) becomes its own row in `donations`, tagged with
  `subscription_id`, `is_recurring: true`, and `frequency` — so existing receipt/PDF flows work
  unchanged for recurring charges.
- `membership_subscriptions` tracks the subscription lifecycle (status, current cycle dates,
  cancellation state) independent of individual donation rows.
- `membership_plans` caches Razorpay `plan_id`s per tier+frequency so repeat checkouts reuse the
  same plan instead of creating duplicates on Razorpay.

### Setup checklist

- [ ] Run `supabase/membership.sql` in Supabase **SQL Editor** (adds `membership_plans`,
      `membership_subscriptions`, and `subscription_id`/`is_recurring`/`frequency` columns on
      `donations`). Safe to re-run (`create table if not exists` / `add column if not exists`).
- [ ] Add the `subscription.*` events listed in §2 to your existing Razorpay webhook (same URL +
      secret as one-time payments — no new env var needed).
- [ ] No new Razorpay API keys required — subscriptions reuse `RAZORPAY_KEY_ID` /
      `RAZORPAY_KEY_SECRET` / `REACT_APP_RAZORPAY_KEY_ID`.
- [ ] Test in **Test mode**: Donate2 → Monthly or Yearly → pick a tier → Become a Member →
      complete the authorization charge with a Razorpay test card → confirm rows appear in both
      `donations` and `membership_subscriptions`.
- [ ] Test mode subscriptions can be charged instantly via Razorpay Dashboard → Subscriptions →
      your subscription → to confirm `subscription.charged` reaches the webhook.

### Not built yet (optional improvements)

- Donor-facing "manage/cancel my membership" self-service page (cancellation today is via
  Razorpay Dashboard or a direct call to `cancelSubscription` from `server/_lib/razorpaySubscriptions.js`).
- Dunning/retry emails on `subscription.halted` (payment method failing repeatedly).
- Admin view of active memberships (Supabase Studio works for now: `membership_subscriptions` table).
