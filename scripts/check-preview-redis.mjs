// Optional integration check. Never contact a database from production builds.
const env = process.env;
if (env.VERCEL_ENV === "preview" && env.CHECK_PREVIEW_REDIS === "true") {
  try {
    if (
      env.MP_ENVIRONMENT !== "sandbox" ||
      env.MP_CHECKOUT_API !== "checkout_pro" ||
      env.ENABLE_REAL_DONATIONS !== "false" ||
      env.PRODUCTION_READINESS_CONFIRMED !== "false" ||
      !env.UPSTASH_REDIS_REST_URL ||
      !env.UPSTASH_REDIS_REST_TOKEN
    ) throw Error();

    const { randomUUID } = await import("node:crypto");
    const { limit, notification } = await import("../lib/limits.ts");
    const ctx = { mode: "sandbox", signing: randomUUID() };
    const id = randomUUID();
    const headers = new Headers();
    // Random namespace, independent of any donor or payment. Keys expire via TTL.
    if (
      (await limit(headers, ctx, "probe")) !== 0 ||
      (await notification(ctx, id, "probe")) ||
      (await notification(ctx, id, "probe", true)) ||
      !(await notification(ctx, id, "probe")) ||
      !(await notification(ctx, id, "probe", true))
    ) throw Error();
    console.log("REDIS_PREVIEW_OK: EVAL, GET, SET NX EX, duplicate");
  } catch {
    console.error("REDIS_PREVIEW_FAILED: confira o sandbox e a disponibilidade do Redis.");
    process.exitCode = 1;
  }
}
