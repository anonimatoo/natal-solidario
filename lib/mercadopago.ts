import {randomUUID} from 'node:crypto';
import { verifyReference,parseAmount } from './security.ts';
import { classifyOrder, orderIdMatches, createOrderBody,createOrderReference,applicationIdFromAccessToken,validApplicationId,orderApplicationId,sellerIdFromAccessToken,type DonationMethod } from './orders.ts';
export function configuration() {
  const mode=process.env.MP_ENVIRONMENT==='production'?'production':'sandbox';
  const api=process.env.MP_CHECKOUT_API==='orders'?'orders':'preferences';
  // Production uses a new secret namespace, never the legacy exposed tokens.
  const token=mode==='production'?process.env.MP_ORDERS_LIVE_ACCESS_TOKEN:api==='orders'?process.env.MP_ORDERS_TEST_ACCESS_TOKEN:process.env.MP_TEST_ACCESS_TOKEN;
  // The seller test app can have a different Client ID from the parent
  // production app shown in the dashboard. Resolve it from the dedicated test
  // credential, or an explicitly configured ID for a future token format.
  const tokenApplication=applicationIdFromAccessToken(token);
  const explicitTestApplication=validApplicationId(process.env.MP_ORDERS_TEST_APPLICATION_ID);
  const application=api!=='orders'?undefined:mode==='sandbox'?
    (explicitTestApplication||tokenApplication):validApplicationId(process.env.MP_ORDERS_APPLICATION_ID);
  const consistentTestApp=mode!=='sandbox'||api!=='orders'||(
    (!process.env.MP_ORDERS_TEST_APPLICATION_ID||Boolean(explicitTestApplication))&&
    (!explicitTestApplication||!tokenApplication||explicitTestApplication===tokenApplication)
  );
  const webhookSecret=mode==='production'?process.env.MP_ORDERS_LIVE_WEBHOOK_SECRET:api==='orders'?process.env.MP_ORDERS_TEST_WEBHOOK_SECRET:process.env.MP_WEBHOOK_SECRET;
  const signing=process.env.DONATION_SIGNING_SECRET;
  const pixToken=process.env.MP_PIX_LIVE_ACCESS_TOKEN,pixSecret=process.env.MP_PIX_LIVE_WEBHOOK_SECRET;
  const legacyTokens=[process.env.MP_PRODUCTION_ACCESS_TOKEN,process.env.MP_ORDERS_TEST_ACCESS_TOKEN,process.env.MP_TEST_ACCESS_TOKEN,process.env.MP_PIX_TEST_ACCESS_TOKEN].filter(Boolean);
  // Orders webhooks are configured per application. The newly rotated signature
  // can be the same for test and live within that app, but never across apps
  // or equal to the retired legacy production signature.
  const legacySecret=process.env.MP_WEBHOOK_SECRET;
  const seller=sellerIdFromAccessToken(token);
  const liveReady=Boolean(api==='orders'&&process.env.ENABLE_REAL_DONATIONS==='true'&&process.env.PRODUCTION_READINESS_CONFIRMED==='true'&&
    process.env.CAMPAIGN_LEGAL_RESPONSIBLE?.trim()&&process.env.CAMPAIGN_LOCATION?.trim()&&process.env.CAMPAIGN_CONTACT?.trim()&&
    token&&pixToken&&token!==pixToken&&!legacyTokens.includes(token)&&!legacyTokens.includes(pixToken)&&
    webhookSecret&&pixSecret&&webhookSecret.length>=32&&pixSecret.length>=32&&webhookSecret!==pixSecret&&webhookSecret!==legacySecret&&pixSecret!==legacySecret&&
    webhookSecret!==process.env.MP_PIX_TEST_WEBHOOK_SECRET&&pixSecret!==process.env.MP_ORDERS_TEST_WEBHOOK_SECRET&&
    tokenApplication&&tokenApplication===application&&applicationIdFromAccessToken(pixToken)&&applicationIdFromAccessToken(pixToken)!==application&&
    seller&&sellerIdFromAccessToken(pixToken)===seller);
  const enabled=mode==='sandbox'||liveReady;
  const ready=Boolean(enabled && consistentTestApp && !(mode==='sandbox'&&token&&(token===process.env.MP_PRODUCTION_ACCESS_TOKEN||token===process.env.MP_ORDERS_LIVE_ACCESS_TOKEN||token===process.env.MP_PIX_LIVE_ACCESS_TOKEN)) && token?.startsWith(mode==='sandbox'&&api==='preferences'?'TEST-':'APP_USR-') && signing && signing.length>=32 && (api==='preferences'||Boolean(application)));
  return {mode,api,token,signing,ready,application,webhookSecret} as const;
}
export function appUrl() {
  return new URL(process.env.APP_URL || (process.env.VERCEL_URL?`https://${process.env.VERCEL_URL}`:'http://localhost:3000')).origin;
}
const providerCodes=new Set(['empty_required_header','invalid_idempotency_key_length','required_properties','order_items_total_amount_mismatch','property_value','property_type','json_syntax_error','idempotency_key_already_used','resource_locked','internal_error','unauthorized','forbidden','invalid_access_token','invalid_credentials','bad_request','invalid_request','invalid_parameters','invalid_parameter','invalid_payment_method','invalid_payment_type','invalid_expiration_time','invalid_external_reference','invalid_payer','invalid_email','invalid_config','invalid_order','invalid_order_type','invalid_processing_mode','invalid_capture_mode','invalid_payment_method_type','not_found']);
const providerFields=['type','processing_mode','capture_mode','total_amount','external_reference','expiration_time','payer.email','items','unit_price','quantity','config.online','success_url','failure_url','pending_url','auto_return','config.payment_method','not_allowed_types','not_allowed_ids','payment_type_id'];
// Only emit fixed, known codes and field names; never raw provider messages or payloads.
export function safeProviderError(body:unknown){
 const codes=new Set<string>(),fields=new Set<string>();
 function visit(v:unknown,depth=0){
  if(depth>5||!v||typeof v!=='object')return;
  if(Array.isArray(v)){for(const item of v.slice(0,20))visit(item,depth+1);return;}
  for(const [key,value] of Object.entries(v).slice(0,30)){
   if(typeof value==='string'){
    if(['code','error'].includes(key)&&providerCodes.has(value))codes.add(value);
    if(['message','description','path','field','property','detail'].includes(key)){
     for(const field of providerFields)if(value.includes(field))fields.add(field);
    }
   }else if(['errors','cause','causes','details','error','detail'].includes(key))visit(value,depth+1);
  }
 }
 visit(body);
 return {codes:[...codes],fields:[...fields]};
}
export class MercadoPagoError extends Error {
 constructor(readonly status:number,readonly operation:string,readonly diagnostics:ReturnType<typeof safeProviderError>){super(`Mercado Pago HTTP ${status}`)}
}
export async function mpRequest(path: string, token: string, body?: unknown, idempotencyKey?:string) {
  const response=await fetch('https://api.mercadopago.com'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Accept:'application/json',...(idempotencyKey?{'X-Idempotency-Key':idempotencyKey}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok){
    let body:unknown;
    try{body=await response.json()}catch{}
    const operation=path==='/v1/orders'?'create_order':path==='/v1/payment_methods'?'payment_methods':path==='/checkout/preferences'?'create_preference':'read_payment';
    throw new MercadoPagoError(response.status,operation,safeProviderError(body));
  }
  return response.json();
}
// The hosted Checkout Pro sandbox can show payment methods that are not
// reported by /v1/payment_methods for its test seller. Do not gate sandbox
// order creation on that list. Production keeps its strict restrictions.
export class OrderApplicationMismatch extends Error{
 constructor(readonly expectedApplication:string|undefined,readonly returnedApplication:string|undefined){
  super('order_application_mismatch');
 }
}
export async function createOrdersCheckout(cents:number,method:DonationMethod,email:string,base:string,config:ReturnType<typeof configuration>){
  if(!config.ready||config.api!=='orders')throw new Error('checkout_not_ready');
  const ref=createOrderReference(cents,config.mode,config.signing!);
  const methods=config.mode==='production'&&method!=='other'?await mpRequest('/v1/payment_methods',config.token!):undefined;
  const order=await mpRequest('/v1/orders',config.token!,createOrderBody(cents,method,email,ref,base,methods),randomUUID());
  if(typeof order.id!=='string'||!orderIdMatches(order.id,config.mode))throw new Error('order_environment_mismatch');
  if(config.mode==='production'&&order.user_id!==undefined&&String(order.user_id)!==sellerIdFromAccessToken(config.token))throw new Error('order_seller_mismatch');
  if(order.currency!=='BRL')throw new Error('order_currency_mismatch');
  if(order.external_reference!==ref)throw new Error('order_reference_mismatch');
  if(parseAmount(order.total_amount)!==cents)throw new Error('order_amount_mismatch');
  let returnedApplication=orderApplicationId(order);
  // Some create responses may omit integration metadata. Retrieve the same
  // existing order once, with the same credential, before rejecting it.
  if(!returnedApplication||(config.mode==='production'&&order.user_id===undefined)){
    const stored=await mpRequest('/v1/orders/'+order.id,config.token!);
    if(stored.id!==order.id||stored.currency!=='BRL'||stored.external_reference!==ref||parseAmount(stored.total_amount)!==cents)throw new Error('order_reference_mismatch');
    if(config.mode==='production'&&String(stored.user_id)!==sellerIdFromAccessToken(config.token))throw new Error('order_seller_mismatch');
    returnedApplication=orderApplicationId(stored);
  }
  if(!config.application||returnedApplication!==config.application)throw new OrderApplicationMismatch(config.application,returnedApplication);
  const url=checkoutUrl(order.checkout_url);
  if(new URL(url).searchParams.get('order_id')!==order.id)throw new Error('URL inválida');
  return url;
}
export function checkoutUrl(value: unknown) {
  if(typeof value!=='string') throw new Error('Checkout ausente');
  const url=new URL(value);
  if(url.protocol!=='https:' || url.username || url.password || url.port || !['mercadopago.com.br','www.mercadopago.com.br','mercadopago.com','www.mercadopago.com','sandbox.mercadopago.com.br','sandbox.mercadopago.com'].includes(url.hostname)) throw new Error('URL inválida');
  return url.href;
}
export async function paymentStatus(id: string, expected?: string) {
  const config=configuration();
  if(!config.ready)return 'unverified';
  if(config.api==='orders'){
    if(!orderIdMatches(id,config.mode))return 'unverified';
    const order=await mpRequest('/v1/orders/'+id,config.token!);
    if(config.mode==='production'&&String(order.user_id)!==sellerIdFromAccessToken(config.token))return 'unverified';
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
  if(method==='boleto') return {excluded_payment_types:['credit_card','debit_card','prepaid_card','bank_transfer','atm','digital_currency','account_money'].map(id=>({id}))};
  if(method==='other') return {excluded_payment_types:[]};
  return null;
}
