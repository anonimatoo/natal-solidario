import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { parseAmount, MIN_CENTS, MAX_CENTS } from "./security.ts";
type Mode = "sandbox" | "production";
export type DonationMethod = "pix" | "card" | "boleto";
export function validDonationMethod(value: unknown): value is DonationMethod {
  return value === "pix" || value === "card" || value === "boleto";
}
const mac = (p: string, s: string) =>
  createHmac("sha256", s).update(p).digest("base64url").slice(0, 22);
export function createOrderReference(
  cents: number,
  mode: Mode,
  secret: string,
  nonce = randomUUID().replaceAll("-", "").slice(0, 20),
) {
  const p = `ns_${mode === "sandbox" ? "t" : "p"}_${cents}_${nonce}`;
  return p + "_" + mac(p, secret);
}
export function verifyOrderReference(ref: unknown, secret: string) {
  if (typeof ref !== "string") return null;
  const m = /^ns_([tp])_(\d{4,7})_([a-f0-9]{20})_([a-zA-Z0-9_-]{22})$/.exec(
    ref,
  );
  if (
    !m ||
    !timingSafeEqual(
      Buffer.from(m[4]),
      Buffer.from(mac(ref.slice(0, -23), secret)),
    )
  )
    return null;
  const cents = Number(m[2]);
  if (cents < MIN_CENTS || cents > MAX_CENTS) return null;
  return { mode: m[1] === "t" ? "sandbox" : "production", cents };
}
export function validEmail(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 128 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}
export function orderIdMatches(id: string, mode: Mode) {
  return (
    /^ORD[A-Z0-9]{16,45}$/.test(id) &&
    id.startsWith("ORDTST") === (mode === "sandbox")
  );
}
// The OAuth documentation defines APP_USR tokens as client ID, issuance
// timestamp, security hash and user ID. Never return/log the token itself.
export function applicationIdFromAccessToken(
  token: unknown,
): string | undefined {
  if (typeof token !== "string") return undefined;
  return /^APP_USR-([1-9][0-9]{0,23})-[0-9]{6}-[a-fA-F0-9]{32}-[1-9][0-9]{0,23}$/.exec(
    token,
  )?.[1];
}
export function sellerIdFromAccessToken(token: unknown): string | undefined {
  if (typeof token !== "string" || !applicationIdFromAccessToken(token))
    return undefined;
  return /-([1-9][0-9]{0,23})$/.exec(token)?.[1];
}
export function validApplicationId(value: unknown): string | undefined {
  const candidate =
    typeof value === "string"
      ? value
      : typeof value === "number" && Number.isSafeInteger(value)
        ? String(value)
        : "";
  return /^[1-9][0-9]{0,23}$/.test(candidate) ? candidate : undefined;
}
export function orderApplicationId(
  order: Record<string, unknown>,
): string | undefined {
  const data = order.integration_data;
  return data && typeof data === "object"
    ? validApplicationId((data as Record<string, unknown>).application_id)
    : undefined;
}
export function classifyOrder(
  p: Record<string, unknown>,
  id: string,
  mode: Mode,
  secret: string,
  expected?: string,
  application?: string,
) {
  const ref = verifyOrderReference(p.external_reference, secret);
  if (
    !orderIdMatches(id, mode) ||
    p.id !== id ||
    !ref ||
    ref.mode !== mode ||
    (expected && expected !== p.external_reference) ||
    p.currency !== "BRL" ||
    parseAmount(p.total_amount) !== ref.cents ||
    !application ||
    orderApplicationId(p) !== application
  )
    return "unverified";
  if (
    p.status === "processed" &&
    p.status_detail === "accredited" &&
    parseAmount(p.total_paid_amount) === ref.cents
  )
    return "approved";
  if (
    [
      "failed",
      "canceled",
      "cancelled",
      "expired",
      "refunded",
      "charged_back",
    ].includes(String(p.status))
  )
    return "failed";
  return "pending";
}
