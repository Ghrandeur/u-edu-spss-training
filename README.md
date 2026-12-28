# SPSS for Academic Research — U-EDU Consultancy Services

Registration landing page for **"SPSS for Academic Research, Beginners' edition"**
by U-EDU Consultancy Services.

Training formats: WhatsApp classes · Google Meet · Recorded video lessons
Fees: Early bird ₦5k · Late payment ₦20k

> Payment is not collected on this page yet. The registration form records
> interest and contact details; a payment route will be added in a future update.

## Structure

- `index.html` — the landing page (hero, fees, why/steps, course outline, FAQ, registration form)
- `styles.css` — all page styling
- `api/register.js` — Vercel Serverless Function: validates and saves form submissions to Supabase
- `supabase/schema.sql` — database table + Row Level Security policy

## Environment variables

Set these on Vercel (Production / Preview / Development):

| Variable | Description |
| --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable (`sb_publishable_…`) key |

See `.env.example`.

## Database

The form inserts into `public.registrations`. RLS is enabled with an
insert-only policy for the `anon` role, so the public can register but
cannot read submitted personal data.

## Deploy

Static site + one API function. On Vercel, no build command or framework
is required — deploy the project as-is.
