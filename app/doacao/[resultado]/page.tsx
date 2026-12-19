import { headers } from "next/headers";
import { limit } from "@/lib/limits";
import Link from "next/link";
import { proConfiguration as configuration, readPayment } from "@/lib/checkout-pro";
export const dynamic = "force-dynamic";
export default async function Result({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const key = "payment_id";
  const id = typeof query[key] === "string" ? query[key] : "";
  const ref = typeof query.ref === "string" ? query.ref : "";
  let status = "unverified";
  if (id && ref && !(await limit(await headers(), configuration(), "result"))) {
    try {
      status = (await readPayment(id, ref)).status;
    } catch {}
  }
  const sandbox = configuration().mode === "sandbox";
  const messages: Record<string, [string, string]> = {
    expired: ["Pagamento expirado", "A cobrança venceu."],
    approved: [
      sandbox ? "Teste aprovado!" : "Muito obrigado pela solidariedade!",
      "O pagamento foi confirmado pelo Mercado Pago.",
    ],
    pending: ["Pagamento pendente", "Aguarde a confirmação do Mercado Pago."],
    failed: [
      "Pagamento não concluído",
      "Nenhuma doação foi confirmada nesta tentativa.",
    ],
    unverified: [
      "Aguardando verificação",
      "Não foi possível confirmar este pagamento. Consulte o comprovante ou o status no Mercado Pago antes de tentar novamente.",
    ],
  };
  const [heading, description] = messages[status] || messages.unverified;
  return (
    <main className="result-page">
      <section className="donation-card">
        <div className="eyebrow">
          NATAL SOLIDÁRIO {sandbox ? "• HOMOLOGAÇÃO" : ""}
        </div>
        <h1>{heading}</h1>
        <p>{description}</p>
        {sandbox && (
          <p className="notice">Ambiente de testes, sem arrecadação real.</p>
        )}
        <Link className="donate-button" href="/">
          Voltar à campanha →
        </Link>
      </section>
    </main>
  );
}
