// Vercel Serverless Function: POST /api/paystack/webhook
// Receives Paystack webhook events. The signature is verified with
// HMAC-SHA512 against PAYSTACK_SECRET_KEY using the RAW request body,
// the transaction is re-verified with Paystack, the amount is
// cross-checked against the registration, and only then is the
// registration marked paid in Supabase.
//
// Register this URL in Paystack's dashboard
// (Settings -> API Keys & Webhooks):
//   https://u-edu-spss-training.vercel.app/api/paystack/webhook

const {
  verifyWebhookSignature,
  verifyTransaction,
  getRegistrationByReference,
  markRegistrationPayment,
  readRawBody,
} = require("../../lib/payment");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  if (!process.env.PAYSTACK_SECRET_KEY) {
    console.error("PAYSTACK_SECRET_KEY is not configured; webhook cannot be verified.");
    return res.status(500).json({ error: "Payment webhook is not configured." });
  }

  let rawBody;
  try {
    rawBody = await readRawBody(req);
  } catch {
    return res.status(400).json({ error: "Invalid request body." });
  }

  const signature = req.headers["x-paystack-signature"];
  if (!verifyWebhookSignature(rawBody, signature)) {
    return res.status(401).json({ error: "Invalid webhook signature." });
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "Invalid JSON payload." });
  }

  const data = event.data || {};
  const reference = data.reference;
  if (!reference) {
    return res.status(200).json({ received: true });
  }

  if (event.event === "charge.success") {
    try {
      // Defense in depth: never trust the webhook alone — re-verify.
      const transaction = await verifyTransaction(reference);
      if (!transaction || transaction.status !== "success") {
        console.error(
          `Webhook charge.success for ${reference} but Paystack verify returned: ${
            transaction ? transaction.status : "no transaction"
          }`
        );
        return res.status(200).json({ received: true });
      }

      const registration = await getRegistrationByReference(reference).catch(() => null);
      if (
        registration &&
        registration.amount_kobo != null &&
        (Number(transaction.amount) !== Number(registration.amount_kobo) ||
          (transaction.currency && transaction.currency !== "NGN"))
      ) {
        console.error(
          `Amount mismatch for ${reference}: Paystack ${transaction.amount} vs registration ${registration.amount_kobo}`
        );
        return res.status(200).json({ received: true });
      }

      await markRegistrationPayment({
        reference,
        status: "paid",
        paidAt: transaction.paid_at || new Date().toISOString(),
      });
    } catch (error) {
      // Returning 500 makes Paystack retry the webhook later.
      console.error("Webhook processing failed:", error.message || error);
      return res.status(500).json({ error: "Webhook processing failed." });
    }
    return res.status(200).json({ received: true });
  }

  if (event.event === "charge.failed") {
    try {
      const existing = await getRegistrationByReference(reference).catch(() => null);
      if (existing && existing.payment_status === "paid") {
        // Never downgrade a confirmed payment on a later failed event/replay.
        return res.status(200).json({ received: true });
      }
      await markRegistrationPayment({ reference, status: "failed" });
    } catch (error) {
      console.error("Webhook failed-payment processing failed:", error.message || error);
      return res.status(500).json({ error: "Webhook processing failed." });
    }
    return res.status(200).json({ received: true });
  }

  return res.status(200).json({ received: true, ignored: true });
};
