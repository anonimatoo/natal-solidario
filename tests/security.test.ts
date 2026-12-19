import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAmount,
  makeReference,
  verifyReference,
  sign,
  verifyWebhook,
} from "../lib/security.ts";
import {
  configuration,
  safeProviderError,
  mpRequest,
  MercadoPagoError,
} from "../lib/mercadopago.ts";
test("valores válidos em reais", () => {
  assert.equal(parseAmount("10"), 1000);
  assert.equal(parseAmount("25,99"), 2599);
  assert.equal(parseAmount("10000"), 1000000);
});
test("rejeita valores inválidos e menores que mínimo", () => {
  for (const x of [
    "9.99",
    "0",
    "-10",
    "10e2",
    "1.234",
    "Infinity",
    "10001",
    10,
    null,
  ])
    assert.equal(parseAmount(x), null);
});
test("referência assinada não permite alterar valor", () => {
  const k = "secret".repeat(8),
    r = makeReference(2500, "sandbox", k);
  assert.deepEqual(verifyReference(r, k), { mode: "sandbox", cents: 2500 });
  assert.equal(verifyReference(r.replace(".2500.", ".1000."), k), null);
  assert.equal(verifyReference(r, k + "x"), null);
});
test("webhook exige assinatura e timestamp recentes", () => {
  const k = "secret",
    now = Date.now(),
    ts = String(Math.floor(now / 1000)),
    sig = "ts=" + ts + ",v1=" + sign("id:123;request-id:req;ts:" + ts + ";", k);
  assert.equal(verifyWebhook("123", "req", sig, k, now), true);
  assert.equal(verifyWebhook("124", "req", sig, k, now), false);
  assert.equal(verifyWebhook("123", "req", sig, k, now + 700000), false);
});
test("produção bloqueada sem autorização e responsável", () => {
  const vars = { ...process.env };
  try {
    process.env.MP_ENVIRONMENT = "production";
    process.env.MP_PRODUCTION_ACCESS_TOKEN = "APP_USR-example";
    process.env.DONATION_SIGNING_SECRET = "x".repeat(32);
    process.env.ENABLE_REAL_DONATIONS = "false";
    assert.equal(configuration().ready, false);
  } finally {
    process.env = vars;
  }
});
import {
  createOrderReference,
  verifyOrderReference,
  classifyOrder,
  applicationIdFromAccessToken,
  orderApplicationId,
} from "../lib/orders.ts";
test("Orders: referência curta, assinada e sem caracteres inválidos", () => {
  const key = "x".repeat(32);
  const ref = createOrderReference(1000, "sandbox", key);
  assert.ok(ref.length <= 64);
  assert.match(ref, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(verifyOrderReference(ref, key), {
    mode: "sandbox",
    cents: 1000,
  });
  assert.equal(
    verifyOrderReference(ref.replace("_1000_", "_9000_"), key),
    null,
  );
});
test("Orders: só confirma saldo integral da aplicação e ambiente corretos", () => {
  const secret = "z".repeat(32),
    ref = createOrderReference(1000, "sandbox", secret),
    id = "ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9";
  const p = {
    id,
    external_reference: ref,
    currency: "BRL",
    status: "processed",
    status_detail: "accredited",
    total_amount: "10.00",
    total_paid_amount: "10.00",
    integration_data: { application_id: "123" },
  };
  assert.equal(classifyOrder(p, id, "sandbox", secret, ref, "123"), "approved");
  assert.equal(
    classifyOrder(
      { ...p, total_paid_amount: "9.00" },
      id,
      "sandbox",
      secret,
      ref,
      "123",
    ),
    "pending",
  );
  assert.equal(
    classifyOrder(p, id, "production", secret, ref, "123"),
    "unverified",
  );
  assert.equal(
    classifyOrder(p, id, "sandbox", secret, ref, "other"),
    "unverified",
  );
});
test("diagnóstico não registra e-mail, token, valores ou mensagem original", () => {
  const d = safeProviderError({
    errors: [
      {
        code: "property_value",
        message:
          "invalid config.payment_method.not_allowed_types: buyer@example.com APP_USR-fake-secret",
      },
      { code: "APP_USR-fake-secret", message: "secret raw value" },
    ],
  });
  assert.deepEqual(d.codes, ["property_value"]);
  assert.ok(d.fields.includes("not_allowed_types"));
  assert.doesNotMatch(JSON.stringify(d), /buyer@|APP_USR|secret raw/);
});
test("HTTP 400 é diagnóstico estruturado sem segredo", async () => {
  const old = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          errors: [
            { code: "required_properties", message: "payer.email missing" },
          ],
        }),
        { status: 400 },
      );
    await assert.rejects(
      mpRequest("/v1/orders", "fake-token", {}),
      (e) =>
        e instanceof MercadoPagoError &&
        e.status === 400 &&
        e.operation === "create_order" &&
        e.diagnostics.codes.includes("required_properties") &&
        !JSON.stringify(e).includes("fake-token"),
    );
  } finally {
    globalThis.fetch = old;
  }
});
test("sandbox não aceita token igual ao de produção", () => {
  const vars = { ...process.env };
  try {
    Object.assign(process.env, {
      MP_ENVIRONMENT: "sandbox",
      MP_CHECKOUT_API: "orders",
      MP_ORDERS_TEST_ACCESS_TOKEN: "APP_USR-example",
      MP_PRODUCTION_ACCESS_TOKEN: "APP_USR-example",
      MP_ORDERS_APPLICATION_ID: "123",
      DONATION_SIGNING_SECRET: "x".repeat(32),
      ENABLE_REAL_DONATIONS: "false",
    });
    assert.equal(configuration().ready, false);
  } finally {
    process.env = vars;
  }
});
test("ID de aplicação: rejeita formatos ambíguos e números sem precisão segura", () => {
  assert.equal(
    applicationIdFromAccessToken(
      "APP_USR-1234567890123456-010101-" + "a".repeat(32) + "-42",
    ),
    "1234567890123456",
  );
  assert.equal(applicationIdFromAccessToken("APP_USR-123-fake"), undefined);
  assert.equal(
    orderApplicationId({ integration_data: { application_id: 123 } }),
    "123",
  );
  assert.equal(
    orderApplicationId({
      integration_data: { application_id: 99999999999999999 },
    }),
    undefined,
  );
  assert.equal(
    orderApplicationId({
      integration_data: { application_id: "private-secret" },
    }),
    undefined,
  );
});
