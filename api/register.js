// Vercel Serverless Function: POST /api/register
// Saves an SPSS training registration to Supabase (public.registrations).
// Uses only Node's built-in fetch (Node >= 18) — no dependencies.

const PARTICIPANT_TYPES = ["Student", "Researcher", "Other participant"];
const TRAINING_FORMATS = [
  "WhatsApp classes",
  "Google Meet",
  "Recorded video lessons",
  "Any format",
];
const REGISTRATION_RATES = ["early-bird", "late-payment"];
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
  if (!REGISTRATION_RATES.includes(registrationRate)) {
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

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/registrations`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        full_name: fullName,
        email,
        phone,
        participant_type: participantType,
        training_format: trainingFormat,
        registration_rate: registrationRate,
        contact_consent: contactConsent,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(`Supabase insert failed (${response.status}): ${detail.slice(0, 500)}`);
      return res.status(502).json({
        error: "We could not submit your registration. Please try again.",
      });
    }
  } catch (error) {
    console.error("Supabase request failed:", error);
    return res.status(502).json({
      error: "We could not submit your registration. Please try again.",
    });
  }

  return res.status(201).json({
    message:
      "Thank you — your registration has been received. We will contact you about payment and the next steps.",
  });
};
