import test from 'node:test';
import assert from 'node:assert/strict';
import {PIX_TEST_CENTS,pixTestConfiguration,pixTestBody,sandboxPixTicket,createPixSandboxCheckout,classifyPixSandboxOrder} from '../lib/pix.ts';
import {createOrderReference} from '../lib/orders.ts';

const ticket='https://www.mercadopago.com.br/sandbox/payments/123456/ticket?caller_id=123';
const secret='s'.repeat(32),application='1234567890123456',id='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
const token='APP_USR-'+application+'-010100-'+ 'b'.repeat(32)+'-123456';
const config={ready:true,token,application,signing:secret,webhookSecret:'test-hook'} as const;
function fixture(ref:string){
 return {id,type:'online',processing_mode:'automatic',country_code:'BRA',currency:'BRL',total_amount:'50.00',external_reference:ref,integration_data:{application_id:application},status:'action_required',status_detail:'waiting_transfer',transactions:{payments:[{amount:'50.00',status:'action_required',status_detail:'waiting_transfer',payment_method:{id:'pix',type:'bank_transfer',ticket_url:ticket}}]}};
}
test('Pix de teste: fixture oficial R$ 50 e APRO, sem valor arbitrário',()=>{
 const b=pixTestBody('ref','test@example.com');
 assert.equal(PIX_TEST_CENTS,5000);assert.equal(b.total_amount,'50.00');assert.equal(b.payer.first_name,'APRO');
 assert.equal(b.processing_mode,'automatic');assert.deepEqual(b.transactions.payments[0].payment_method,{id:'pix',type:'bank_transfer'});
});
test('Pix: só redireciona ao ticket oficial de sandbox',()=>{
 assert.equal(sandboxPixTicket(ticket),ticket);
 for(const invalid of ['https://www.mercadopago.com.br/payments/123/ticket','https://mercadopago.com.br.evil.com/sandbox/payments/123/ticket','http://www.mercadopago.com.br/sandbox/payments/123/ticket','https://evil@www.mercadopago.com.br/sandbox/payments/123/ticket'])assert.throws(()=>sandboxPixTicket(invalid));
});
test('Pix: credencial de teste separada e webhook são obrigatórios; produção bloqueada',()=>{
 const prev={...process.env};
 try{
  Object.assign(process.env,{MP_ENVIRONMENT:'sandbox',MP_CHECKOUT_API:'orders',ENABLE_REAL_DONATIONS:'false',DONATION_SIGNING_SECRET:secret,MP_ORDERS_TEST_ACCESS_TOKEN:'APP_USR-777-010100-'+ 'a'.repeat(32)+'-1234',MP_PIX_TEST_ACCESS_TOKEN:token,MP_PIX_TEST_WEBHOOK_SECRET:'test-hook'});
  delete process.env.MP_ORDERS_TEST_APPLICATION_ID;
  assert.equal(pixTestConfiguration().ready,true);
  process.env.MP_PIX_TEST_ACCESS_TOKEN=process.env.MP_ORDERS_TEST_ACCESS_TOKEN;assert.equal(pixTestConfiguration().ready,false);
  process.env.MP_PIX_TEST_ACCESS_TOKEN=token;process.env.MP_PIX_TEST_WEBHOOK_SECRET='';assert.equal(pixTestConfiguration().ready,false);
  process.env.MP_PIX_TEST_WEBHOOK_SECRET='test-hook';process.env.MP_ENVIRONMENT='production';assert.equal(pixTestConfiguration().ready,false);
  process.env.MP_ENVIRONMENT='sandbox';process.env.ENABLE_REAL_DONATIONS='true';assert.equal(pixTestConfiguration().ready,false);
 }finally{process.env=prev}
});
test('Pix Orders: chamada simulada retorna ticket sem abrir Checkout Pro',async()=>{
 const previous=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async(input,init)=>{
   calls++;
   assert.equal(String(input),'https://api.mercadopago.com/v1/orders');assert.equal(init?.method,'POST');
   assert.ok(new Headers(init?.headers).has('X-Idempotency-Key'));
   const b=JSON.parse(String(init?.body));return Response.json(fixture(b.external_reference),{status:201});
  };
  assert.equal(await createPixSandboxCheckout('test@example.com',config),ticket);assert.equal(calls,1);
  await assert.rejects(createPixSandboxCheckout('test@example.com',{...config,ready:false}),/pix_test_not_configured/);assert.equal(calls,1);
 }finally{globalThis.fetch=previous}
});
test('Pix: status somente confirmado com valor, identidade e sandbox válidos',()=>{
 const ref=createOrderReference(5000,'sandbox',secret),pending=fixture(ref);
 assert.equal(classifyPixSandboxOrder(pending,id,application,secret),'pending');
 const approved={...pending,status:'processed',status_detail:'accredited',total_paid_amount:'50.00',transactions:{payments:[{...pending.transactions.payments[0],status:'processed',status_detail:'accredited'}]}};
 assert.equal(classifyPixSandboxOrder(approved,id,application,secret),'approved');
 assert.equal(classifyPixSandboxOrder(approved,id,'999',secret),'unverified');
 assert.equal(classifyPixSandboxOrder({...approved,total_amount:'49.00'},id,application,secret),'unverified');
 assert.notEqual(classifyPixSandboxOrder({...approved,total_paid_amount:'49.00'},id,application,secret),'approved');
});
