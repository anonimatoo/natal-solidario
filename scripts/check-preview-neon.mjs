const env = process.env;

if (
  env.VERCEL_ENV === "preview" &&
  env.CHECK_PREVIEW_NEON === "true"
) {
  try {
    if (
      env.MP_ENVIRONMENT !== "sandbox" ||
      env.MP_CHECKOUT_API !== "checkout_pro" ||
      env.ENABLE_REAL_DONATIONS !== "false" ||
      env.PRODUCTION_READINESS_CONFIRMED !== "false" ||
      !env.DATABASE_URL
    ) throw Error("Invalid preview configuration");

    const { randomUUID } = await import("node:crypto");
    const { limit, notification } =
      await import("../lib/limits.ts");

    const ctx = {
      mode: "sandbox",
      signing: randomUUID()
    };

    const id = randomUUID();
    const headers = new Headers();

    if (
      (await limit(headers, ctx, "probe")) !== 0 ||
      (await notification(ctx, id, "probe")) ||
      (await notification(ctx, id, "probe", true)) ||
      !(await notification(ctx, id, "probe")) ||
      !(await notification(ctx, id, "probe", true))
    ) throw Error("Database verification failed");

    console.log("NEON_PREVIEW_OK");
  } catch {
    console.error("NEON_PREVIEW_FAILED");
    process.exitCode = 1;
  }
}
