import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { configuration, checkout, readOrder } from "../lib/mercadopago.ts";
import { cardFields } from "../lib/card.ts";
import { webhook, donation } from "../lib/routes.ts";
import { sign } from "../lib/security.ts";
const token = (app: string, user: string) =>
  ["APP_USR", app, "010101", "a".repeat(32), user].join("-");
const env = {
  MP_PIX_TEST_ACCESS_TOKEN: token("931621678466487", "3949505896"),
  MP_ORDERS_TEST_APPLICATION_ID: "931621678466487",
  MP_PIX_TEST_WEBHOOK_SECRET: "w".repeat(40),
  DONATION_SIGNING_SECRET: "s".repeat(40),
  MP_CHECKOUT_API: "orders",
  MP_ENVIRONMENT: "sandbox",
  ENABLE_REAL_DONATIONS: "false",
  PRODUCTION_READINESS_CONFIRMED: "false",
  NEXT_PUBLIC_MP_TEST_PUBLIC_KEY: "TEST-demo",
  APP_URL: "http://localhost:3000",
};
Object.assign(process.env, env);
const c = { ...configuration(), publicKey: env.NEXT_PUBLIC_MP_TEST_PUBLIC_KEY };
const input = {
  amount: "50",
  email: "test@example.invalid",
  method: "pix",
  attempt: randomUUID(),
};
const id = "ORDTST" + "A".repeat(24);
const { body } = checkout(input, c);
const paid = { status: "processed", status_detail: "accredited" };
const payment = {
  ...body.transactions.payments[0],
  ...paid,
  paid_amount: "50.00",
};
const order = {
  ...body,
  id,
  user_id: "3949505896",
  currency: "BRL",
  integration_data: { application_id: "931621678466487" },
  ...paid,
  total_paid_amount: "50.00",
  transactions: { payments: [payment] },
};
const mock = (data: unknown) => {
  global.fetch = async () => Response.json(data);
};
test("Pix de teste usa APRO, valor fixo e chave estável", () => {
  assert.ok(c.ready);
  assert.equal(body.payer.first_name, "APRO");
  assert.throws(() => checkout({ ...input, amount: "20" }, c));
  assert.deepEqual(checkout(input, c), checkout(input, c));
  assert.notEqual(
    checkout(input, c).key,
    checkout({ ...input, attempt: randomUUID() }, c).key,
  );
});
test("tokenização simulada do Brick, CPF e parcelas sem PAN ou CVV", () => {
  const brick = {
    token: "t".repeat(32),
    installments: 3,
    payment_method_id: "visa",
    payer: {
      identification: { type: "CPF", number: "0".repeat(11) },
      email: input.email,
    },
    cvv: "excluded",
    cardNumber: "excluded",
  };
  const fields = cardFields(brick);
  assert.doesNotMatch(JSON.stringify(fields), /excluded/);
  assert.throws(() => cardFields({ ...brick, token: "" }));
  const card = { ...input, ...fields, method: "card" };
  assert.throws(() => checkout({ ...card, installments: 0 }, c));
  assert.throws(() => checkout(card, { ...c, publicKey: "" }));
  const m = checkout(card, c).body.transactions.payments[0].payment_method;
  assert.equal(m.type, "credit_card");
  assert.equal(m.installments, 3);
  assert.equal(m.id, "visa");
});
test("boleto exige endereço e CPF", () => {
  const boleto = { ...input, method: "boleto" };
  assert.throws(() => checkout(boleto, c));
  const result = checkout(
    {
      ...boleto,
      first_name: "Teste",
      last_name: "Exemplo",
      cpf: "0".repeat(11),
      street_name: "Rua",
      street_number: "1",
      neighborhood: "Centro",
      city: "Teste",
      zip_code: "0".repeat(8),
      state: "SP",
    },
    c,
  );
  assert.equal(
    result.body.transactions.payments[0].payment_method.id,
    "bolbradesco",
  );
});
for (const [label, patch] of Object.entries({
  recebedor: { user_id: "1" },
  aplicação: { integration_data: { application_id: "1" } },
  moeda: { currency: "USD" },
  valor: { total_amount: "51" },
  referência: { external_reference: "x" },
  duplicidade: { transactions: { payments: [payment, payment] } },
})) {
  test("bloqueia " + label, async () => {
    mock({ ...order, ...patch });
    await assert.rejects(readOrder(id));
  });
}
for (const [label, patch, status] of [
  ["integral", {}, "approved"],
  ["recusado", { status: "failed" }, "failed"],
  ["expirado", { status: "expired" }, "expired"],
  ["pendente", { status: "processing" }, "pending"],
  ["parcial", { total_paid_amount: "49.99" }, "pending"],
  [
    "estorno",
    { transactions: { payments: [{ ...payment, refunded_amount: "1.00" }] } },
    "pending",
  ],
] as const)
  test(label, async () => {
    mock({ ...order, ...patch });
    assert.equal((await readOrder(id)).status, status);
  });
test("webhook falso, adulterado e repetido sem escrita", async () => {
  const ts = String(Date.now()),
    sig =
      "ts=" +
      ts +
      ",v1=" +
      sign(
        "id:" + id.toLowerCase() + ";request-id:req;ts:" + ts + ";",
        c.webhookSecret,
      );
  const send = (signature: string, eventId = id) =>
    webhook(
      new Request("https://example.invalid/?data.id=" + id, {
        method: "POST",
        headers: { "x-signature": signature, "x-request-id": "req" },
        body: JSON.stringify({ type: "order", data: { id: eventId } }),
      }),
    );
  let count = 0;
  global.fetch = async (url, opts) => {
    assert.equal(opts?.method, "GET");
    assert.equal(url, "https://api.mercadopago.com/v1/orders/" + id);
    count++;
    return Response.json(order);
  };
  assert.equal((await send("")).status, 401);
  assert.equal((await send(sig + "a")).status, 401);
  assert.equal((await send(sig, "other")).status, 400);
  assert.equal(count, 0);
  for (let i = 0; i < 2; i++) assert.equal((await send(sig)).status, 200);
  assert.equal(count, 2);
});
test("credenciais ausentes, ambiente e identificação da aplicação", () => {
  const original = { ...process.env };
  try {
    for (const key of [
      "MP_PIX_TEST_ACCESS_TOKEN",
      "MP_PIX_TEST_WEBHOOK_SECRET",
      "DONATION_SIGNING_SECRET",
      "MP_ORDERS_TEST_APPLICATION_ID",
      "PRODUCTION_READINESS_CONFIRMED",
    ]) {
      process.env = { ...original };
      delete process.env[key];
      assert.equal(configuration().ready, false);
    }
    process.env = {
      ...original,
      NEXT_PUBLIC_MP_PUBLIC_KEY: "APP_USR-demo",
      NEXT_PUBLIC_MP_TEST_PUBLIC_KEY: "",
    };
    assert.equal(configuration().publicKey, "");
    process.env.MP_PIX_TEST_ACCESS_TOKEN = token(
      "931621678466487",
      "1405341823",
    );
    assert.equal(configuration().ready, false);
    Object.assign(process.env, {
      MP_ENVIRONMENT: "production",
      VERCEL_ENV: "preview",
      MP_PIX_LIVE_ACCESS_TOKEN: token("6235363148537746", "1405341823"),
      MP_PIX_LIVE_WEBHOOK_SECRET: "l".repeat(40),
      MP_ORDERS_APPLICATION_ID: "6235363148537746",
      CAMPAIGN_LEGAL_RESPONSIBLE: "test",
      CAMPAIGN_CONTACT: "test",
      CAMPAIGN_LOCATION: "test",
      ENABLE_REAL_DONATIONS: "true",
      PRODUCTION_READINESS_CONFIRMED: "true",
    });
    assert.equal(configuration().ready, false);
    process.env.VERCEL_ENV = "production";
    assert.ok(configuration().ready);
    const live = checkout({ ...input, amount: "20" }, configuration());
    assert.equal(live.body.total_amount, "20.00");
    assert.equal(live.body.payer.first_name, undefined);
  } finally {
    process.env = original;
  }
});
test("POST seguido de GET, ticket sandbox e falha de rede", async () => {
  const send = () =>
    donation(
      new Request(env.APP_URL, {
        method: "POST",
        headers: { origin: env.APP_URL, "content-type": "application/json" },
        body: JSON.stringify(input),
      }),
    );
  const ticket = "https://www.mercadopago.com.br/sandbox/payments/123/ticket";
  global.fetch = async (url, opts) => {
    if (opts?.method === "POST") {
      assert.equal(url, "https://api.mercadopago.com/v1/orders");
      assert.ok(new Headers(opts.headers).get("X-Idempotency-Key"));
      return Response.json({ id });
    }
    return Response.json({
      ...order,
      status: "action_required",
      transactions: {
        payments: [
          {
            ...payment,
            status: "action_required",
            payment_method: { ...payment.payment_method, ticket_url: ticket },
          },
        ],
      },
    });
  };
  assert.equal((await (await send()).json()).ticket, ticket);
  global.fetch = async () => {
    throw Error("offline");
  };
  assert.equal((await send()).status, 502);
});
test("boleto e 3DS exibem somente URLs oficiais na pendência", async () => {
  const response = async (payment_method: object) => {
    mock({
      ...order,
      status: "action_required",
      transactions: {
        payments: [{ ...payment, status: "action_required", payment_method }],
      },
    });
    return readOrder(id);
  };
  const ticket_url =
    "https://www.mercadopago.com.br/sandbox/payments/123/ticket";
  const boleto = {
    id: "bolbradesco",
    type: "ticket",
    ticket_url,
    digitable_line: "fixture",
  };
  assert.equal((await response(boleto)).line, "fixture");
  assert.equal(
    (
      await response({
        ...boleto,
        ticket_url: ticket_url.replace("/sandbox", ""),
      })
    ).ticket,
    undefined,
  );
  const card = { type: "credit_card", id: "visa" };
  assert.equal(
    (
      await response({
        ...card,
        transaction_security: {
          url: "https://www.mercadopago.com.br/challenge",
        },
      })
    ).challenge,
    "https://www.mercadopago.com.br/challenge",
  );
  assert.equal(
    (
      await response({
        ...card,
        redirect_url: "https://mercadopago.com.br.example.invalid/",
      })
    ).challenge,
    undefined,
  );
});
test("bloqueia origem externa, carga excessiva e rajada", async () => {
  const send = (origin: string, data: string) =>
    donation(
      new Request(env.APP_URL, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-vercel-forwarded-for": "test",
        },
        body: data,
      }),
    );
  assert.equal((await send("https://example.invalid", "{}")).status, 403);
  assert.equal((await send(env.APP_URL, "x".repeat(9000))).status, 400);
  let status = 0;
  for (let i = 0; i < 62; i++) status = (await send(env.APP_URL, "{}")).status;
  assert.equal(status, 429);
});
import { createHash } from "node:crypto";
import { boundPublicKey } from "../lib/mercadopago.ts";
import { limit, notification } from "../lib/limits.ts";
test("APP_USR em sandbox aceita a impressão esperada e rejeita troca de chave", () => {
  const key = "APP_USR-" + randomUUID(),
    other = "APP_USR-" + randomUUID();
  const pin = createHash("sha256").update(key).digest("hex");
  assert.equal(boundPublicKey(key, other, pin), key);
  assert.equal(boundPublicKey(key, key, pin), "");
  assert.equal(boundPublicKey(other, undefined, pin), "");
  assert.equal(boundPublicKey(undefined, other, pin), "");
});
test("sandbox recusa token de outra conta ou aplicação mesmo com ID configurado", () => {
  const original = { ...process.env };
  try {
    for (const [app, user] of [
      ["931621678466487", "9"],
      ["9", "3949505896"],
    ]) {
      process.env.MP_ORDERS_TEST_APPLICATION_ID = app;
      process.env.MP_PIX_TEST_ACCESS_TOKEN = token(app, user);
      assert.equal(configuration().ready, false);
    }
  } finally {
    process.env = original;
  }
});
test("Neon: limite compartilhado e deduplicacao sem IP em claro", async () => {
  const original = { ...process.env };
  const before = global.fetch;

  try {
    const headers = new Headers({
      "x-vercel-forwarded-for": "192.0.2.1"
    });

    const live = {
      ...c,
      mode: "production" as const
    };

    delete process.env.DATABASE_URL;

    assert.equal(await limit(headers, live), 503);

    process.env.DATABASE_URL =
      "postgresql://fixture:fixture@fixture.neon.tech/neondb?sslmode=require";

    let count = 29;
    const seen = new Set<string>();

    function response(
      name: string,
      type: number,
      rows: string[][]
    ) {
      return Response.json({
        command: "SELECT",
        rowCount: rows.length,
        rows,
        fields: [{
          name,
          dataTypeID: type,
          tableID: 0,
          columnID: 0,
          dataTypeSize: -1,
          dataTypeModifier: -1,
          format: "text"
        }]
      });
    }

    global.fetch = async (_, opts) => {
      const body = String(opts?.body);

      assert.doesNotMatch(body, /192[.]0[.]2[.]1/);

      const { query, params } = JSON.parse(body);

      const key = String(params[0]);

      if (query.includes("INSERT INTO natal_solidario.rate_limits")) {
        return response("hits", 20, [[String(++count)]]);
      }

      if (query.includes("INSERT INTO natal_solidario.webhook_events")) {
        if (seen.has(key)) {
          return response("event_key", 25, []);
        }

        seen.add(key);

        return response("event_key", 25, [[key]]);
      }

      if (query.includes("SELECT event_key")) {
        return response(
          "event_key",
          25,
          seen.has(key) ? [[key]] : []
        );
      }

      throw Error("Consulta inesperada");
    };

    assert.equal(await limit(headers, live), 0);
    assert.equal(await limit(headers, live), 429);

    assert.equal(
      await notification(c, id, "first"),
      false
    );

    assert.equal(
      await notification(c, id, "first", true),
      false
    );

    assert.equal(
      await notification(c, id, "first", true),
      true
    );

    assert.equal(
      await notification(c, id, "first"),
      true
    );

    assert.equal(
      await notification(c, id, "second"),
      false
    );

    global.fetch = async () => {
      throw Error("Database unavailable");
    };

    assert.equal(await limit(headers, c), 503);

  } finally {
    global.fetch = before;
    process.env = original;
  }
});

test("chave idempotente requer UUID v4 de tentativa", () => {
  for (const attempt of ["-".repeat(36), "a".repeat(36), ""]) {
    assert.throws(() => checkout({ ...input, attempt }, c));
  }
});
test("ordem marcada como real não passa em sandbox", async () => {
  mock({ ...order, live_mode: true });
  await assert.rejects(readOrder(id));
});
test("webhook aceita parâmetro oficial da Vercel sem dispensar HMAC e rejeita IDs ambíguos", async () => {
  const ts = String(Date.now());
  const signature =
    "ts=" +
    ts +
    ",v1=" +
    sign(
      "id:" + id.toLowerCase() + ";request-id:req;ts:" + ts + ";",
      c.webhookSecret,
    );
  let reads = 0;
  global.fetch = async () => {
    reads++;
    return Response.json(order);
  };
  const send = (sig: string, extra = "", live = false) =>
    webhook(
      new Request(
        "https://example.invalid/api/mercadopago/pix-webhook?x-vercel-protection-bypass=fixture&data.id=" +
          id +
          extra,
        {
          method: "POST",
          headers: { "x-signature": sig, "x-request-id": "req" },
          body: JSON.stringify({
            type: "order",
            data: { id },
            live_mode: live,
          }),
        },
      ),
    );
  assert.equal((await send("")).status, 401);
  assert.equal((await send(signature, "&data.id=" + id)).status, 401);
  assert.equal((await send(signature, "", true)).status, 400);
  assert.equal((await send(signature)).status, 200);
  assert.equal(reads, 1);
});
test("referência de produção é recusada antes de consultar em sandbox", async () => {
  let reads = 0;
  global.fetch = async () => {
    reads++;
    return Response.json(order);
  };
  const { createOrderReference } = await import("../lib/orders.ts");
  await assert.rejects(
    readOrder(id, createOrderReference(5000, "production", c.signing)),
  );
  assert.equal(reads, 0);
});
