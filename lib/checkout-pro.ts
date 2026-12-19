import { parseAmount, makeReference, verifyReference } from "./security.ts";
import { appUrl } from "./mercadopago.ts";

export function proConfiguration() {
  const e = process.env;
  const live = e.MP_ENVIRONMENT === "production";
  const mode = live ? "production" : "sandbox";

  const token = (
    live
      ? e.MP_PIX_LIVE_ACCESS_TOKEN
      : e.MP_PIX_TEST_ACCESS_TOKEN
  ) || "";

  const webhookSecret = (
    live
      ? e.MP_PIX_LIVE_WEBHOOK_SECRET
      : e.MP_PIX_TEST_WEBHOOK_SECRET
  ) || "";

  const signing = e.DONATION_SIGNING_SECRET || "";

  const seller = live ? "1405341823" : "3949505896";
  const application = live ? "6235363148537746" : "862323236990428";

  const tokenIdentity =
    /^(?:APP_USR|TEST)-(\d+)-\d+-[a-zA-Z0-9]+-(\d+)$/.exec(token);

  const identityValid =
    tokenIdentity?.[1] === application &&
    tokenIdentity?.[2] === seller;

  const allowed = live
    ? e.VERCEL_ENV === "production" &&
      e.ENABLE_REAL_DONATIONS === "true" &&
      e.PRODUCTION_READINESS_CONFIRMED === "true" &&
      Boolean(e.CAMPAIGN_LEGAL_RESPONSIBLE?.trim()) &&
      Boolean(e.CAMPAIGN_CONTACT?.trim()) &&
      Boolean(e.CAMPAIGN_LOCATION?.trim()) &&
      Boolean(e.UPSTASH_REDIS_REST_URL) &&
      Boolean(e.UPSTASH_REDIS_REST_TOKEN)
    : e.MP_ENVIRONMENT === "sandbox" &&
      e.ENABLE_REAL_DONATIONS === "false" &&
      e.PRODUCTION_READINESS_CONFIRMED === "false";

  const ready = Boolean(
    allowed &&
    identityValid &&
    e.MP_CHECKOUT_API === "checkout_pro" &&
    signing.length >= 32 &&
    webhookSecret.length >= 32 &&
    signing !== webhookSecret &&
    (live
      ? token !== e.MP_PIX_TEST_ACCESS_TOKEN
      : token !== e.MP_PIX_LIVE_ACCESS_TOKEN)
  );

  return {
    mode,
    ready,
    token,
    signing,
    webhookSecret,
    seller,
    application,
    publicKey: ""
  } as const;
}

export type ProConfig = ReturnType<typeof proConfiguration>;

export async function proRequest(
  path: string,
  token: string,
  payload?: unknown
) {
  if (
    path !== "/checkout/preferences" &&
    !/^\/v1\/payments\/\d{1,24}$/.test(path)
  ) {
    throw new Error("Invalid API path");
  }

  const response = await fetch(
    "https://api.mercadopago.com" + path,
    {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      ...(payload === undefined
        ? {}
        : { body: JSON.stringify(payload) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!response.ok) {
    throw new Error(`Mercado Pago HTTP ${response.status}`);
  }

  return response.json();
}

export function preferencePayload(
  amount: unknown,
  c: ProConfig
) {
  const cents = parseAmount(amount);

  if (!c.ready || cents === null) {
    throw new Error("Invalid donation");
  }

  const reference = makeReference(
    cents,
    c.mode,
    c.signing
  );

  const origin = appUrl();

  const resultUrl = (status: string) =>
    `${origin}/doacao/${status}?ref=${encodeURIComponent(reference)}`;

  return {
    items: [{
      id: "natal-solidario-2026",
      title: "Doação - Natal Solidário 2026",
      description: "Campanha familiar de solidariedade",
      quantity: 1,
      currency_id: "BRL",
      unit_price: cents / 100
    }],
    external_reference: reference,
    back_urls: {
      success: resultUrl("sucesso"),
      pending: resultUrl("pendente"),
      failure: resultUrl("falha")
    },
    auto_return: "approved",
    notification_url:
      `${origin}/api/mercadopago/webhook`,
    payment_methods: {
      installments: 1
    },
    statement_descriptor: "NATAL SOLIDARIO"
  };
}

export function safeCheckoutUrl(value: unknown) {
  if (typeof value !== "string") {
    throw new Error("Missing checkout URL");
  }

  const url = new URL(value);

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !/(^|\.)mercadopago\.com(\.br)?$/.test(url.hostname)
  ) {
    throw new Error("Invalid checkout URL");
  }

  return url.href;
}

export async function createPreference(
  amount: unknown,
  c = proConfiguration()
) {
  const payload = preferencePayload(amount, c);

  const preference = await proRequest(
    "/checkout/preferences",
    c.token,
    payload
  );

  if (
    typeof preference.id !== "string" ||
    !preference.id
  ) {
    throw new Error("Invalid preference");
  }

  return {
    id: preference.id,
    reference: payload.external_reference,
    url: safeCheckoutUrl(
      c.mode === "production"
        ? preference.init_point
        : preference.sandbox_init_point
    )
  };
}

export function classifyPayment(
  payment: Record<string, unknown>,
  id: string,
  c: ProConfig,
  expectedReference?: string
) {
  const reference = payment.external_reference;

  const verified = verifyReference(
    reference,
    c.signing
  );

  if (
    !verified ||
    verified.mode !== c.mode ||
    String(payment.id) !== id ||
    String(payment.collector_id) !== c.seller ||
    payment.currency_id !== "BRL" ||
    payment.live_mode !== (c.mode === "production") ||
    (expectedReference !== undefined &&
      reference !== expectedReference)
  ) {
    return "unverified";
  }

  const amount = payment.transaction_amount;

  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    Math.abs(amount * 100 - verified.cents) > 0.000001
  ) {
    return "unverified";
  }

  if (
    payment.status === "approved" &&
    payment.status_detail === "accredited" &&
    payment.transaction_amount_refunded === 0
  ) {
    return "approved";
  }

  if (
    ["pending", "in_process", "authorized"]
      .includes(String(payment.status))
  ) {
    return "pending";
  }

  if (
    ["rejected", "cancelled", "refunded", "charged_back"]
      .includes(String(payment.status))
  ) {
    return "failed";
  }

  return "unverified";
}

export async function readPayment(
  id: string,
  reference?: string,
  c = proConfiguration()
) {
  if (!c.ready || !/^\d{1,24}$/.test(id)) {
    throw new Error("Invalid payment");
  }

  if (
    reference !== undefined &&
    verifyReference(reference, c.signing)?.mode !== c.mode
  ) {
    throw new Error("Invalid reference");
  }

  const payment = await proRequest(
    "/v1/payments/" + id,
    c.token
  );

  return {
    id,
    status: classifyPayment(
      payment,
      id,
      c,
      reference
    )
  };
}
