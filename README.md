# SPSS for Academic Research — U-EDU Consultancy Services

Registration landing page for **"SPSS for Academic Research, Beginners' edition"**
by U-EDU Consultancy Services.

Training formats: WhatsApp classes · Google Meet · Recorded video lessons
Fees: Early bird ₦5,000

## Payment flow (Paystack)

1. Visitor submits the registration form (`POST /api/register`).
2. The registration is saved to Supabase with a generated payment
   reference, `payment_status = 'pending'`, and the server-side amount
   for the chosen rate (amounts are never trusted from the client).
3. If `PAYSTACK_SECRET_KEY` is configured, a Paystack transaction is
   initialized and the browser is redirected to Paystack's hosted
   checkout (`authorization_url`).
4. Paystack redirects back to the site with `?reference=...`; the page
   calls `GET /api/paystack/verify` to confirm server-side.
5. Paystack also posts to `POST /api/paystack/webhook`. The signature is
   verified (HMAC-SHA512 over the raw body), the transaction is
   re-verified with Paystack, the amount is cross-checked against the
   registration, and the row is marked `paid` (with `paid_at`).
6. If `WHATSAPP_GROUP_URL` is configured, the verify response includes
   it **only after** Paystack confirms success, and the browser then
   redirects the confirmed user to the training WhatsApp group.

If Paystack is not configured, registrations are still saved and the
visitor is told payment instructions will follow — the form never breaks.

## Structure

- `index.html` — the landing page (hero, why/steps, course outline, FAQ, registration form)
- `styles.css` — all page styling
- `api/register.js` — validate + save registration, start Paystack checkout
- `api/paystack/verify.js` — confirm payment on return from checkout
- `api/paystack/webhook.js` — Paystack webhook (marks registrations paid)
- `lib/payment.js` — shared server-only Paystack/Supabase helpers
- `supabase/schema.sql` — database table + Row Level Security policy

## Environment variables (Vercel)

Set these in Vercel → Project → Settings → Environment Variables.
**Secret keys are server-only — never commit them or expose them client-side.**

| Variable | Required | Description |
| --- | --- | --- |
| `SUPABASE_URL` | Yes | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable (`sb_publishable_…`) key, used to insert registrations |
| `SUPABASE_SECRET_KEY` | Yes (for paid marking) | Supabase secret/service-role (`sb_secret_…`) key, used by webhook/verify to update payment status |
| `PAYSTACK_SECRET_KEY` | Yes (for checkout) | Paystack secret key (`sk_test_…` in test mode, `sk_live_…` in live mode) |
| `PAYSTACK_PUBLIC_KEY` | Optional | Only needed for an inline popup flow; not used by the current redirect flow |
| `WHATSAPP_GROUP_URL` | Optional | `https://chat.whatsapp.com/...` invite link; returned by `/api/paystack/verify` only after payment confirmation, then the browser redirects there |

See `.env.example`.

## Webhook setup

In Paystack dashboard → Settings → API Keys & Webhooks, set the webhook URL to:

```
https://u-edu-spss-training.vercel.app/api/paystack/webhook
```

Use the test-mode webhook URL while `PAYSTACK_SECRET_KEY` is a test key,
and the live-mode URL after switching to live keys. After changing
environment variables in Vercel, redeploy so the functions pick them up.

## Database

The form inserts into `public.registrations`. RLS is enabled with an
insert-only policy for the `anon` role, so the public can register but
cannot read submitted personal data. Payment columns:
`payment_reference` (unique), `payment_status`
(`pending`/`paid`/`failed`/`abandoned`), `amount_kobo`, `paid_at`.

## Deploy

Static site + serverless API functions. On Vercel, no build command or
framework is required — deploy the project as-is.

## Deploy to Netlify (same code, mirrors Vercel)

Netlify Function adapters in `netlify/functions/` reuse the exact same
handlers as Vercel via `lib/netlify-adapter.js`. `netlify.toml` publishes
`dist/` (copies of `index.html` + `styles.css`) and rewrites `/api/*` to
`/.netlify/functions/*`, so the page code is identical on both platforms.

Set the same environment variables in Netlify (Site settings ->
Environment variables): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SECRET_KEY`, `PAYSTACK_SECRET_KEY`, `WHATSAPP_GROUP_URL`.

Paystack sends webhooks to **one URL per mode**. Point it at the primary
site's webhook (`https://<your-site>/api/paystack/webhook`) — the
return-page verification works on both sites regardless.

Deploy either with the Netlify CLI (`netlify deploy --build --prod`) or
by connecting this GitHub repo in the Netlify dashboard (build settings
come from `netlify.toml`).
