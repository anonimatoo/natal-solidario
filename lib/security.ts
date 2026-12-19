import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const MIN_CENTS = 1000;
export const MAX_CENTS = 1000000;
export function parseAmount(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,5}(?:[.,]\d{1,2})?$/.test(value))
    return null;
  const [whole, fraction = ""] = value.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents >= MIN_CENTS && cents <= MAX_CENTS ? cents : null;
}
export function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}
function equal(a: string, b: string) {
  return (
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  );
}
export function makeReference(
  cents: number,
  mode: "sandbox" | "production",
  secret: string,
) {
  const payload = `natal.${mode}.${cents}.${randomUUID()}`;
  return `${payload}.${sign(payload, secret)}`;
}
export function verifyReference(ref: unknown, secret: string) {
  if (typeof ref !== "string") return null;
  const m =
    /^natal\.(sandbox|production)\.(\d+)\.([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(
      ref,
    );
  if (!m || !equal(m[4], sign(ref.slice(0, -65), secret))) return null;
  const cents = Number(m[2]);
  if (!Number.isSafeInteger(cents) || cents < MIN_CENTS || cents > MAX_CENTS)
    return null;
  return { mode: m[1], cents };
}
export function verifyWebhook(
  id: string,
  requestId: string,
  signature: string,
  secret: string,
  now = Date.now(),
) {
  if (
    !/^(?:\d{1,24}|ORD[A-Z0-9]{16,45})$/.test(id) ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(requestId) ||
    !secret
  )
    return false;
  if (
    !/^(?:ts=\d{10,13},\s*v1=[a-f0-9]{64}|v1=[a-f0-9]{64},\s*ts=\d{10,13})$/.test(
      signature,
    )
  )
    return false;
  const fields = Object.fromEntries(
    signature.split(",").map((x) => x.trim().split("=")),
  );
  const ts = fields.ts;
  if (!ts || !/^\d{10,13}$/.test(ts) || !fields.v1) return false;
  const time = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (Math.abs(now - time) > 10 * 60 * 1000) return false;
  return equal(
    fields.v1,
    sign(`id:${id.toLowerCase()};request-id:${requestId};ts:${ts};`, secret),
  );
}
