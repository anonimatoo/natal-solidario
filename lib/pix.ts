import {randomUUID} from 'node:crypto';
import {applicationIdFromAccessToken,createOrderReference,orderApplicationId,verifyOrderReference,sellerIdFromAccessToken,orderIdMatches} from './orders.ts';
import {configuration,mpRequest} from './mercadopago.ts';
import {parseAmount} from './security.ts';

// Official Checkout API Orders Pix sandbox uses the documented R$50 fixture.
export const PIX_TEST_CENTS=5000;
export function pixTestConfiguration(){
 const main=configuration(),token=process.env.MP_PIX_TEST_ACCESS_TOKEN;
 const application=applicationIdFromAccessToken(token),seller=sellerIdFromAccessToken(token);
 const realSellers=[process.env.MP_PRODUCTION_ACCESS_TOKEN,process.env.MP_ORDERS_LIVE_ACCESS_TOKEN,process.env.MP_PIX_LIVE_ACCESS_TOKEN].map(sellerIdFromAccessToken).filter(Boolean);
 const webhookSecret=process.env.MP_PIX_TEST_WEBHOOK_SECRET;
 const ready=Boolean(main.mode==='sandbox'&&process.env.ENABLE_REAL_DONATIONS==='false'&&
   main.api==='orders'&&application&&application!==main.application&&seller&&!realSellers.includes(seller)&&
   token!==main.token&&token!==process.env.MP_PRODUCTION_ACCESS_TOKEN&&token!==process.env.MP_ORDERS_LIVE_ACCESS_TOKEN&&token!==process.env.MP_PIX_LIVE_ACCESS_TOKEN&&
   main.signing&&main.signing.length>=32&&webhookSecret?.trim());
 return {ready,token,application,signing:main.signing,webhookSecret} as const;
}
export function pixTestBody(ref:string,email:string){
 return {type:'online',external_reference:ref,total_amount:'50.00',processing_mode:'automatic',
  payer:{email,first_name:'APRO'},
  transactions:{payments:[{amount:'50.00',payment_method:{id:'pix',type:'bank_transfer'}}]}};
}
type PixOrder=Record<string,unknown>;
function record(value:unknown):Record<string,unknown>|undefined{
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
}
function singlePixPayment(order:PixOrder){
 const transactions=record(order.transactions),payments=transactions?.payments;
 if(!Array.isArray(payments)||payments.length!==1)return undefined;
 const payment=record(payments[0]),method=record(payment?.payment_method);
 if(!payment||!method||method.id!=='pix'||method.type!=='bank_transfer'||parseAmount(payment.amount)!==PIX_TEST_CENTS)return undefined;
 return {payment,method};
}
// Only the provider's sandbox ticket is accepted; a real Pix ticket must
// never be returned from this test-only flow.
export function sandboxPixTicket(value:unknown){
 if(typeof value!=='string')throw new Error('pix_ticket_missing');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||
   !['www.mercadopago.com.br','mercadopago.com.br'].includes(u.hostname)||
   !/^\/sandbox\/payments\/[0-9]+\/ticket\/?$/.test(u.pathname))throw new Error('pix_ticket_not_sandbox');
 return u.href;
}
function validPixOrderId(id:unknown):id is string{
 return typeof id==='string'&&/^ORD[A-Z0-9]{16,45}$/.test(id);
}
function pixOrderMatches(order:PixOrder,id:string,ref:string,application:string,secret:string){
 const signed=verifyOrderReference(ref,secret);
 return orderIdMatches(id,'sandbox')&&order.id===id&&order.type==='online'&&
   order.processing_mode==='automatic'&&order.external_reference===ref&&
   signed?.mode==='sandbox'&&signed.cents===PIX_TEST_CENTS&&
   order.country_code==='BRA'&&(order.currency===undefined||order.currency==='BRL')&&
   parseAmount(order.total_amount)===PIX_TEST_CENTS&&orderApplicationId(order)===application;
}
export async function createPixSandboxCheckout(email:string,config=pixTestConfiguration()){
 if(!config.ready||!config.token||!config.application||!config.signing)throw new Error('pix_test_not_configured');
 const ref=createOrderReference(PIX_TEST_CENTS,'sandbox',config.signing);
 let order=await mpRequest('/v1/orders',config.token,pixTestBody(ref,email),randomUUID()) as PixOrder;
 if(!validPixOrderId(order.id)||!orderIdMatches(order.id,'sandbox'))throw new Error('pix_order_mismatch');
 const id=order.id;
 if(!orderApplicationId(order))order=await mpRequest('/v1/orders/'+id,config.token) as PixOrder;
 if(!pixOrderMatches(order,id,ref,config.application,config.signing)||(order.user_id!==undefined&&String(order.user_id)!==sellerIdFromAccessToken(config.token)))throw new Error('pix_order_mismatch');
 const pix=singlePixPayment(order);
 if(!pix)throw new Error('pix_payment_mismatch');
 return sandboxPixTicket(pix.method.ticket_url);
}
export function classifyPixSandboxOrder(order:PixOrder,id:string,application:string,secret:string){
 const ref=order.external_reference;
 if(typeof ref!=='string'||!pixOrderMatches(order,id,ref,application,secret))return 'unverified';
 const pix=singlePixPayment(order);
 if(!pix)return 'unverified';
 try{sandboxPixTicket(pix.method.ticket_url)}catch{return 'unverified'}
 if(order.status==='processed'&&order.status_detail==='accredited'&&parseAmount(order.total_paid_amount)===PIX_TEST_CENTS&&pix.payment.status==='processed'&&pix.payment.status_detail==='accredited')return 'approved';
 if(['failed','canceled','expired','refunded','charged_back'].includes(String(order.status)))return 'failed';
 return 'pending';
}
export async function pixSandboxStatus(id:string,config=pixTestConfiguration()){
 if(!config.ready||!config.token||!config.application||!config.signing||!validPixOrderId(id))return 'unverified';
 const order=await mpRequest('/v1/orders/'+id,config.token) as PixOrder;
 if(order.user_id!==undefined&&String(order.user_id)!==sellerIdFromAccessToken(config.token))return 'unverified';
 return classifyPixSandboxOrder(order,id,config.application,config.signing);
}

// Production uses only newly provisioned secrets. It can never fall back to
// the sandbox token or the previously exposed production configuration.
export function pixLiveConfiguration(){
 const main=configuration(),token=process.env.MP_PIX_LIVE_ACCESS_TOKEN;
 const application=applicationIdFromAccessToken(token),seller=sellerIdFromAccessToken(token);
 const webhookSecret=process.env.MP_PIX_LIVE_WEBHOOK_SECRET;
 const ready=Boolean(main.mode==='production'&&main.ready&&token&&application&&seller&&webhookSecret);
 return {ready,token,application,seller,signing:main.signing,webhookSecret} as const;
}
export function pixLiveBody(cents:number,ref:string,email:string){
 if(!Number.isSafeInteger(cents)||cents<1000||cents>1000000)throw new Error('pix_amount_invalid');
 const total=(cents/100).toFixed(2);
 return {type:'online',processing_mode:'automatic',external_reference:ref,total_amount:total,
  payer:{email},transactions:{payments:[{amount:total,payment_method:{id:'pix',type:'bank_transfer'},expiration_time:'PT30M'}]}};
}
export function livePixTicket(value:unknown){
 if(typeof value!=='string')throw new Error('pix_ticket_missing');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||
   !['www.mercadopago.com.br','mercadopago.com.br'].includes(u.hostname)||
   !/^\/payments\/[0-9]+\/ticket\/?$/.test(u.pathname))throw new Error('pix_ticket_not_live');
 return u.href;
}
function livePixPayment(order:PixOrder,id:string,ref:string,cents:number,config:ReturnType<typeof pixLiveConfiguration>){
 if(!config.application||!config.signing||!config.seller)return undefined;
 const signed=verifyOrderReference(ref,config.signing);
 if(!orderIdMatches(id,'production')||order.id!==id||order.type!=='online'||order.processing_mode!=='automatic'||
    order.external_reference!==ref||signed?.mode!=='production'||signed.cents!==cents||
    order.country_code!=='BRA'||(order.currency!==undefined&&order.currency!=='BRL')||
    parseAmount(order.total_amount)!==cents||orderApplicationId(order)!==config.application||String(order.user_id)!==config.seller)return undefined;
 const transactions=record(order.transactions),payments=transactions?.payments;
 if(!Array.isArray(payments)||payments.length!==1)return undefined;
 const payment=record(payments[0]),method=record(payment?.payment_method);
 if(!payment||!method||method.id!=='pix'||method.type!=='bank_transfer'||parseAmount(payment.amount)!==cents)return undefined;
 return {payment,method};
}
export async function createPixLiveCheckout(cents:number,email:string,config=pixLiveConfiguration()){
 if(!config.ready||!config.token||!config.signing)throw new Error('pix_live_not_configured');
 const ref=createOrderReference(cents,'production',config.signing);
 let order=await mpRequest('/v1/orders',config.token,pixLiveBody(cents,ref,email),randomUUID()) as PixOrder;
 if(!validPixOrderId(order.id)||!orderIdMatches(order.id,'production'))throw new Error('pix_order_mismatch');
 const id=order.id;
 // A criação pode omitir metadados de integração. Consultar a mesma order,
 // sem repetir o POST, antes de exigir a identidade do recebedor.
 if(order.user_id===undefined||!orderApplicationId(order))order=await mpRequest('/v1/orders/'+id,config.token) as PixOrder;
 const pix=livePixPayment(order,id,ref,cents,config);
 if(!pix)throw new Error('pix_order_mismatch');
 if(order.status!=='action_required'||order.status_detail!=='waiting_transfer')throw new Error('pix_payment_not_pending');
 return livePixTicket(pix.method.ticket_url);
}
export function classifyPixLiveOrder(order:PixOrder,id:string,config:ReturnType<typeof pixLiveConfiguration>){
 const ref=order.external_reference;
 if(typeof ref!=='string'||!config.signing)return 'unverified';
 const signed=verifyOrderReference(ref,config.signing);
 if(!signed||signed.mode!=='production')return 'unverified';
 const pix=livePixPayment(order,id,ref,signed.cents,config);
 if(!pix)return 'unverified';
 try{livePixTicket(pix.method.ticket_url)}catch{return 'unverified'}
 if(order.status==='processed'&&order.status_detail==='accredited'&&parseAmount(order.total_paid_amount)===signed.cents&&pix.payment.status==='processed'&&pix.payment.status_detail==='accredited')return 'approved';
 if(['failed','canceled','expired','refunded','charged_back'].includes(String(order.status)))return 'failed';
 return 'pending';
}
export async function pixLiveStatus(id:string,config=pixLiveConfiguration()){
 if(!config.ready||!config.token||!orderIdMatches(id,'production'))return 'unverified';
 const order=await mpRequest('/v1/orders/'+id,config.token) as PixOrder;
 return classifyPixLiveOrder(order,id,config);
}
