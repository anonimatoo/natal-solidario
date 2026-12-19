import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAmount,makeReference,verifyReference,sign,verifyWebhook} from '../lib/security.ts';
import {checkoutUrl,configuration,paymentPreference,safeProviderError,mpRequest,MercadoPagoError,createOrdersCheckout,OrderApplicationMismatch} from '../lib/mercadopago.ts';
test('valores válidos em reais',()=>{assert.equal(parseAmount('10'),1000);assert.equal(parseAmount('25,99'),2599);assert.equal(parseAmount('10000'),1000000)});
test('rejeita valores inválidos e menores que mínimo',()=>{for(const x of ['9.99','0','-10','10e2','1.234','Infinity','10001',10,null])assert.equal(parseAmount(x),null)});
test('referência assinada não permite alterar valor',()=>{const k='secret'.repeat(8),r=makeReference(2500,'sandbox',k);assert.deepEqual(verifyReference(r,k),{mode:'sandbox',cents:2500});assert.equal(verifyReference(r.replace('.2500.','.1000.'),k),null);assert.equal(verifyReference(r,k+'x'),null)});
test('webhook exige assinatura e timestamp recentes',()=>{const k='secret',now=Date.now(),ts=String(Math.floor(now/1000)),sig='ts='+ts+',v1='+sign('id:123;request-id:req;ts:'+ts+';',k);assert.equal(verifyWebhook('123','req',sig,k,now),true);assert.equal(verifyWebhook('124','req',sig,k,now),false);assert.equal(verifyWebhook('123','req',sig,k,now+700000),false)});
test('redirecionamento restrito ao Mercado Pago',()=>{assert.equal(checkoutUrl('https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1'),'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=1');assert.throws(()=>checkoutUrl('https://mercadopago.com.br.evil.example'));assert.throws(()=>checkoutUrl('http://www.mercadopago.com.br'))});
test('produção bloqueada sem autorização e responsável',()=>{const vars={...process.env};try{process.env.MP_ENVIRONMENT='production';process.env.MP_PRODUCTION_ACCESS_TOKEN='APP_USR-example';process.env.DONATION_SIGNING_SECRET='x'.repeat(32);process.env.ENABLE_REAL_DONATIONS='false';assert.equal(configuration().ready,false)}finally{process.env=vars}});

test('Pix e cartão têm preferências distintas e rejeitam métodos inválidos',()=>{const pix=paymentPreference('pix')!;const card=paymentPreference('card')!;assert.ok(pix.excluded_payment_types.some(x=>x.id==='credit_card'));assert.ok(!pix.excluded_payment_types.some(x=>x.id==='bank_transfer'));assert.ok(card.excluded_payment_types.some(x=>x.id==='bank_transfer'));assert.ok(!card.excluded_payment_types.some(x=>x.id==='credit_card'));assert.ok(paymentPreference('boleto')!.excluded_payment_types.some(x=>x.id==='credit_card'));assert.ok(!paymentPreference('boleto')!.excluded_payment_types.some(x=>x.id==='ticket'));assert.deepEqual(paymentPreference('other')!.excluded_payment_types,[]);assert.equal(paymentPreference('invalid'),null);assert.equal(paymentPreference(undefined),null)});

import {createOrderReference,verifyOrderReference,createOrderBody,classifyOrder,orderExcludedTypes,applicationIdFromAccessToken,orderApplicationId} from '../lib/orders.ts';
test('Orders: referência curta, assinada e sem caracteres inválidos',()=>{const key='x'.repeat(32);const ref=createOrderReference(1000,'sandbox',key);assert.ok(ref.length<=64);assert.match(ref,/^[A-Za-z0-9_-]+$/);assert.deepEqual(verifyOrderReference(ref,key),{mode:'sandbox',cents:1000});assert.equal(verifyOrderReference(ref.replace('_1000_','_9000_'),key),null)});
const methods=[{id:'pix',payment_type_id:'bank_transfer',status:'active'},{id:'visa',payment_type_id:'credit_card',status:'active'},{id:'master',payment_type_id:'credit_card',status:'active'},{id:'bolbradesco',payment_type_id:'ticket',status:'active'}];
test('Orders: Pix e cartão preservam valores e retorno',()=>{const pix=createOrderBody(1000,'pix','buyer@example.com','ref','https://example.com',methods);const card=createOrderBody(2500,'card','buyer@example.com','ref','https://example.com',methods);assert.equal(pix.total_amount,'10.00');assert.equal(card.items[0].unit_price,'25.00');assert.ok(pix.config.payment_method!.not_allowed_types.includes('credit_card'));assert.ok(card.config.payment_method!.not_allowed_types.includes('bank_transfer'));assert.match(pix.config.online.success_url,/ref=ref$/)});
test('Orders: só confirma saldo integral da aplicação e ambiente corretos',()=>{const secret='z'.repeat(32),ref=createOrderReference(1000,'sandbox',secret),id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';const p={id,external_reference:ref,currency:'BRL',status:'processed',status_detail:'accredited',total_amount:'10.00',total_paid_amount:'10.00',integration_data:{application_id:'123'}};assert.equal(classifyOrder(p,id,'sandbox',secret,ref,'123'),'approved');assert.equal(classifyOrder({...p,total_paid_amount:'9.00'},id,'sandbox',secret,ref,'123'),'pending');assert.equal(classifyOrder(p,id,'production',secret,ref,'123'),'unverified');assert.equal(classifyOrder(p,id,'sandbox',secret,ref,'other'),'unverified')});

test('Orders: exclui apenas tipos retornados pela API e não envia expiração opcional',()=>{assert.deepEqual(orderExcludedTypes('pix',methods),['credit_card','ticket']);assert.deepEqual(orderExcludedTypes('card',methods),['bank_transfer','ticket']);assert.deepEqual(orderExcludedTypes('pix',[...methods,{id:'wallet',payment_type_id:'digital_wallet'}]),['credit_card','ticket','wallet']);assert.throws(()=>orderExcludedTypes('pix',methods.slice(1)),/payment_method_unavailable/);assert.throws(()=>orderExcludedTypes('card',null),/payment_methods_invalid/);assert.ok(!('expiration_time' in createOrderBody(1000,'pix','test@example.com','ref','https://example.com',methods)))});
test('diagnóstico não registra e-mail, token, valores ou mensagem original',()=>{const d=safeProviderError({errors:[{code:'property_value',message:'invalid config.payment_method.not_allowed_types: buyer@example.com APP_USR-fake-secret'},{code:'APP_USR-fake-secret',message:'secret raw value'}]});assert.deepEqual(d.codes,['property_value']);assert.ok(d.fields.includes('not_allowed_types'));assert.doesNotMatch(JSON.stringify(d),/buyer@|APP_USR|secret raw/)});
test('HTTP 400 é diagnóstico estruturado sem segredo',async()=>{const old=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({errors:[{code:'required_properties',message:'payer.email missing'}]}),{status:400});await assert.rejects(mpRequest('/v1/orders','fake-token',{}),e=>e instanceof MercadoPagoError&&e.status===400&&e.operation==='create_order'&&e.diagnostics.codes.includes('required_properties')&&!JSON.stringify(e).includes('fake-token'))}finally{globalThis.fetch=old}});
test('sandbox não aceita token igual ao de produção',()=>{const vars={...process.env};try{Object.assign(process.env,{MP_ENVIRONMENT:'sandbox',MP_CHECKOUT_API:'orders',MP_ORDERS_TEST_ACCESS_TOKEN:'APP_USR-example',MP_PRODUCTION_ACCESS_TOKEN:'APP_USR-example',MP_ORDERS_APPLICATION_ID:'123',DONATION_SIGNING_SECRET:'x'.repeat(32),ENABLE_REAL_DONATIONS:'false'});assert.equal(configuration().ready,false)}finally{process.env=vars}});

test('checkout Orders: fluxo Pix, cartão, boleto e outras opções simulado, sem rede',async()=>{
 const old=globalThis.fetch,config={mode:'sandbox',api:'orders',ready:true,token:'fake-token',signing:'x'.repeat(32),application:'123',webhookSecret:'fake'} as const;
 const id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',base='https://example.com';
 try{
  for(const method of ['pix','card','boleto','other'] as const){
   let calls=0;
   globalThis.fetch=async(input,init)=>{
    calls++;
    assert.ok(!String(input).endsWith('/v1/payment_methods'),'sandbox não deve consultar a lista de meios');
    assert.equal(String(input),'https://api.mercadopago.com/v1/orders');
    assert.match(new Headers(init?.headers).get('X-Idempotency-Key')!,/^[a-f0-9-]{36}$/);
    const b=JSON.parse(String(init?.body));
    assert.equal(b.total_amount,'10.00');
    assert.ok(!('payment_method' in b.config));
    assert.match(b.config.online.success_url,/doacao\/aprovada/);
    return Response.json({id,currency:'BRL',external_reference:b.external_reference,total_amount:'10.00',integration_data:{application_id:'123'},checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+id},{status:201});
   };
   assert.match(await createOrdersCheckout(1000,method,'test@example.com',base,config),/order_id=ORDTST/);
   assert.equal(calls,1);
  }
  globalThis.fetch=async(input,init)=>String(input).endsWith('/v1/payment_methods')?Response.json(methods):Response.json({id:id.replace('TST',''),currency:'BRL',total_amount:'10.00',external_reference:JSON.parse(String(init?.body)).external_reference,integration_data:{application_id:'123'},checkout_url:'https://www.mercadopago.com.br'});
  await assert.rejects(createOrdersCheckout(1000,'pix','test@example.com',base,config),/order_environment_mismatch/);
 }finally{globalThis.fetch=old}
});

test('regressão 973a760c: sandbox não aborta quando catálogo de meios não está disponível',()=>{
 for(const method of ['pix','card','boleto','other'] as const){
  const body=createOrderBody(2500,method,'buyer@example.com','ref','https://example.com');
  assert.equal(body.total_amount,'25.00');assert.equal(body.processing_mode,'manual');
  assert.ok(!('payment_method' in body.config));
  assert.equal(body.config.online.auto_return,'approved');
 }
});
test('Orders: contrato de resposta rejeita aplicação divergente sem redirecionar',async()=>{
 const old=globalThis.fetch;const id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
 const config={mode:'sandbox',api:'orders',ready:true,token:'fake-token',signing:'x'.repeat(32),application:'123',webhookSecret:'fake'} as const;
 try{
  globalThis.fetch=async(_input,init)=>Response.json({id,currency:'BRL',total_amount:'10.00',external_reference:JSON.parse(String(init?.body)).external_reference,integration_data:{application_id:'999'},checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+id});
  await assert.rejects(createOrdersCheckout(1000,'card','buyer@example.com','https://example.com',config),/order_application_mismatch/);
 }finally{globalThis.fetch=old}
});

const fakeTestToken='APP_USR-1234567890123456-010100-'+ 'a'.repeat(32)+'-123456';
test('51583a6c: sandbox usa aplicação da credencial de teste e produção conserva o ID configurado',()=>{
 const previous={...process.env};
 try{
  Object.assign(process.env,{MP_ENVIRONMENT:'sandbox',MP_CHECKOUT_API:'orders',MP_ORDERS_TEST_ACCESS_TOKEN:fakeTestToken,MP_ORDERS_APPLICATION_ID:'9876543210987654',DONATION_SIGNING_SECRET:'x'.repeat(32),ENABLE_REAL_DONATIONS:'false'});
  delete process.env.MP_ORDERS_TEST_APPLICATION_ID;
  assert.equal(configuration().application,'1234567890123456');assert.equal(configuration().ready,true);
  process.env.MP_ORDERS_TEST_APPLICATION_ID='999';assert.equal(configuration().ready,false);
  process.env.MP_ORDERS_TEST_APPLICATION_ID='1234567890123456';assert.equal(configuration().ready,true);
  process.env.MP_ENVIRONMENT='production';
  assert.equal(configuration().application,'9876543210987654');assert.equal(configuration().ready,false);
 }finally{process.env=previous}
});
test('ID de aplicação: rejeita formatos ambíguos e números sem precisão segura',()=>{
 assert.equal(applicationIdFromAccessToken(fakeTestToken),'1234567890123456');
 assert.equal(applicationIdFromAccessToken('APP_USR-123-fake'),undefined);
 assert.equal(orderApplicationId({integration_data:{application_id:123}}),'123');
 assert.equal(orderApplicationId({integration_data:{application_id:99999999999999999}}),undefined);
 assert.equal(orderApplicationId({integration_data:{application_id:'private-secret'}}),undefined);
});
test('Orders sandbox consulta a mesma order se metadata estiver ausente, sem criar outra',async()=>{
 const old=globalThis.fetch;const id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
 const config={mode:'sandbox',api:'orders',ready:true,token:'fake-token',signing:'x'.repeat(32),application:'123',webhookSecret:'fake'} as const;
 let saved:Record<string,unknown>,calls=0;
 try{
  globalThis.fetch=async(input,init)=>{
   calls++;
   if(init?.method==='POST'){
    saved={id,currency:'BRL',total_amount:'10.00',external_reference:JSON.parse(String(init?.body)).external_reference,checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+id};return Response.json(saved,{status:201});
   }
   assert.equal(String(input),'https://api.mercadopago.com/v1/orders/'+id);
   return Response.json({...saved,integration_data:{application_id:'123'}});
  };
  assert.match(await createOrdersCheckout(1000,'pix','buyer@example.com','https://example.com',config),/order_id=ORDTST/);assert.equal(calls,2);
 }finally{globalThis.fetch=old}
});
test('Orders: criação e confirmação exigem identidade numérica válida; sem aplicação não confirma',async()=>{
 const old=globalThis.fetch;const id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
 const config={mode:'sandbox',api:'orders',ready:true,token:'fake-token',signing:'x'.repeat(32),application:'123',webhookSecret:'fake'} as const;
 let ref='';
 try{
  globalThis.fetch=async(_input,init)=>{ref=JSON.parse(String(init?.body)).external_reference;return Response.json({id,currency:'BRL',total_amount:'10.00',external_reference:ref,integration_data:{application_id:'999'},checkout_url:'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+id})};
  await assert.rejects(createOrdersCheckout(1000,'card','buyer@example.com','https://example.com',config),e=>e instanceof OrderApplicationMismatch&&e.expectedApplication==='123'&&e.returnedApplication==='999');
  const p={id,external_reference:ref,currency:'BRL',total_amount:'10.00',total_paid_amount:'10.00',status:'processed',status_detail:'accredited',integration_data:{application_id:'123'}};
  assert.equal(classifyOrder(p,id,'sandbox',config.signing,ref),'unverified');
  assert.equal(classifyOrder(p,id,'sandbox',config.signing,ref,'123'),'approved');
 }finally{globalThis.fetch=old}
});

test('Boleto e outras formas usam Checkout Pro, com o valor e retorno originais',()=>{
 const boleto=createOrderBody(2575,'boleto','test@example.com','ref','https://example.com',methods);
 assert.equal(boleto.total_amount,'25.75');
 assert.deepEqual(boleto.config.payment_method?.not_allowed_types,['bank_transfer','credit_card']);
 assert.match(boleto.config.online.pending_url,/pendente/);
 assert.throws(()=>orderExcludedTypes('boleto',methods.filter(m=>m.payment_type_id!=='ticket')),/payment_method_unavailable/);
 const other=createOrderBody(2575,'other','test@example.com','ref','https://example.com',methods);
 assert.equal(other.config.payment_method,undefined);
 assert.equal(createOrderBody(2575,'boleto','test@example.com','ref','https://example.com').config.payment_method,undefined);
});
test('Boleto pendente ou parcial não é doação confirmada',()=>{
 const signed=createOrderReference(2575,'production','x'.repeat(32));
 const id='ORD01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
 const p={id,currency:'BRL',external_reference:signed,total_amount:'25.75',total_paid_amount:'0.00',integration_data:{application_id:'123'},status:'action_required',status_detail:'waiting_payment'};
 assert.equal(classifyOrder(p,id,'production','x'.repeat(32),signed,'123'),'pending');
 assert.notEqual(classifyOrder({...p,status:'processed',status_detail:'accredited',total_paid_amount:'10.00'},id,'production','x'.repeat(32),signed,'123'),'approved');
 assert.equal(classifyOrder({...p,status:'processed',status_detail:'accredited',total_paid_amount:'25.75'},id,'production','x'.repeat(32),signed,'123'),'approved');
});
