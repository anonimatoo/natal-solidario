"use client";
import Script from "next/script";
import { useEffect, useState } from "react";
import { cardFields, type CardData } from "../lib/card";
type Brick = { unmount(): void };
declare global {
  interface Window {
    MercadoPago: new (
      key: string,
      options: { locale: string },
    ) => {
      bricks(): {
        create(name: string, id: string, options: unknown): Promise<Brick>;
      };
    };
  }
}
export default function Card({
  amount,
  email,
  publicKey,
  submit,
}: {
  amount: number;
  email: string;
  publicKey: string;
  submit: (values: object) => Promise<void>;
}) {
  const [loaded, load] = useState(false),
    [message, set] = useState("Carregando campos seguros…");
  useEffect(() => {
    if (!loaded) return;
    let disposed = false,
      brick: Brick | undefined;
    const onError = () =>
      set("Confira os dados ou tente carregar o cartão novamente.");
    async function mount() {
      const sdk = new window.MercadoPago(publicKey, { locale: "pt-BR" });
      const instance = await sdk.bricks().create("cardPayment", "secure-card", {
        initialization: { amount, payer: { email } },
        customization: {
          paymentMethods: {
            types: { included: ["credit_card"] },
          },
        },
        callbacks: {
          onReady: () => set(""),
          onError,
          onSubmit: async (data: CardData) => {
            if (disposed) throw Error();
            try {
              await submit(cardFields(data));
            } catch {
              set("Confira o CPF e os dados antes de continuar.");
              throw Error();
            }
          },
        },
      });
      if (disposed) instance.unmount();
      else brick = instance;
    }
    mount().catch(onError);
    return () => {
      disposed = true;
      brick?.unmount();
    };
  }, [loaded, amount, email, publicKey]);
  return (
    <>
      <Script
        src="https://sdk.mercadopago.com/js/v2"
        onReady={() => load(true)}
        onError={() => set("SDK indisponível.")}
      />
      <div id="secure-card" />
      <p role="status">{message}</p>
    </>
  );
}
