"use client";
import { useState, useEffect, useRef } from "react";
import Card from "./Card";
import type { readOrder } from "../lib/mercadopago";
type Receipt = Awaited<ReturnType<typeof readOrder>>;
const methods = {
  pix: "DOAR VIA PIX",
  card: "DOAR COM CARTÃO DE CRÉDITO",
  boleto: "DOAR COM BOLETO",
};
type Method = keyof typeof methods;
const fields = {
  first_name: "Nome",
  last_name: "Sobrenome",
  cpf: "CPF (11 dígitos)",
  zip_code: "CEP (8 dígitos)",
  street_name: "Rua",
  street_number: "Número",
  neighborhood: "Bairro",
  city: "Cidade",
  state: "UF (duas letras maiúsculas)",
};
async function request(payload: object): Promise<Receipt> {
  const r = await fetch("/api/donations/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function Result({ data, sandbox }: { data: Receipt; sandbox: boolean }) {
  const [receipt, update] = useState(data),
    [notice, set] = useState(""),
    [copy, copied] = useState("");
  const { id, ref, status, qr, image, ticket, line, challenge, expires } =
    receipt;
  const pending = status === "pending";
  useEffect(() => {
    if (!pending) return;
    let stop = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await request({ id, ref });
        if (!stop) {
          update(result);
          set("");
        }
      } catch {
        if (!stop)
          set("Consulta temporariamente indisponível. Não repita o pagamento.");
      }
      if (!stop) timer = setTimeout(poll, 12000);
    }
    timer = setTimeout(poll, 8000);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id, ref, pending]);
  const code = qr || line;
  const expired = expires && Date.parse(expires) <= Date.now();
  return (
    <div aria-live="polite">
      <h3>
        {status === "approved"
          ? sandbox
            ? "Teste aprovado"
            : "Doação confirmada. Muito obrigado!"
          : status === "failed"
            ? "Pagamento recusado ou cancelado"
            : status === "expired"
              ? "Cobrança expirada"
              : "Pagamento pendente"}
      </h3>
      {pending && (
        <>
          {expires && (
            <p>Vencimento em {new Date(expires).toLocaleString("pt-BR")}</p>
          )}
          {expired ? (
            <p>Prazo encerrado. Aguardando confirmação.</p>
          ) : (
            <>
              {image && (
                <img
                  width="220"
                  alt="QR Code Pix"
                  src={"data:image/png;base64," + image}
                />
              )}
              {code && (
                <>
                  <textarea
                    readOnly
                    aria-label="Código de pagamento"
                    value={code}
                  />
                  <button
                    className="donate-button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(code);
                        copied("Copiado!");
                      } catch {
                        copied("Selecione e copie o código acima.");
                      }
                    }}
                  >
                    {qr ? "Copiar código Pix" : "Copiar código do boleto"}
                  </button>
                  {copy}
                </>
              )}
              {ticket && (
                <a
                  className="donate-button"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={ticket}
                >
                  {receipt.method === "pix" ? "Abrir Pix" : "Abrir boleto"}
                </a>
              )}
              {challenge && (
                <a
                  className="donate-button"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={challenge}
                >
                  Autenticar com o banco
                </a>
              )}
              {!ticket && !code && !challenge && (
                <p>
                  Instruções ainda indisponíveis. Aguarde a atualização
                  automática.
                </p>
              )}
            </>
          )}
          <p>
            {notice ||
              "Consultando o Mercado Pago automaticamente. Mantenha esta página aberta."}
          </p>
        </>
      )}
      {!pending && <a href="/">Voltar à campanha</a>}
    </div>
  );
}
export default function DonationForm({
  ready,
  sandbox,
  publicKey,
}: {
  ready: boolean;
  sandbox: boolean;
  publicKey: string;
}) {
  const [selected, select] = useState("50"),
    [custom, edit] = useState(""),
    [email, address] = useState(""),
    [method, choose] = useState<Method>(),
    [receipt, show] = useState<Receipt>(),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const attempt = useRef(""),
    lock = useRef(false);
  const amount = selected === "custom" ? custom : selected,
    n = Number(amount.replace(",", "."));
  const valid =
    ready &&
    /^\d{1,5}([.,]\d{1,2})?$/.test(amount) &&
    n >= 10 &&
    n <= 10000 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  async function submit(kind: Method, extra: object = {}) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    warn("");
    attempt.current ||= crypto.randomUUID();
    try {
      show(
        await request({
          amount,
          email,
          method: kind,
          attempt: attempt.current,
          ...extra,
        }),
      );
    } catch (e) {
      warn(
        e instanceof Error && e.message === "400"
          ? "Verifique os dados informados."
          : e instanceof Error && e.message === "429"
            ? "Muitas tentativas. Aguarde um minuto."
            : "Não foi possível verificar a cobrança. Confira o Mercado Pago antes de tentar novamente.",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <section id="doar" className="donation-card" aria-busy={busy}>
      <div className="eyebrow text-[#9e332e]">CADA GESTO IMPORTA</div>
      <h2>Faça uma doação</h2>
      {sandbox && (
        <p className="notice">
          Homologação • Use apenas dados de teste. Não transfira dinheiro nem
          pague boletos.
        </p>
      )}
      {receipt ? (
        <Result data={receipt} sandbox={sandbox} />
      ) : (
        <>
          {!method ? (
            <>
              <p>Escolha quanto você deseja contribuir.</p>
              <div className="amounts">
                {["10", "20", "50", "100", "200", "custom"].map((a) => (
                  <button
                    disabled={busy}
                    key={a}
                    className={selected === a ? "selected" : ""}
                    aria-pressed={selected === a}
                    onClick={() => select(a)}
                  >
                    {a === "custom" ? "Outro valor" : "R$ " + a}
                  </button>
                ))}
              </div>
              {selected === "custom" && (
                <label className="custom">
                  Valor em reais
                  <input
                    disabled={busy}
                    inputMode="decimal"
                    value={custom}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
              )}
              <p className="minimum">Doação mínima de R$ 10,00.</p>
              <label className="custom">
                E-mail para o comprovante
                <input
                  disabled={busy}
                  type="email"
                  maxLength={128}
                  value={email}
                  onChange={(e) => address(e.target.value)}
                />
              </label>
              <h3 className="payment-title">Como você quer doar?</h3>
              <div className="payment-choice">
                {(Object.keys(methods) as Method[]).map((k) => (
                  <button
                    key={k}
                    className={"payment-button payment-" + k}
                    disabled={
                      !valid ||
                      busy ||
                      (k === "pix" && sandbox && n !== 50) ||
                      (k === "card" && !publicKey)
                    }
                    onClick={() => {
                      warn("");
                      if (k === "pix") void submit(k);
                      else choose(k);
                    }}
                  >
                    <span
                      className={"payment-symbol " + k + "-symbol"}
                      aria-hidden
                    >
                      <i />
                      {k === "pix" && (
                        <>
                          <i />
                          <i />
                          <i />
                        </>
                      )}
                    </span>
                    <span className="payment-copy">
                      <strong>{methods[k]}</strong>
                      <small>
                        {k === "pix"
                          ? sandbox
                            ? "Cenário de teste de R$ 50"
                            : "QR Code e Pix Copia e Cola"
                          : k === "card"
                            ? publicKey
                              ? "Campos seguros do Mercado Pago"
                              : "Chave pública indisponível"
                            : "Confirmação após compensação"}
                      </small>
                    </span>
                    <span aria-hidden>→</span>
                  </button>
                ))}
              </div>
              {!ready && (
                <p role="status" className="notice">
                  Pagamentos indisponíveis. Configuração incompleta.
                </p>
              )}
            </>
          ) : (
            <>
              <h3>
                {methods[method]} •{" "}
                {n.toLocaleString("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                })}
              </h3>
              {method === "card" ? (
                <Card
                  amount={n}
                  email={email}
                  publicKey={publicKey}
                  submit={(values) => submit("card", values)}
                />
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submit(
                      "boleto",
                      Object.fromEntries(new FormData(e.currentTarget)),
                    );
                  }}
                >
                  {Object.entries(fields).map(([name, label]) => (
                    <label key={name} className="custom">
                      {label}
                      <input
                        name={name}
                        required
                        maxLength={100}
                        pattern={
                          name === "cpf"
                            ? "[0-9]{11}"
                            : name === "zip_code"
                              ? "[0-9]{8}"
                              : name === "state"
                                ? "[A-Z]{2}"
                                : undefined
                        }
                      />
                    </label>
                  ))}
                  <button className="donate-button" disabled={busy}>
                    Emitir boleto
                  </button>
                </form>
              )}
              <button
                disabled={busy}
                onClick={() => {
                  choose(undefined);
                  warn("");
                }}
              >
                Voltar
              </button>
            </>
          )}
          {busy && <p role="status">Processando…</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </>
      )}
      <div className="trust">Pagamento processado pelo Mercado Pago</div>
    </section>
  );
}
