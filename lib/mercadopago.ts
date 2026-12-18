import { verifyReference } from './security.ts';
import { classifyOrder, orderIdMatches } from './orders.ts';
export function configuration() {
  const mode=process.env.MP_ENVIRONMENT==='production'?'production':'sandbox';
  const api=process.env.MP_CHECKOUT_API==='orders'?'orders':'preferences';
  const token=mode==='production'?process.env.MP_PRODUCTION_ACCESS_TOKEN:api==='orders'?process.env.MP_ORDERS_TEST_ACCESS_TOKEN:process.env.MP_TEST_ACCESS_TOKEN;
  const application=api==='orders'?process.env.MP_ORDERS_APPLICATION_ID:undefined;
  const webhookSecret=api==='orders'&&mode==='sandbox'?process.env.MP_ORDERS_TEST_WEBHOOK_SECRET:process.env.MP_WEBHOOK_SECRET;
  const signing=process.env.DONATION_SIGNING_SECRET;
  const enabled=mode==='sandbox' || (process.env.ENABLE_REAL_DONATIONS==='true' && Boolean(process.env.CAMPAIGN_RESPONSIBLE?.trim() && process.env.CAMPAIGN_CONTACT?.trim() && process.env.MP_WEBHOOK_SECRET));
  const ready=Boolean(enabled && token?.startsWith(mode==='sandbox'&&api==='preferences'?'TEST-':'APP_USR-') && signing && signing.length>=32 && (api==='preferences'||Boolean(application)));
  return {mode,api,token,signing,ready,application,webhookSecret} as const;
}
export function appUrl() {
  return new URL(process.env.APP_URL || (process.env.VERCEL_URL?`https://${process.env.VERCEL_URL}`:'http://localhost:3000')).origin;
}
export async function mpRequest(path: string, token: string, body?: unknown, idempotencyKey?:string) {
  const response=await fetch('https://api.mercadopago.com'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...(idempotencyKey?{'X-Idempotency-Key':idempotencyKey}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error(`Mercado Pago HTTP ${response.status}`);
  return response.json();
}
export function checkoutUrl(value: unknown) {
  if(typeof value!=='string') throw new Error('Checkout ausente');
  const url=new URL(value);
  if(url.protocol!=='https:' || !['mercadopago.com.br','www.mercadopago.com.br','mercadopago.com','www.mercadopago.com','sandbox.mercadopago.com.br','sandbox.mercadopago.com'].includes(url.hostname)) throw new Error('URL inválida');
  return url.href;
}
export async function paymentStatus(id: string, expected?: string) {
  const config=configuration();
  if(!config.ready)return 'unverified';
  if(config.api==='orders'){
    if(!orderIdMatches(id,config.mode))return 'unverified';
    const order=await mpRequest('/v1/orders/'+id,config.token!);
    return classifyOrder(order,id,config.mode,config.signing!,expected,config.application);
  }
  if(!/^\d{1,24}$/.test(id))return 'unverified';
  const p=await mpRequest('/v1/payments/'+id,config.token!);
  const ref=verifyReference(p.external_reference,config.signing!);
  if(!ref || ref.mode!==config.mode || (expected && p.external_reference!==expected) || String(p.id)!==id || p.currency_id!=='BRL' || Math.round(Number(p.transaction_amount)*100)!==ref.cents || p.live_mode!==(config.mode==='production')) return 'unverified';
  if(p.status==='approved') return 'approved';
  if(['pending','in_process','authorized','in_mediation'].includes(p.status)) return 'pending';
  return 'failed';
}

export function paymentPreference(method: unknown) {
  // Mercado Pago mantém saldo em conta quando disponível; os demais tipos
  // são restringidos pela preferência do pagamento escolhida pelo doador.
  if(method==='pix') return {excluded_payment_types:['credit_card','debit_card','prepaid_card','ticket','atm','digital_currency'].map(id=>({id}))};
  if(method==='card') return {excluded_payment_types:['bank_transfer','debit_card','prepaid_card','ticket','atm','digital_currency'].map(id=>({id}))};
  return null;
}
