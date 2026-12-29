// Vercel Serverless Function: GET /api/paystack/verify?reference=uedu_...
// Called by the landing page when the user returns from Paystack checkout.
// Re-verifies the transaction server-side and, on success, marks the
// registration paid (the webhook does the same thing authoritatively).

const {
  verifyTransaction,
  getRegistrationByReference,
  markRegistrationPayment,
} = require("../../lib/payment");

function getReference(req) {
  if (req.query && req.query.reference) return String(req.query.reference);
  try {
    return new URL(req.url, "http://localhost").searchParams.get("reference") || "";
  } catch {
    return "";
  }
}

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const reference = getReference(req);
  if (!/^uedu_[A-Za-z0-9_]+$/.test(reference)) {
    return res.status(400).json({ status: "invalid", error: "Invalid payment reference." });
  }

  if (!process.env.PAYSTACK_SECRET_KEY) {
    return res.status(503).json({
      status: "unconfigured",
      error: "Payment verification is not configured yet.",
    });
  }

  let transaction;
  try {
    transaction = await verifyTransaction(reference);
  } catch (error) {
    console.error("Paystack verify failed:", error.message || error);
    return res.status(502).json({
      status: "error",
      error: "Could not verify payment right now. Please try again shortly.",
    });
  }

  if (transaction && transaction.status === "success") {
    const registration = await getRegistrationByReference(reference).catch(() => null);
    if (
      registration &&
      registration.amount_kobo != null &&
      (Number(transaction.amount) !== Number(registration.amount_kobo) ||
        (transaction.currency && transaction.currency !== "NGN"))
    ) {
      console.error(
        `Amount mismatch on verify for ${reference}: Paystack ${transaction.amount} vs registration ${registration.amount_kobo}`
      );
      return res.status(200).json({
        status: "mismatch",
        message:
          "We could not confirm this payment automatically. Please contact us with your reference.",
      });
    }

    try {
      await markRegistrationPayment({
        reference,
        status: "paid",
        paidAt: transaction.paid_at || new Date().toISOString(),
      });
    } catch (error) {
      // The webhook will also mark it paid; don't fail the user's return flow.
      console.error("Could not mark registration paid on verify:", error.message || error);
    }

    return res.status(200).json({
      status: "paid",
      message: "Payment confirmed — thank you! Your registration is complete.",
      // Only sent after Paystack has confirmed success server-side.
      whatsappUrl: process.env.WHATSAPP_GROUP_URL || null,
    });
  }

  if (transaction && (transaction.status === "failed" || transaction.status === "abandoned")) {
    try {
      await markRegistrationPayment({ reference, status: "failed" });
    } catch (error) {
      console.error("Could not mark registration failed on verify:", error.message || error);
    }
    return res.status(200).json({
      status: "failed",
      message: "Your payment was not completed. Please try again or contact us.",
    });
  }

  return res.status(200).json({
    status: (transaction && transaction.status) || "unknown",
    message:
      "We could not confirm your payment yet. If you paid, we will confirm shortly.",
  });
};
