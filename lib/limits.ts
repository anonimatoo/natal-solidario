import { sign } from "./security.ts";
const hits = new Map<string, number>();
let minute = 0;
// Atomic increment with a bounded TTL across instances.
const increment =
  "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n";
async function redis(command: string[]) {
  const url = new URL(process.env.UPSTASH_REDIS_REST_URL || "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".upstash.io") ||
    url.username ||
    url.password ||
    url.port ||
    !token
  )
    throw Error();
  const r = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(2500),
  });
  if (!r.ok) throw Error();
  const data = await r.json();
  if (data.error || !("result" in data)) throw Error();
  return data.result;
}
type Context = { mode: "sandbox" | "production"; signing: string };
function distributed(c: Context) {
  return (
    c.mode === "production" ||
    Boolean(
      process.env.UPSTASH_REDIS_REST_URL ||
      process.env.UPSTASH_REDIS_REST_TOKEN,
    )
  );
}
export async function limit(headers: Headers, c: Context, scope = "checkout") {
  const now = Math.floor(Date.now() / 60000);
  const ip =
    headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "local";
  const key =
    "ns:" + c.mode + ":" + scope + ":" + now + ":" + sign(ip, c.signing);
  let count: number;
  if (distributed(c)) {
    try {
      count = await redis(["EVAL", increment, "1", key]);
      if (!Number.isSafeInteger(count) || count < 1) throw Error();
    } catch {
      return 503;
    }
  } else {
    if (now !== minute) {
      minute = now;
      hits.clear();
    }
    if (hits.size >= 10000) return 429;
    count = (hits.get(key) || 0) + 1;
    hits.set(key, count);
  }
  return count > (scope === "webhook" ? 300 : 30) ? 429 : 0;
}
export async function notification(
  c: Context,
  id: string,
  requestId: string,
  mark = false,
) {
  if (!distributed(c)) return false;
  const key =
    "ns:event:" + c.mode + ":" + sign(id + ":" + requestId, c.signing);
  if (mark) {
    const result = await redis(["SET", key, "1", "NX", "EX", "1200"]);
    if (result !== null && result !== "OK") throw Error();
    return result === null;
  }
  return (await redis(["GET", key])) === "1";
}
