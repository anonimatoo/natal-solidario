import {
  appUrl,
  checkout,
  configuration,
  readOrder,
  mpRequest,
} from "./mercadopago.ts";
import { verifyWebhook } from "./security.ts";
import { orderIdMatches } from "./orders.ts";
import { limit, notification } from "./limits.ts";
async function body(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  const bytes = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (bytes.length + value.length > 8192) {
      await reader.cancel();
      throw Error();
    }
    bytes.push(...value);
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)));
}
export async function donation(req: Request) {
  const c = configuration();
  if (!c.ready) return new Response(null, { status: 503 });
  if (
    req.headers.get("origin") !== appUrl() ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const status = await limit(req.headers, c);
  if (status) return new Response(null, { status });
  let data;
  try {
    data = await body(req);
    if (!data || typeof data !== "object") throw Error();
  } catch {
    return new Response(null, { status: 400 });
  }
  const options = { headers: { "Cache-Control": "private, no-store" } };
  try {
    if (data.id) {
      if (typeof data.ref !== "string" || typeof data.id !== "string")
        return new Response(null, { status: 400 });
      return Response.json(await readOrder(data.id, data.ref, c), options);
    }
    let order;
    try {
      order = checkout(data, c);
    } catch {
      return new Response(null, { status: 400 });
    }
    const result = await mpRequest(
      "/v1/orders",
      c.token,
      order.body,
      order.key,
    );
    return Response.json(
      await readOrder(result.id, order.body.external_reference, c, data.method),
      options,
    );
  } catch {
    return new Response(null, { status: 502 });
  }
}
export async function webhook(req: Request) {
  const c = configuration(),
    ids = new URL(req.url).searchParams.getAll("data.id"),
    id = ids.length === 1 ? ids[0] : "";
  if (!c.ready) return new Response(null, { status: 503 });
  if (
    !orderIdMatches(id, c.mode) ||
    !verifyWebhook(
      id,
      req.headers.get("x-request-id") || "",
      req.headers.get("x-signature") || "",
      c.webhookSecret,
    )
  )
    return new Response(null, { status: 401 });
  try {
    const b = await body(req);
    if (
      b?.type !== "order" ||
      b.data?.id !== id ||
      (b.live_mode !== undefined &&
        b.live_mode !== (c.mode === "production")) ||
      (b.user_id !== undefined && String(b.user_id) !== c.seller) ||
      (b.application_id !== undefined &&
        String(b.application_id) !== c.application)
    )
      throw Error();
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    // Read-only reconciliation. Duplicate notifications never credit a balance.
    const requestId = req.headers.get("x-request-id")!;
    const status = await limit(req.headers, c, "webhook");
    if (status) return new Response(null, { status });
    if (!(await notification(c, id, requestId))) {
      await readOrder(id, undefined, c);
      await notification(c, id, requestId, true);
    }
    return Response.json({ received: true });
  } catch {
    return new Response(null, { status: 503 });
  }
}
