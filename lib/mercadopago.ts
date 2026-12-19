import { createHash } from "node:crypto";
// SHA-256 of the campaign's public SDK keys. Rotate with a reviewed identity change.
const fingerprints = {
  sandbox: "9c57758acef33022438dbee05c57e8517b834a447d7824b3c97a78718db3a88b",
  production:
    "1eedd96571a77fd69e32c5c2c0cce5b8b8fc7c68d1f5ae40a073cafb48f2b644",
};
export function boundPublicKey(
  key: string | undefined,
  opposite: string | undefined,
  expected: string,
) {
  if (!key || key === opposite || !/^(APP_USR|TEST)-[a-f0-9-]{36}$/i.test(key))
    return "";
  return createHash("sha256").update(key).digest("hex") === expected ? key : "";
}
import {
  applicationIdFromAccessToken,
  sellerIdFromAccessToken,
  orderIdMatches,
  verifyOrderReference,
  classifyOrder,
  validDonationMethod,
  validEmail,
} from "./orders.ts";
import { parseAmount, sign } from "./security.ts";
import { createOrderReference } from "./orders.ts";

export function configuration() {
  const e = process.env,
    live = e.MP_ENVIRONMENT === "production",
    mode = live ? "production" : "sandbox";
  const token =
    (live ? e.MP_PIX_LIVE_ACCESS_TOKEN : e.MP_PIX_TEST_ACCESS_TOKEN) || "";
  const webhookSecret =
    (live ? e.MP_PIX_LIVE_WEBHOOK_SECRET : e.MP_PIX_TEST_WEBHOOK_SECRET) || "";
  const signing = e.DONATION_SIGNING_SECRET || "",
    application = applicationIdFromAccessToken(token),
    seller = sellerIdFromAccessToken(token);
  const key = live
    ? e.NEXT_PUBLIC_MP_PUBLIC_KEY
    : e.NEXT_PUBLIC_MP_TEST_PUBLIC_KEY;
  const allowed = live
    ? e.VERCEL_ENV === "production" &&
      e.ENABLE_REAL_DONATIONS === "true" &&
      e.PRODUCTION_READINESS_CONFIRMED === "true" &&
      e.CAMPAIGN_LEGAL_RESPONSIBLE?.trim() &&
      e.CAMPAIGN_CONTACT?.trim() &&
      e.CAMPAIGN_LOCATION?.trim() &&
      seller === "1405341823" &&
      application === "6235363148537746" &&
      application === e.MP_ORDERS_APPLICATION_ID &&
      ![
        e.MP_PRODUCTION_ACCESS_TOKEN,
        e.MP_ORDERS_LIVE_ACCESS_TOKEN,
        e.MP_PIX_TEST_ACCESS_TOKEN,
        e.MP_TEST_ACCESS_TOKEN,
      ].includes(token) &&
      webhookSecret !== e.MP_PIX_TEST_WEBHOOK_SECRET
    : e.MP_ENVIRONMENT === "sandbox" &&
      e.ENABLE_REAL_DONATIONS === "false" &&
      e.PRODUCTION_READINESS_CONFIRMED === "false" &&
      seller === "3949505896" &&
      application === "931621678466487" &&
      application === e.MP_ORDERS_TEST_APPLICATION_ID &&
      token !== e.MP_PIX_LIVE_ACCESS_TOKEN &&
      webhookSecret !== e.MP_PIX_LIVE_WEBHOOK_SECRET &&
      token !== e.MP_ORDERS_LIVE_ACCESS_TOKEN &&
      token !== e.MP_PRODUCTION_ACCESS_TOKEN;
  const ready = Boolean(
    allowed &&
    application &&
    seller &&
    e.MP_CHECKOUT_API === "orders" &&
    signing.trim().length >= 32 &&
    webhookSecret.trim().length >= 32 &&
    webhookSecret !== e.MP_WEBHOOK_SECRET &&
    signing !== webhookSecret,
  );
  return {
    mode,
    ready,
    token,
    webhookSecret,
    signing,
    application,
    seller,
    publicKey: ready
      ? boundPublicKey(
          key,
          live ? e.NEXT_PUBLIC_MP_TEST_PUBLIC_KEY : e.NEXT_PUBLIC_MP_PUBLIC_KEY,
          fingerprints[mode],
        )
      : "",
  } as const;
}
export function appUrl() {
  const host = process.env.VERCEL_URL;
  return new URL(
    (process.env.VERCEL_ENV === "preview" && host
      ? "https://" + host
      : process.env.APP_URL) || "http://localhost:3000",
  ).origin;
}
const providerCodes = new Set([
  "empty_required_header",
  "invalid_idempotency_key_length",
  "required_properties",
  "order_items_total_amount_mismatch",
  "property_value",
  "property_type",
  "json_syntax_error",
  "idempotency_key_already_used",
  "resource_locked",
  "internal_error",
  "unauthorized",
  "forbidden",
  "invalid_access_token",
  "invalid_credentials",
  "bad_request",
  "invalid_request",
  "invalid_parameters",
  "invalid_parameter",
  "invalid_payment_method",
  "invalid_payment_type",
  "invalid_expiration_time",
  "invalid_external_reference",
  "invalid_payer",
  "invalid_email",
  "invalid_config",
  "invalid_order",
  "invalid_order_type",
  "invalid_processing_mode",
  "invalid_capture_mode",
  "invalid_payment_method_type",
  "not_found",
]);
const providerFields = [
  "type",
  "processing_mode",
  "capture_mode",
  "total_amount",
  "external_reference",
  "expiration_time",
  "payer.email",
  "items",
  "unit_price",
  "quantity",
  "config.online",
  "success_url",
  "failure_url",
  "pending_url",
  "auto_return",
  "config.payment_method",
  "not_allowed_types",
  "not_allowed_ids",
  "payment_type_id",
];
// Only emit fixed, known codes and field names; never raw provider messages or payloads.
export function safeProviderError(body: unknown) {
  const codes = new Set<string>(),
    fields = new Set<string>();
  function visit(v: unknown, depth = 0) {
    if (depth > 5 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v.slice(0, 20)) visit(item, depth + 1);
      return;
    }
    for (const [key, value] of Object.entries(v).slice(0, 30)) {
      if (typeof value === "string") {
        if (["code", "error"].includes(key) && providerCodes.has(value))
          codes.add(value);
        if (
          [
            "message",
            "description",
            "path",
            "field",
            "property",
            "detail",
          ].includes(key)
        ) {
          for (const field of providerFields)
            if (value.includes(field)) fields.add(field);
        }
      } else if (
        ["errors", "cause", "causes", "details", "error", "detail"].includes(
          key,
        )
      )
        visit(value, depth + 1);
    }
  }
  visit(body);
  return { codes: [...codes], fields: [...fields] };
}
export class MercadoPagoError extends Error {
  constructor(
    readonly status: number,
    readonly operation: string,
    readonly diagnostics: ReturnType<typeof safeProviderError>,
  ) {
    super(`Mercado Pago HTTP ${status}`);
  }
}
export async function mpRequest(
  path: string,
  token: string,
  body?: unknown,
  idempotencyKey?: string,
) {
  const response = await fetch("https://api.mercadopago.com" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(idempotencyKey ? { "X-Idempotency-Key": idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    let body: unknown;
    try {
      body = await response.json();
    } catch {}
    const operation = path === "/v1/orders" ? "create_order" : "read_order";
    throw new MercadoPagoError(
      response.status,
      operation,
      safeProviderError(body),
    );
  }
  return response.json();
}
type Config = ReturnType<typeof configuration>;
type Input = Record<string, unknown>;
function field(v: unknown, re: RegExp) {
  if (typeof v !== "string" || !re.test(v) || !v.trim())
    throw new TypeError("invalid");
  return v.trim();
}
export function checkout(input: Input, c: Config) {
  const { method, email } = input,
    cents = parseAmount(input.amount);
  if (!c.ready || !validDonationMethod(method) || !validEmail(email) || !cents)
    throw new TypeError();
  const attempt = field(
    input.attempt,
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  );
  const key = sign(c.mode + attempt, c.signing);
  const ref = createOrderReference(cents, c.mode, c.signing, key.slice(0, 20));
  const total = (cents / 100).toFixed(2),
    payer: Input = { email };
  let payment_method: Input;
  if (method === "pix") {
    if (c.mode === "sandbox") {
      if (cents !== 5000) throw new TypeError();
      payer.first_name = "APRO";
    }
    payment_method = { id: "pix", type: "bank_transfer" };
  } else {
    payer.identification = {
      type: "CPF",
      number: field(input.cpf, /^\d{11}$/),
    };
    if (method === "boleto") {
      const name = /^[\p{L} .'-]{1,80}$/u;
      payer.first_name = field(input.first_name, name);
      payer.last_name = field(input.last_name, name);
      payer.address = {
        zip_code: field(input.zip_code, /^\d{8}$/),
        street_name: field(input.street_name, /^[^<>]{1,100}$/),
        street_number: field(input.street_number, /^\d{1,10}$/),
        neighborhood: field(input.neighborhood, /^[^<>]{1,80}$/),
        city: field(input.city, name),
        state: field(input.state, /^[A-Z]{2}$/),
      };
      payment_method = { id: "bolbradesco", type: "ticket" };
    } else {
      const { installments } = input;
      if (
        !c.publicKey ||
        typeof installments !== "number" ||
        !Number.isInteger(installments) ||
        installments < 1 ||
        installments > 36
      )
        throw new TypeError();
      payment_method = {
        type: "credit_card",
        id: field(input.brand, /^[a-z][a-z0-9_]{1,39}$/),
        token: field(input.token, /^[a-zA-Z0-9_-]{24,128}$/),
        installments,
        transaction_security: {
          validation: "on_fraud_risk",
          liability_shift: "preferred",
        },
      };
    }
  }
  return {
    key,
    body: {
      type: "online",
      processing_mode: "automatic",
      external_reference: ref,
      total_amount: total,
      payer,
      ...(method === "card" ? { capture_mode: "automatic_async" } : {}),
      transactions: { payments: [{ amount: total, payment_method }] },
    },
  };
}
function link(value: unknown, sandbox: boolean, ticket: boolean) {
  if (typeof value !== "string") return;
  const u = new URL(value);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    !/(^|\.)mercadopago\.com(\.br)?$/.test(u.hostname)
  )
    return;
  if (
    ticket &&
    (!/^\/(sandbox\/)?payments\/\d+\/ticket\/?$/.test(u.pathname) ||
      sandbox !== u.pathname.startsWith("/sandbox/"))
  )
    return;
  return u.href;
}
export async function readOrder(
  id: string,
  ref?: string,
  c = configuration(),
  expectedMethod?: unknown,
) {
  if (
    !c.ready ||
    typeof id !== "string" ||
    !orderIdMatches(id, c.mode) ||
    (ref !== undefined && verifyOrderReference(ref, c.signing)?.mode !== c.mode)
  )
    throw Error();
  const o = await mpRequest("/v1/orders/" + id, c.token);
  const state = classifyOrder(o, id, c.mode, c.signing, ref, c.application);
  const payments = o.transactions?.payments,
    p = payments?.[0],
    m = p?.payment_method;
  const method =
    m?.type === "bank_transfer" && m.id === "pix"
      ? "pix"
      : m?.type === "credit_card"
        ? "card"
        : m?.type === "ticket" && m.id === "bolbradesco"
          ? "boleto"
          : null;
  if (
    state === "unverified" ||
    String(o.user_id) !== c.seller ||
    (o.live_mode !== undefined && o.live_mode !== (c.mode === "production")) ||
    o.type !== "online" ||
    o.processing_mode !== "automatic" ||
    (o.country_code && o.country_code !== "BRA") ||
    !Array.isArray(payments) ||
    payments.length !== 1 ||
    !method ||
    (expectedMethod && expectedMethod !== method) ||
    parseAmount(p.amount) !== parseAmount(o.total_amount)
  )
    throw Error();
  const paid =
    p.status === "processed" &&
    p.status_detail === "accredited" &&
    (p.paid_amount === undefined ||
      parseAmount(p.paid_amount) === parseAmount(p.amount)) &&
    /^0(?:\.0{1,2})?$/.test(p.refunded_amount ?? "0");
  const status =
    o.status === "expired" || p.status === "expired"
      ? "expired"
      : state === "approved" && !paid
        ? "pending"
        : state;
  const pending =
    status === "pending" &&
    o.status === "action_required" &&
    p.status === "action_required";
  const ticket =
    pending && method !== "card"
      ? link(m.ticket_url, c.mode === "sandbox", true)
      : undefined;
  const pix =
    pending && method === "pix" && (c.mode === "production" || ticket);
  return {
    id,
    ref: o.external_reference as string,
    status,
    method,
    ticket,
    expires: p.date_of_expiration || p.due_date,
    qr: pix ? m.qr_code : undefined,
    image: pix ? m.qr_code_base64 : undefined,
    line:
      ticket && method === "boleto"
        ? m.digitable_line || m.barcode_content
        : undefined,
    challenge:
      pending && method === "card"
        ? link(m.transaction_security?.url || m.redirect_url, false, false)
        : undefined,
  };
}
export async function paymentStatus(id: string, ref: string) {
  return (await readOrder(id, ref)).status;
}
