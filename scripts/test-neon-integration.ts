import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { limit, notification } from "../lib/limits.ts";
import { sign } from "../lib/security.ts";

async function main() {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error("DATABASE_URL ausente");
  }

  const sql = neon(url);

  const ctx = {
    mode: "sandbox" as const,
    signing: randomUUID()
  };

  const scope = "probe-" + randomUUID();
  const id = randomUUID();
  const request = randomUUID();
  const headers = new Headers();

  const eventKey =
    "ns:event:sandbox:" +
    sign(id + ":" + request, ctx.signing);

  try {
    console.log("=== CONEXAO POSTGRESQL ===");

    await sql`SELECT 1 AS connected`;

    console.log("NEON CONECTADO");

    const remaining = 60000 - (Date.now() % 60000);

    if (remaining < 15000) {
      console.log("Aguardando nova janela de teste...");
      await new Promise(resolve =>
        setTimeout(resolve, remaining + 500)
      );
    }

    console.log("=== TESTE DE CONCORRENCIA ===");

    const minute = Math.floor(Date.now() / 60000);

    const results = await Promise.all(
      Array.from({ length: 40 }, () =>
        limit(headers, ctx, scope)
      )
    );

    assert.equal(
      Math.floor(Date.now() / 60000),
      minute,
      "Janela de teste mudou; execute novamente"
    );

    const allowed = results.filter(x => x === 0).length;
    const blocked = results.filter(x => x === 429).length;
    const errors = results.filter(x => x === 503).length;

    console.table({ allowed, blocked, errors });

    assert.equal(allowed, 30);
    assert.equal(blocked, 10);
    assert.equal(errors, 0);

    console.log("CONCORRENCIA: APROVADA");

    console.log("=== TESTE DE DEDUPLICACAO ===");

    assert.equal(
      await notification(ctx, id, request),
      false
    );

    const marks = await Promise.all(
      Array.from({ length: 10 }, () =>
        notification(ctx, id, request, true)
      )
    );

    assert.equal(
      marks.filter(x => x === false).length,
      1
    );

    assert.equal(
      marks.filter(x => x === true).length,
      9
    );

    assert.equal(
      await notification(ctx, id, request),
      true
    );

    console.log("Registros aceitos: 1");
    console.log("Duplicidades bloqueadas: 9");
    console.log("DEDUPLICACAO: APROVADA");

  } finally {
    await sql`
      DELETE FROM natal_solidario.rate_limits
      WHERE bucket_key LIKE ${"ns:sandbox:" + scope + ":%"}
    `;

    await sql`
      DELETE FROM natal_solidario.webhook_events
      WHERE event_key = ${eventKey}
    `;

    console.log("Registros de diagnostico removidos");
  }

  console.log("NEON REAL: VALIDADO");
}

main().catch(error => {
  console.error(error.name + ": " + error.message);
  process.exitCode = 1;
});
