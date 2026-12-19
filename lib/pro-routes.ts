import {
  proConfiguration,
  createPreference,
  readPayment
} from "./checkout-pro.ts";

import { appUrl } from "./mercadopago.ts";
import { parseAmount, verifyWebhook } from "./security.ts";
import { limit, notification } from "./limits.ts";

const options = {
  headers: { "Cache-Control": "private, no-store" }
};

async function body(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error("Missing body");

  const bytes: number[] = [];

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;

    if (bytes.length + value.length > 8192) {
      await reader.cancel();
      throw Error("Body too large");
    }

    bytes.push(...value);
  }

  return JSON.parse(
    new TextDecoder().decode(new Uint8Array(bytes))
  );
}

// Keep the configured callback origin unchanged; allow the official public
// campaign alias only in production. Never trust arbitrary Host headers.
export function isDonationOrigin(origin: string | null, mode: "sandbox" | "production") {
  return origin === appUrl() ||
    (mode === "production" && origin === "https://correntesolidaria.vercel.app");
}

export async function donation(req: Request) {
  const c = proConfiguration();

  if (!c.ready) {
    return Response.json(
      { error: "Doações temporariamente indisponíveis" },
      { ...options, status: 503 }
    );
  }

  if (
    !isDonationOrigin(req.headers.get("origin"), c.mode) ||
    !req.headers.get("content-type")
      ?.startsWith("application/json")
  ) {
    return new Response(null, { status: 403 });
  }

  const blocked = await limit(req.headers, c);

  if (blocked) {
    return new Response(null, { status: blocked });
  }

  let input;

  try {
    input = await body(req);

    if (
      !input ||
      typeof input !== "object" ||
      parseAmount(input.amount) === null
    ) throw Error();
  } catch {
    return Response.json(
      { error: "Valor inválido" },
      { ...options, status: 400 }
    );
  }

  try {
    const result = await createPreference(input.amount, c);

    return Response.json(
      { url: result.url },
      options
    );
  } catch {
    return Response.json(
      { error: "Checkout temporariamente indisponível" },
      { ...options, status: 502 }
    );
  }
}

export async function webhook(req: Request) {
  const c = proConfiguration();

  if (!c.ready) {
    return new Response(null, { status: 503 });
  }

  const params = new URL(req.url).searchParams;
  const ids = [
    ...params.getAll("data.id"),
    ...params.getAll("data_id")
  ];
  const id = ids.length === 1 ? ids[0] : "";
  const requestId = req.headers.get("x-request-id") || "";
  const signature = req.headers.get("x-signature") || "";

  if (
    !/^\d{1,24}$/.test(id) ||
    !verifyWebhook(
      id,
      requestId,
      signature,
      c.webhookSecret
    )
  ) {
    return new Response(null, { status: 401 });
  }

  try {
    const event = await body(req);

    if (
      event?.type !== "payment" ||
      String(event.data?.id) !== id ||
      (event.live_mode !== undefined &&
        event.live_mode !== (c.mode === "production")) ||
      (event.user_id !== undefined &&
        String(event.user_id) !== c.seller) ||
      (event.application_id !== undefined &&
        String(event.application_id) !== c.application)
    ) {
      return new Response(null, { status: 400 });
    }

    const blocked = await limit(
      req.headers,
      c,
      "webhook"
    );

    if (blocked) {
      return new Response(null, { status: blocked });
    }

    if (!(await notification(c, id, requestId))) {
      const result = await readPayment(id, undefined, c);

      if (result.status === "unverified") {
        return new Response(null, { status: 422 });
      }

      await notification(c, id, requestId, true);
    }

    return Response.json({ received: true }, options);

  } catch {
    return new Response(null, { status: 503 });
  }
}
