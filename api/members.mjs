// GET /api/members?r=geography,travel -> {"members":{"geography":123,"travel":456}} (keys in lower case)
// Needs REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET in the Vercel project's environment variables.

const MAX = 20;
const NAME = /^[A-Za-z0-9_-]{2,30}$/;
const AGENT = process.env.REDDIT_USER_AGENT || "web:redditmap:1.0";
let token = null; // reused while this instance stays warm

async function getToken() {
  if (token && token.until > Date.now()) return token.value;
  const pair = `${process.env.REDDIT_CLIENT_ID}:${process.env.REDDIT_CLIENT_SECRET}`;
  const res = await fetch("https://www.reddit.com/api/v1/access_token", {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(pair).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded", "User-Agent": AGENT },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(8000),
  });
  const body = res.ok ? await res.json() : {};
  if (!body.access_token) throw new Error(`Reddit sign-in failed (${res.status})`);
  token = { value: body.access_token, until: Date.now() + ((body.expires_in || 3600) - 60) * 1000 };
  return token.value;
}

async function lookUp(names) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://oauth.reddit.com/api/info?raw_json=1&sr_name=${names.join(",")}`, {
      headers: { Authorization: `Bearer ${await getToken()}`, "User-Agent": AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401 && attempt === 0) { token = null; continue; } // expired early
    if (!res.ok) throw new Error(`Reddit lookup failed (${res.status})`);
    const members = {};
    for (const { data } of (await res.json()).data?.children || [])
      if (data?.display_name && Number.isFinite(data.subscribers)) members[data.display_name.toLowerCase()] = data.subscribers;
    return members;
  }
}

export default async function handler(req, res) {
  const send = (status, body, cache = "no-store") => { res.setHeader("Cache-Control", cache); res.status(status).json(body); };
  if (req.method !== "GET") return send(405, { error: "Use GET" });
  const names = [...new Set(String(req.query.r || "").split(","))];
  if (names.length > MAX || !names.every((n) => NAME.test(n))) return send(400, { error: `Send 1 to ${MAX} subreddit names` });
  const missing = ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) return send(503, { error: `Member counts are not set up. Missing in Vercel: ${missing.join(", ")}` });
  try {
    // Counts move slowly, so the CDN keeps each answer for a day to stay well inside Reddit's limits.
    send(200, { members: await lookUp(names) }, "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400");
  } catch (e) {
    console.error(e.message);
    send(502, { error: "Reddit did not answer" });
  }
}
