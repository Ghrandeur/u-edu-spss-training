// Netlify Function: POST /api/paystack/webhook (via redirect in netlify.toml)
// Reuses the exact same handler and logic as the Vercel deployment.
const { adapt } = require("../../lib/netlify-adapter");

exports.handler = adapt(require("../../api/paystack/webhook.js"));
