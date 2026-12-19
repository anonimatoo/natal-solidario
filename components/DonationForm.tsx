"use client";

import { useState, useRef } from "react";

export default function DonationForm({
  ready,
  sandbox
}: {
  ready: boolean;
  sandbox: boolean;
  publicKey?: string;
}) {
  const [selected, select] = useState("50");
  const [custom, edit] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");

  const lock = useRef(false);

  const amount = selected === "custom"
    ? custom
    : selected;

  const value = Number(amount.replace(",", "."));

  const valid =
    ready &&
    /^\d{1,5}([.,]\d{1,2})?$/.test(amount) &&
    value >= 10 &&
    value <= 10000;

  async function donate() {
    if (!valid || lock.current) return;

    lock.current = true;
    wait(true);
    warn("");

    try {
      const response = await fetch(
        "/api/donations/checkout",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ amount }),
          signal: AbortSignal.timeout(25000)
        }
      );

      if (!response.ok) {
        throw Error(String(response.status));
      }

      const data = await response.json();
      const url = new URL(data.url);

      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        !/(^|\.)mercadopago\.com(\.br)?$/.test(url.hostname)
      ) {
        throw Error("Invalid redirect");
      }

      window.location.assign(url.href);

    } catch {
      warn(
        "Não foi possível abrir o pagamento. " +
        "Tente novamente em instantes."
      );

      lock.current = false;
      wait(false);
    }
  }

  return (
    <section
      id="doar"
      className="donation-card"
      aria-busy={busy}
    >
      <div className="eyebrow text-[#9e332e]">
        CADA GESTO IMPORTA
      </div>

      <h2>Faça uma doação</h2>

      <p>
        Sua solidariedade pode transformar
        o Natal de uma família.
      </p>

      {sandbox && (
        <p className="notice">
          Ambiente de homologação.
          Não realize pagamentos reais.
        </p>
      )}

      <div className="amounts">
        {["10", "20", "50", "100", "200", "custom"]
          .map((a) => (
            <button
              type="button"
              key={a}
              disabled={busy}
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
          Valor da doação
          <input
            inputMode="decimal"
            maxLength={8}
            placeholder="10,00"
            value={custom}
            disabled={busy}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      )}

      <p className="minimum">
        Doação mínima de R$ 10,00.
      </p>

      <button
        type="button"
        className="donate-button"
        disabled={!valid || busy}
        onClick={() => void donate()}
      >
        {busy
          ? "ABRINDO PAGAMENTO SEGURO..."
          : "♥ DOAR AGORA"}
      </button>

      <p className="trust">
        Pix • Cartão • Boleto
      </p>

      <p className="trust">
        Pagamento seguro pelo Mercado Pago.
        Você será redirecionado ao ambiente oficial.
      </p>

      {!sandbox && (
        <p className="trust">
          Recebedor no Mercado Pago: RadarLocal Pro.
          Conta utilizada para arrecadacao desta campanha.
        </p>
      )}

      {!ready && (
        <p className="notice" role="status">
          Doações temporariamente indisponíveis.
        </p>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
