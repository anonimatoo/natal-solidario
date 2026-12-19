import { neon } from "@neondatabase/serverless";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const database = process.env.DATABASE_URL;

  if (!secret || secret.length < 32 || !database) {
    return Response.json(
      { error: "Unavailable" },
      { status: 503 }
    );
  }

  const actual = Buffer.from(
    request.headers.get("authorization") || ""
  );

  const expected = Buffer.from("Bearer " + secret);

  if (
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  ) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const sql = neon(database, {
      fetchOptions: {
        signal: AbortSignal.timeout(10000)
      }
    });

    const result = await sql.transaction([
      sql`
        WITH expired AS (
          DELETE FROM natal_solidario.rate_limits
          WHERE expires_at <= NOW()
          RETURNING 1
        )
        SELECT COUNT(*)::int AS removed FROM expired
      `,
      sql`
        WITH expired AS (
          DELETE FROM natal_solidario.webhook_events
          WHERE expires_at <= NOW()
          RETURNING 1
        )
        SELECT COUNT(*)::int AS removed FROM expired
      `
    ]);

    return Response.json({
      success: true,
      rateLimitsRemoved: result[0][0].removed,
      webhookEventsRemoved: result[1][0].removed
    });

  } catch {
    return Response.json(
      { error: "Cleanup failed" },
      { status: 503 }
    );
  }
}
