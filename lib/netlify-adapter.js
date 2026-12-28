// Adapter that lets the existing Vercel-style handlers (api/*.js) run
// unchanged as Netlify Functions. It translates a Netlify event into the
// (req, res) objects the Vercel handlers expect, then translates the
// captured response back into Netlify's { statusCode, headers, body }.
//
// The request is a real Readable stream (with method/headers/body/url
// attached) so handlers that read the raw body via `for await` — the
// Paystack webhook signature check — work exactly as on Vercel.

const { Readable } = require("stream");

function adapt(vercelHandler) {
  return async function netlifyHandler(event = {}) {
    const headers = {};
    for (const [key, value] of Object.entries(event.headers || {})) {
      headers[String(key).toLowerCase()] = value;
    }

    const rawBody = event.body || "";
    const decodedBody =
      event.isBase64Encoded && rawBody
        ? Buffer.from(rawBody, "base64").toString("utf8")
        : rawBody;

    const req = Readable.from(decodedBody ? [Buffer.from(decodedBody, "utf8")] : []);
    req.method = event.httpMethod || "GET";
    req.headers = headers;
    req.body = decodedBody;
    req.query = event.queryStringParameters || {};
    if (event.rawUrl) {
      req.url = event.rawUrl;
    } else {
      const qs = event.queryStringParameters
        ? `?${new URLSearchParams(event.queryStringParameters).toString()}`
        : "";
      req.url = `${event.path || "/"}${qs}`;
    }

    const res = {
      statusCode: 200,
      headers: {},
      body: undefined,
      setHeader(name, value) {
        this.headers[String(name).toLowerCase()] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(obj) {
        this.body = obj;
        if (!this.headers["content-type"]) this.headers["content-type"] = "application/json";
        return this;
      },
    };

    await vercelHandler(req, res);

    return {
      statusCode: res.statusCode,
      headers: res.headers,
      body: typeof res.body === "string" ? res.body : JSON.stringify(res.body ?? {}),
    };
  };
}

module.exports = { adapt };
