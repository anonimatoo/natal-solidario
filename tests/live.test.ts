import test from 'node:test';
import assert from 'node:assert/strict';
import {configuration,createOrdersCheckout} from '../lib/mercadopago.ts';
import {createOrderReference} from '../lib/orders.ts';
import {pixLiveConfiguration,pixLiveBody,livePixTicket,createPixLiveCheckout,classifyPixLiveOrder} from '../lib/pix.ts';

const cardApp='12345',pixApp='23456',seller='98765',signing='test-key-'.repeat(5);
const mockToken=(app:string,sellerId:string,character:string)=>'APP_USR-'+app+'-010100-'+character.repeat(32)+'-'+sellerId;
const cardToken=mockToken(cardApp,seller,'a'),pixToken=mockToken(pixApp,seller,'b');
const fixtureEnv={
 MP_ENVIRONMENT:'production',MP_CHECKOUT_API:'orders',MP_ORDERS_APPLICATION_ID:cardApp,
 MP_ORDERS_LIVE_ACCESS_TOKEN:cardToken,MP_PIX_LIVE_ACCESS_TOKEN:pixToken,
 MP_ORDERS_LIVE_WEBHOOK_SECRET:'card-secret-'.repeat(4),MP_PIX_LIVE_WEBHOOK_SECRET:'pix-secret-'.repeat(4),
 DONATION_SIGNING_SECRET:signing,ENABLE_REAL_DONATIONS:'true',PRODUCTION_READINESS_CONFIRMED:'true',
 CAMPAIGN_LEGAL_RESPONSIBLE:'Test Organizer',CAMPAIGN_LOCATION:'Test City',CAMPAIGN_CONTACT:'test@example.com',
 MP_PRODUCTION_ACCESS_TOKEN:mockToken(cardApp,seller,'c'),MP_WEBHOOK_SECRET:'previous-secret-'.repeat(4),
 MP_ORDERS_TEST_ACCESS_TOKEN:mockToken('45678','56789','d'),MP_PIX_TEST_ACCESS_TOKEN:mockToken('56789','67890','e'),
 MP_ORDERS_TEST_WEBHOOK_SECRET:'test-card-secret',MP_PIX_TEST_WEBHOOK_SECRET:'test-pix-secret'
};
test('produção: exigência de novas credenciais, mesmo recebedor, assinatura, aceite e responsável',()=>{
 const previous={...process.env};
 try{
  Object.assign(process.env,fixtureEnv);
  assert.equal(configuration().ready,true);assert.equal(pixLiveConfiguration().ready,true);
  Object.assign(process.env,{MP_ORDERS_TEST_WEBHOOK_SECRET:fixtureEnv.MP_ORDERS_LIVE_WEBHOOK_SECRET,MP_PIX_TEST_WEBHOOK_SECRET:fixtureEnv.MP_PIX_LIVE_WEBHOOK_SECRET});
  assert.equal(configuration().ready,true);assert.equal(pixLiveConfiguration().ready,true);
  for(const change of [
   {ENABLE_REAL_DONATIONS:'false'},
   {PRODUCTION_READINESS_CONFIRMED:'false'},
   {CAMPAIGN_LEGAL_RESPONSIBLE:''},
   {CAMPAIGN_LOCATION:''},
   {MP_ORDERS_LIVE_ACCESS_TOKEN:fixtureEnv.MP_PRODUCTION_ACCESS_TOKEN},
   {MP_PIX_LIVE_ACCESS_TOKEN:fixtureEnv.MP_PRODUCTION_ACCESS_TOKEN},
   {MP_PIX_LIVE_ACCESS_TOKEN:mockToken(pixApp,'11111','f')},
   {MP_PIX_LIVE_ACCESS_TOKEN:cardToken},
   {MP_ORDERS_LIVE_WEBHOOK_SECRET:fixtureEnv.MP_WEBHOOK_SECRET},
   {MP_PIX_LIVE_WEBHOOK_SECRET:''},
   {MP_PIX_TEST_WEBHOOK_SECRET:fixtureEnv.MP_ORDERS_LIVE_WEBHOOK_SECRET},
   {MP_ORDERS_TEST_WEBHOOK_SECRET:fixtureEnv.MP_PIX_LIVE_WEBHOOK_SECRET}
  ]){
   Object.assign(process.env,fixtureEnv,change);
   assert.equal(configuration().ready,false);assert.equal(pixLiveConfiguration().ready,false);
  }
 }finally{process.env=previous}
});
test('Pix real usa valor escolhido e ticket de produção, jamais o APRO de sandbox',()=>{
 const body=pixLiveBody(2575,'test-ref','test@example.com');
 assert.equal(body.total_amount,'25.75');assert.equal(body.transactions.payments[0].amount,'25.75');
 assert.equal(body.transactions.payments[0].expiration_time,'PT30M');assert.ok(!('first_name' in body.payer));
 assert.throws(()=>pixLiveBody(999,'ref','test@example.com'));
 assert.throws(()=>pixLiveBody(1000001,'ref','test@example.com'));
 const ticket='https://www.mercadopago.com.br/payments/123456/ticket?caller_id=123';
 assert.equal(livePixTicket(ticket),ticket);assert.throws(()=>livePixTicket('https://www.mercadopago.com.br/sandbox/payments/123456/ticket'));
 assert.throws(()=>livePixTicket('https://example.com/payments/123456/ticket'));
});
const liveId='ORD01KS5AJ6HTK2HRQ3XJ3C2JCKP9',ticket='https://www.mercadopago.com.br/payments/123456/ticket?caller_id=123';
const pixConfig={ready:true,token:pixToken,application:pixApp,seller,signing,webhookSecret:'fake'} as const;
function liveFixture(ref:string){
 return {id:liveId,type:'online',processing_mode:'automatic',country_code:'BRA',currency:'BRL',user_id:seller,total_amount:'25.75',external_reference:ref,integration_data:{application_id:pixApp},status:'action_required',status_detail:'waiting_transfer',transactions:{payments:[{amount:'25.75',status:'action_required',status_detail:'waiting_transfer',payment_method:{id:'pix',type:'bank_transfer',ticket_url:ticket}}]}};
}
test('Pix produção: criação simulada aceita apenas app, vendedor, valor e ticket compatíveis',async()=>{
 const original=globalThis.fetch;
 try{
  let calls=0;
  globalThis.fetch=async(_input,init)=>{calls++;const body=JSON.parse(String(init?.body));assert.equal(body.total_amount,'25.75');return Response.json(liveFixture(body.external_reference),{status:201});};
  assert.equal(await createPixLiveCheckout(2575,'test@example.com',pixConfig),ticket);
  await assert.rejects(createPixLiveCheckout(2575,'test@example.com',{...pixConfig,ready:false}),/pix_live_not_configured/);
  assert.equal(calls,1);
  globalThis.fetch=async(_input,init)=>Response.json({...liveFixture(JSON.parse(String(init?.body)).external_reference),user_id:'11111'});
  await assert.rejects(createPixLiveCheckout(2575,'test@example.com',pixConfig),/pix_order_mismatch/);
 }finally{globalThis.fetch=original}
});
test('Pix produção: status exige saldo integral e identidade da conta, sem confirmar pendência',()=>{
 const ref=createOrderReference(2575,'production',signing),p=liveFixture(ref);
 assert.equal(classifyPixLiveOrder(p,liveId,pixConfig),'pending');
 const paid={...p,status:'processed',status_detail:'accredited',total_paid_amount:'25.75',transactions:{payments:[{...p.transactions.payments[0],status:'processed',status_detail:'accredited'}]}};
 assert.equal(classifyPixLiveOrder(paid,liveId,pixConfig),'approved');
 assert.equal(classifyPixLiveOrder({...paid,user_id:'11111'},liveId,pixConfig),'unverified');
 assert.notEqual(classifyPixLiveOrder({...paid,total_paid_amount:'10.00'},liveId,pixConfig),'approved');
});
test('cartão produção: catálogo real simulado e vendedor divergente são tratados',async()=>{
 const previous={...process.env};const original=globalThis.fetch;
 try{
  Object.assign(process.env,fixtureEnv);
  const main=configuration();
  globalThis.fetch=async(input,init)=>{
   if(String(input).endsWith('/v1/payment_methods'))return Response.json([{id:'visa',payment_type_id:'credit_card',status:'active'},{id:'pix',payment_type_id:'bank_transfer',status:'active'}]);
   const b=JSON.parse(String(init?.body));assert.equal(b.total_amount,'25.75');assert.ok(b.config.payment_method.not_allowed_types.includes('bank_transfer'));
   return Response.json({id:liveId,user_id:seller,currency:'BRL',total_amount:'25.75',external_reference:b.external_reference,integration_data:{application_id:cardApp},checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+liveId});
  };
  assert.match(await createOrdersCheckout(2575,'card','test@example.com','https://example.com',main),/order_id=ORD/);
  globalThis.fetch=async(input,init)=>String(input).endsWith('/v1/payment_methods')?Response.json([{id:'visa',payment_type_id:'credit_card',status:'active'}]):Response.json({id:liveId,user_id:'11111',currency:'BRL',total_amount:'25.75',external_reference:JSON.parse(String(init?.body)).external_reference,integration_data:{application_id:cardApp}});
  await assert.rejects(createOrdersCheckout(2575,'card','test@example.com','https://example.com',main),/order_seller_mismatch/);
 }finally{process.env=previous;globalThis.fetch=original}
});

test('Pix produção consulta a mesma order quando criação omite metadados',async()=>{
 const original=globalThis.fetch;
 try{
  let order:ReturnType<typeof liveFixture>|undefined;let created=0,read=0;
  globalThis.fetch=async(input,init)=>{
   if(String(input).endsWith('/v1/orders')){
    created++;order=liveFixture(JSON.parse(String(init?.body)).external_reference);
    return Response.json({...order,user_id:undefined,integration_data:undefined});
   }
   assert.equal(String(input),'https://api.mercadopago.com/v1/orders/'+liveId);
   read++;return Response.json(order);
  };
  assert.equal(await createPixLiveCheckout(2575,'test@example.com',pixConfig),ticket);
  assert.equal(created,1);assert.equal(read,1);
 }finally{globalThis.fetch=original}
});

test('boleto produção e outras opções usam o checkout do mesmo recebedor',async()=>{
 const previous={...process.env},original=globalThis.fetch;
 try{
  Object.assign(process.env,fixtureEnv);
  const config=configuration();
  for(const method of ['boleto','other'] as const){
   let reads=0,posts=0;
   globalThis.fetch=async(input,init)=>{
    if(String(input).endsWith('/v1/payment_methods')){
     reads++;return Response.json([{id:'visa',payment_type_id:'credit_card',status:'active'},{id:'bolbradesco',payment_type_id:'ticket',status:'active'}]);
    }
    posts++;
    const b=JSON.parse(String(init?.body));assert.equal(b.total_amount,'25.75');
    if(method==='boleto')assert.deepEqual(b.config.payment_method.not_allowed_types,['credit_card']);
    else assert.equal(b.config.payment_method,undefined);
    return Response.json({id:liveId,user_id:seller,currency:'BRL',total_amount:'25.75',external_reference:b.external_reference,integration_data:{application_id:cardApp},checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+liveId});
   };
   assert.match(await createOrdersCheckout(2575,method,'test@example.com','https://example.com',config),/order_id=ORD/);
   assert.equal(reads,method==='boleto'?1:0);
   assert.equal(posts,1);
  }
 }finally{process.env=previous;globalThis.fetch=original}
});
