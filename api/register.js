// Vercel Serverless Function: POST /api/register
// 1. Validates and saves a registration to Supabase (public.registrations)
//    with a generated Paystack payment reference and 'pending' status.
// 2. If PAYSTACK_SECRET_KEY is configured, initializes a Paystack checkout
//    and returns its authorization_url for the browser to redirect to.
//    If Paystack is not configured (or initialization fails), the
//    registration is still saved and the client falls back to
//    "we will contact you about payment".
// Uses only Node's built-in fetch (Node >= 18) — no dependencies.

const { getRate, generateReference, initializeTransaction } = require("../lib/payment");

const PARTICIPANT_TYPES = ["Student", "Researcher", "Other participant"];
const TRAINING_FORMATS = [
  "WhatsApp classes",
  "Google Meet",
  "Recorded video lessons",
  "Any format",
];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanString(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.length > 0) {
    return JSON.parse(req.body);
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function siteBaseUrl(req) {
  const host = req.headers && req.headers.host;
  if (host) {
    const protocol = (req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
    return `${protocol}://${host}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "https://u-edu-spss-training.vercel.app";
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  let payload;
  try {
    payload = await readBody(req);
  } catch {
    return res.status(400).json({ error: "Invalid request body." });
  }

  const fullName = cleanString(payload.fullName, 200);
  const email = cleanString(payload.email, 254).toLowerCase();
  const phone = cleanString(payload.phone, 40);
  const participantType = cleanString(payload.participantType, 60);
  const trainingFormat = cleanString(payload.trainingFormat, 60);
  const registrationRate = cleanString(payload.registrationRate, 40);
  const contactConsent = payload.contactConsent === true || payload.contactConsent === "on";

  if (fullName.length < 2) {
    return res.status(400).json({ error: "Please enter your full name." });
  }
  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }
  if (phone.length < 7) {
    return res.status(400).json({ error: "Please enter a valid phone / WhatsApp number." });
  }
  if (!PARTICIPANT_TYPES.includes(participantType)) {
    return res.status(400).json({ error: "Please select who you are." });
  }
  if (!TRAINING_FORMATS.includes(trainingFormat)) {
    return res.status(400).json({ error: "Please select a preferred training format." });
  }
  const rate = getRate(registrationRate);
  if (!rate) {
    return res.status(400).json({ error: "Please select a registration rate." });
  }
  if (!contactConsent) {
    return res.status(400).json({ error: "Please agree to be contacted about this training." });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || "";
  if (!supabaseUrl || !supabaseKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY environment variables.");
    return res.status(500).json({
      error: "Registration is temporarily unavailable. Please try again later.",
    });
  }

  const reference = generateReference();
  let insertedRow = null;

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/registrations`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        full_name: fullName,
        email,
        phone,
        participant_type: participantType,
        training_format: trainingFormat,
        registration_rate: registrationRate,
        contact_consent: contactConsent,
        payment_reference: reference,
        payment_status: "pending",
        amount_kobo: rate.amountKobo,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`Supabase insert failed (${response.status}): ${detail.slice(0, 500)}`);
      return res.status(502).json({
        error: "We could not submit your registration. Please try again.",
      });
    }

    const inserted = await response.json().catch(() => null);
    insertedRow = Array.isArray(inserted) ? inserted[0] || null : inserted;
  } catch (error) {
    console.error("Supabase request failed:", error);
    return res.status(502).json({
      error: "We could not submit your registration. Please try again.",
    });
  }

  // Registration is saved. Now start Paystack checkout if it is configured.
  let paymentUrl = null;
  if (process.env.PAYSTACK_SECRET_KEY) {
    try {
      const metadata = {
        registration_rate: registrationRate,
        full_name: fullName,
        phone,
        participant_type: participantType,
        training_format: trainingFormat,
        custom_fields: [
          { display_name: "Registration rate", value: rate.label },
          { display_name: "Training format", value: trainingFormat },
        ],
      };
      if (insertedRow && insertedRow.id) metadata.registration_id = insertedRow.id;

      const transaction = await initializeTransaction({
        email,
        amountKobo: rate.amountKobo,
        reference,
        callbackUrl: `${siteBaseUrl(req)}/`,
        metadata,
      });
      paymentUrl = transaction.authorization_url;
    } catch (error) {
      // Keep the registration; the user falls back to manual payment contact.
      console.error("Paystack initialize failed:", error.message || error);
    }
  }

  if (paymentUrl) {
    return res.status(201).json({
      message:
        "Registration received — redirecting you to secure Paystack checkout to complete payment.",
      paymentUrl,
      reference,
    });
  }

  return res.status(201).json({
    message:
      "Thank you — your registration has been received. We will contact you about payment and the next steps.",
    paymentUrl: null,
    reference,
  });
};
