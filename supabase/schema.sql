-- SPSS for Academic Research — registrations table
-- Run against the Supabase project referenced by SUPABASE_URL.
-- Registrations are inserted by the /api/register serverless function
-- using the publishable key, so Row Level Security allows INSERT for
-- the anon role but grants no public SELECT access to personal data.

create table if not exists public.registrations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  phone text not null,
  participant_type text not null,
  training_format text not null,
  registration_rate text not null check (registration_rate in ('early-bird', 'late-payment')),
  contact_consent boolean not null,
  created_at timestamptz not null default now(),
  payment_reference text
);

alter table public.registrations enable row level security;

grant insert on public.registrations to anon;

drop policy if exists "Allow public registration inserts" on public.registrations;

create policy "Allow public registration inserts"
  on public.registrations
  for insert
  to anon
  with check (
    contact_consent = true
    and registration_rate in ('early-bird', 'late-payment')
    and char_length(full_name) between 2 and 200
    and char_length(email) between 3 and 254
    and char_length(phone) between 7 and 40
  );
