import test from "node:test";
import assert from "node:assert/strict";

import {
  proConfiguration,
  preferencePayload,
  safeCheckoutUrl,
  classifyPayment,
  createPreference,
  readPayment,
  type ProConfig
} from "../lib/checkout-pro.ts";

import {
  verifyReference,
  sign
} from "../lib/security.ts";

import {
  donation,
  webhook
} from "../lib/pro-routes.ts";

const config: ProConfig = {
  mode: "sandbox",
  ready: true,
  token: "TEST-SIMULATED",
  signing: "a".repeat(64),
  webhookSecret: "b".repeat(64),
  seller: "3949505896",
  application: "862323236990428",
  publicKey: ""
};

function payment() {
  const preference = preferencePayload("50", config);

  return {
    id: 123456789,
    collector_id: Number(config.seller),
    currency_id: "BRL",
    live_mode: false,
    external_reference: preference.external_reference,
    transaction_amount: 50,
    transaction_amount_refunded: 0,
    status: "approved",
    status_detail: "accredited"
  };
}

test("Pro: valores permitidos", () => {
  for (const amount of ["10", "20", "50", "100", "200", "10000"]) {
    const p = preferencePayload(amount, config);
    assert.equal(p.items[0].unit_price, Number(amount));
    assert.equal(p.items[0].currency_id, "BRL");
    assert.equal(p.items[0].quantity, 1);
  }
});

test("Pro: rejeita valores invalidos", () => {
  for (const amount of [
    "0", "-10", "9.99", "10000.01",
    "NaN", "Infinity", "10.999", "", null, 50
  ]) {
    assert.throws(() => preferencePayload(amount, config));
  }
});

test("Pro: aceita centavos brasileiros", () => {
  assert.equal(
    preferencePayload("25,90", config).items[0].unit_price,
    25.9
  );
});

test("Pro: referencia assinada", () => {
  const p = preferencePayload("50", config);
  const ref = verifyReference(
    p.external_reference,
    config.signing
  );

  assert.equal(ref?.cents, 5000);
  assert.equal(ref?.mode, "sandbox");
});

test("Pro: referencia diferente por tentativa", () => {
  assert.notEqual(
    preferencePayload("50", config).external_reference,
    preferencePayload("50", config).external_reference
  );
});

test("Pro: bloqueia configuracao indisponivel", () => {
  assert.throws(() =>
    preferencePayload("50", {
      ...config,
      ready: false
    })
  );
});

test("Pro: aceita redirecionamento oficial", () => {
  assert.equal(
    safeCheckoutUrl(
      "https://www.mercadopago.com.br/checkout/v1/redirect"
    ),
    "https://www.mercadopago.com.br/checkout/v1/redirect"
  );
});

test("Pro: rejeita redirecionamento malicioso", () => {
  for (const url of [
    "http://mercadopago.com.br",
    "https://mercadopago.com.br.example.org",
    "https://example.org",
    "https://mercadopago.com.br@example.org",
    "https://user@mercadopago.com.br",
    "https://mercadopago.com.br:8443",
    "javascript:alert(1)"
  ]) {
    assert.throws(() => safeCheckoutUrl(url));
  }
});

test("Pro: pagamento aprovado integral", () => {
  const p = payment();

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "approved"
  );
});

test("Pro: rejeita recebedor diferente", () => {
  const p = { ...payment(), collector_id: 999 };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "unverified"
  );
});

test("Pro: rejeita moeda diferente", () => {
  const p = { ...payment(), currency_id: "USD" };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "unverified"
  );
});

test("Pro: rejeita valor adulterado", () => {
  const p = { ...payment(), transaction_amount: 10 };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "unverified"
  );
});

test("Pro: rejeita ambiente diferente", () => {
  const p = { ...payment(), live_mode: true };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "unverified"
  );
});

test("Pro: rejeita referencia adulterada", () => {
  const p = payment();

  p.external_reference += "x";

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "unverified"
  );
});

test("Pro: rejeita identificador diferente", () => {
  assert.equal(
    classifyPayment(payment(), "999", config),
    "unverified"
  );
});

test("Pro: pagamento pendente", () => {
  const p = { ...payment(), status: "pending" };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "pending"
  );
});

test("Pro: pagamento recusado", () => {
  const p = { ...payment(), status: "rejected" };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "failed"
  );
});

test("Pro: pagamento estornado", () => {
  const p = {
    ...payment(),
    status: "refunded",
    transaction_amount_refunded: 50
  };

  assert.equal(
    classifyPayment(p, String(p.id), config),
    "failed"
  );
});

test("Pro: estorno parcial nao confirma doacao integral", () => {
  const p = {
    ...payment(),
    transaction_amount_refunded: 10
  };

  assert.notEqual(
    classifyPayment(p, String(p.id), config),
    "approved"
  );
});

test("Pro: cria preferencia pela API simulada", async (t) => {
  t.mock.method(globalThis, "fetch", async (
    input: unknown,
    init?: RequestInit
  ) => {
    assert.equal(
      String(input),
      "https://api.mercadopago.com/checkout/preferences"
    );

    assert.equal(init?.method, "POST");

    const body = JSON.parse(String(init?.body));

    assert.equal(body.items[0].unit_price, 50);
    assert.equal(body.items[0].currency_id, "BRL");

    return Response.json({
      id: "preference-test",
      sandbox_init_point:
        "https://sandbox.mercadopago.com.br/checkout/v1/redirect",
      init_point:
        "https://www.mercadopago.com.br/checkout/v1/redirect"
    });
  });

  const result = await createPreference("50", config);

  assert.equal(result.id, "preference-test");
  assert.ok(result.url.includes("sandbox.mercadopago"));
});

test("Pro: consulta pagamento pela API simulada", async (t) => {
  const p = payment();

  t.mock.method(globalThis, "fetch", async (
    input: unknown,
    init?: RequestInit
  ) => {
    assert.equal(
      String(input),
      "https://api.mercadopago.com/v1/payments/" + p.id
    );

    assert.equal(init?.method, "GET");

    return Response.json(p);
  });

  const result = await readPayment(
    String(p.id),
    p.external_reference,
    config
  );

  assert.equal(result.status, "approved");
});

test("Pro: falha da API nao confirma pagamento", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 500 })
  );

  await assert.rejects(
    () => createPreference("50", config)
  );
});

test("Pro: rotas bloqueiam origem externa e webhook falso", async (t) => {
  const env = {
    MP_ENVIRONMENT: "sandbox",
    MP_CHECKOUT_API: "checkout_pro",
    ENABLE_REAL_DONATIONS: "false",
    PRODUCTION_READINESS_CONFIRMED: "false",
    MP_PIX_TEST_ACCESS_TOKEN:
      "APP_USR-862323236990428-123456-abcdef-3949505896",
    MP_PIX_TEST_WEBHOOK_SECRET: config.webhookSecret,
    DONATION_SIGNING_SECRET: config.signing,
    APP_URL: "https://example.org"
  };

  const previous = { ...process.env };

  try {
    Object.assign(process.env, env);

    delete process.env.VERCEL_ENV;
    delete process.env.DATABASE_URL;

    delete process.env.MP_PIX_LIVE_ACCESS_TOKEN;

    assert.equal(proConfiguration().ready, true);

    const invalidOrigin = await donation(
      new Request("https://example.org/api/donations/checkout", {
        method: "POST",
        headers: {
          origin: "https://attacker.example",
          "content-type": "application/json"
        },
        body: JSON.stringify({ amount: "50" })
      })
    );

    assert.equal(invalidOrigin.status, 403);

    const invalidWebhook = await webhook(
      new Request(
        "https://example.org/api/mercadopago/webhook?data.id=123",
        {
          method: "POST",
          headers: {
            "x-request-id": "test",
            "x-signature": "invalid"
          },
          body: "{}"
        }
      )
    );

    assert.equal(invalidWebhook.status, 401);

    const ts = String(Math.floor(Date.now() / 1000));
    const requestId = "test-signed";

    const signature = sign(
      `id:123;request-id:${requestId};ts:${ts};`,
      config.webhookSecret
    );

    const p = { ...payment(), id: 123 };

    t.mock.method(globalThis, "fetch", async () =>
      Response.json(p)
    );

    const validWebhook = await webhook(
      new Request(
        "https://example.org/api/mercadopago/webhook?data.id=123",
        {
          method: "POST",
          headers: {
            "x-request-id": requestId,
            "x-signature": `ts=${ts},v1=${signature}`
          },
          body: JSON.stringify({
            type: "payment",
            live_mode: false,
            data: { id: "123" }
          })
        }
      )
    );

    assert.equal(validWebhook.status, 200);

    async function signedEvent(query: string) {
      return webhook(
        new Request(
          "https://example.org/api/mercadopago/webhook?" + query,
          {
            method: "POST",
            headers: {
              "x-request-id": requestId,
              "x-signature": `ts=${ts},v1=${signature}`
            },
            body: JSON.stringify({
              type: "payment",
              live_mode: false,
              data: { id: "123" }
            })
          }
        )
      );
    }

    assert.equal(
      (await signedEvent("data_id=123")).status,
      200
    );

    assert.equal(
      (await signedEvent("data.id=123&data_id=123")).status,
      401
    );

    assert.equal(
      (await signedEvent("data.id=123&data.id=456")).status,
      401
    );

    assert.equal(
      (await signedEvent("data_id=456")).status,
      401
    );


  } finally {
    for (const key of Object.keys(process.env)) {
      if (!(key in previous)) delete process.env[key];
    }

    Object.assign(process.env, previous);
  }
});
