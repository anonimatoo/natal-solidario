// Only forward the fields needed from Card Payment Brick.
export type CardData = {
  token: string;
  payment_method_id: string;
  installments: number;
  payer: { identification: { type: string; number: string }; email: string };
};
export function cardFields(data: CardData) {
  if (!data.token || data.payer.identification.type !== "CPF") throw Error();
  return {
    brand: data.payment_method_id,
    installments: data.installments,
    token: data.token,
    cpf: data.payer.identification.number,
    email: data.payer.email,
  };
}
