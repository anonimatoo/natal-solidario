import { neon } from "@neondatabase/serverless";
import { sign } from "./security.ts";

type Context = {
  mode: "sandbox" | "production";
  signing: string;
};

const hits = new Map<string, number>();
let minute = 0;

function database() {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error("Database unavailable");
  }

  return neon(url, {
    fetchOptions: {
      signal: AbortSignal.timeout(5000)
    }
  });
}

function distributed(c: Context) {
  return (
    c.mode === "production" ||
    Boolean(process.env.DATABASE_URL)
  );
}

export async function limit(
  headers: Headers,
  c: Context,
  scope = "checkout"
) {
  const now = Math.floor(Date.now() / 60000);

  const ip =
    headers.get("x-vercel-forwarded-for")
      ?.split(",")[0].trim() || "local";

  const key =
    "ns:" + c.mode + ":" + scope + ":" +
    now + ":" + sign(ip, c.signing);

  let count: number;

  if (distributed(c)) {
    try {
      const sql = database();

      const result = await sql`
        INSERT INTO natal_solidario.rate_limits
          (bucket_key, hits, expires_at)
        VALUES
          (${key}, 1, NOW() + INTERVAL '120 seconds')
        ON CONFLICT (bucket_key)
        DO UPDATE SET
          hits = CASE
            WHEN rate_limits.expires_at <= NOW()
            THEN 1
            ELSE rate_limits.hits + 1
          END,
          expires_at = CASE
            WHEN rate_limits.expires_at <= NOW()
            THEN NOW() + INTERVAL '120 seconds'
            ELSE rate_limits.expires_at
          END
        RETURNING hits
      `;

      count = Number(result[0]?.hits);

      if (!Number.isSafeInteger(count) || count < 1) {
        throw new Error("Invalid rate limit");
      }
    } catch {
      return 503;
    }
  } else {
    if (now !== minute) {
      minute = now;
      hits.clear();
    }

    if (hits.size >= 10000 && !hits.has(key)) {
      return 429;
    }

    count = (hits.get(key) || 0) + 1;
    hits.set(key, count);
  }

  return count > (scope === "webhook" ? 300 : 30)
    ? 429
    : 0;
}

export async function notification(
  c: Context,
  id: string,
  requestId: string,
  mark = false
) {
  if (!distributed(c)) return false;

  const sql = database();

  const key =
    "ns:event:" + c.mode + ":" +
    sign(id + ":" + requestId, c.signing);

  if (mark) {
    const result = await sql`
      INSERT INTO natal_solidario.webhook_events
        (event_key, expires_at)
      VALUES
        (${key}, NOW() + INTERVAL '20 minutes')
      ON CONFLICT (event_key)
      DO UPDATE SET
        created_at = NOW(),
        expires_at = NOW() + INTERVAL '20 minutes'
      WHERE webhook_events.expires_at <= NOW()
      RETURNING event_key
    `;

    return result.length === 0;
  }

  const result = await sql`
    SELECT event_key
    FROM natal_solidario.webhook_events
    WHERE event_key = ${key}
      AND expires_at > NOW()
    LIMIT 1
  `;

  return result.length > 0;
}
