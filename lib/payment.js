// Shared server-side helpers for Paystack payments and Supabase updates.
// Used by api/register.js, api/paystack/webhook.js and api/paystack/verify.js.
//
// SERVER ONLY: this module relies on PAYSTACK_SECRET_KEY and
// SUPABASE_SECRET_KEY environment variables. Never import it from
// browser code and never expose those keys on the client.

const crypto = require("crypto");

// Amounts are fixed server-side and must never be trusted from the client.
// Paystack Nigeria amounts are in kobo (₦5,000 = 500000, ₦20,000 = 2000000).
const RATES = {
  "early-bird": { amountKobo: 500000, amountNaira: 5000, label: "Early bird" },
  "late-payment": { amountKobo: 2000000, amountNaira: 20000, label: "Late payment" },
};

function getRate(rate) {
  return RATES[rate] || null;
}

function generateReference() {
  return `uedu_${Date.now()}_${crypto.randomBytes(16).toString("hex")}`;
}

function paystackSecretKey() {
  return process.env.PAYSTACK_SECRET_KEY || "";
}

function supabaseBaseUrl() {
  return (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
}

// The secret (service-role) key bypasses Row Level Security, which is how the
// webhook can mark a registration as paid. It must stay server-side only.
function supabaseSecretKey() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

async function initializeTransaction({ email, amountKobo, reference, callbackUrl, metadata }) {
  const secretKey = paystackSecretKey();
  if (!secretKey) throw new Error("PAYSTACK_SECRET_KEY is not configured");

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      amount: amountKobo,
      currency: "NGN",
      reference,
      callback_url: callbackUrl,
      metadata: metadata || {},
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.status || !data.data || !data.data.authorization_url) {
    throw new Error(
      `Paystack initialize failed (${response.status}): ${data.message || "unexpected response"}`
    );
  }
  return data.data; // { authorization_url, access_code, reference }
}

async function verifyTransaction(reference) {
  const secretKey = paystackSecretKey();
  if (!secretKey) throw new Error("PAYSTACK_SECRET_KEY is not configured");

  const response = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      `Paystack verify failed (${response.status}): ${data.message || "unexpected response"}`
    );
  }
  return data.data || null; // { status, amount, currency, reference, customer, paid_at }
}

function verifyWebhookSignature(rawBody, signature) {
  const secretKey = paystackSecretKey();
  if (!secretKey || !signature || !rawBody) return false;

  const expected = crypto
    .createHmac("sha512", secretKey)
    .update(rawBody)
    .digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");
  const signatureBuffer = Buffer.from(String(signature), "utf8");
  if (expectedBuffer.length !== signatureBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
}

async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function getRegistrationByReference(reference) {
  const baseUrl = supabaseBaseUrl();
  const secretKey = supabaseSecretKey();
  if (!baseUrl || !secretKey) return null;

  const response = await fetch(
    `${baseUrl}/rest/v1/registrations?payment_reference=eq.${encodeURIComponent(
      reference
    )}&select=id,email,amount_kobo,payment_status,registration_rate&limit=1`,
    {
      method: "GET",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        Accept: "application/json",
      },
    }
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(
      `Supabase lookup by reference failed (${response.status}): ${detail.slice(0, 300)}`
    );
    return null;
  }

  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function markRegistrationPayment({ reference, status, paidAt }) {
  const baseUrl = supabaseBaseUrl();
  const secretKey = supabaseSecretKey();
  if (!baseUrl || !secretKey) {
    throw new Error("SUPABASE_SECRET_KEY (or SUPABASE_URL) is not configured");
  }

  const updates = { payment_status: status };
  if (paidAt) updates.paid_at = paidAt;

  const response = await fetch(
    `${baseUrl}/rest/v1/registrations?payment_reference=eq.${encodeURIComponent(reference)}`,
    {
      method: "PATCH",
      headers: {
        apikey: secretKey,
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify(updates),
    }
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Supabase payment update failed (${response.status}): ${detail.slice(0, 300)}`
    );
  }
  return true;
}

module.exports = {
  RATES,
  getRate,
  generateReference,
  initializeTransaction,
  verifyTransaction,
  verifyWebhookSignature,
  readRawBody,
  getRegistrationByReference,
  markRegistrationPayment,
};
