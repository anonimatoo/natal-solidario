import {createPixSandboxCheckout,pixTestConfiguration,PIX_TEST_CENTS,createPixLiveCheckout,pixLiveConfiguration} from '@/lib/pix';
import { randomUUID } from 'node:crypto';
import { validEmail,validDonationMethod,type DonationMethod } from '@/lib/orders';
import { NextResponse } from 'next/server';
import { parseAmount, makeReference } from '@/lib/security';
import { appUrl, configuration, mpRequest, checkoutUrl, paymentPreference, MercadoPagoError,createOrdersCheckout,OrderApplicationMismatch } from '@/lib/mercadopago';
export const runtime='nodejs';
export async function POST(req: Request) {
  const config=configuration();
  if(!config.ready) return NextResponse.json({error:'Doações indisponíveis no momento.'},{status:503});
  if(req.headers.get('origin')!==appUrl()) return NextResponse.json({error:'Origem inválida.'},{status:403});
  const incident=randomUUID();
  let selectedMethod:DonationMethod|undefined;
  try {
    if(Number(req.headers.get('content-length')||0)>2048) return NextResponse.json({error:'Requisição muito grande.'},{status:413});
    const {amount,method,email}=await req.json();
    if(!validDonationMethod(method))return NextResponse.json({error:'Selecione uma forma de pagamento válida.'},{status:400});
    selectedMethod=method;
    const paymentMethods=paymentPreference(method);
    if(!paymentMethods)return NextResponse.json({error:'Forma de pagamento inválida.'},{status:400});
    const cents=parseAmount(amount);
    if(cents===null) return NextResponse.json({error:'Informe um valor de R$ 10 a R$ 10.000.'},{status:400});
    if(config.api==='orders'){
      if(!validEmail(email))return NextResponse.json({error:'Informe um e-mail válido para o recibo do Mercado Pago.'},{status:400});
      if(method==='pix'&&config.mode==='sandbox'){
        const pix=pixTestConfiguration();
        if(!pix.ready)return NextResponse.json({error:'Pix direto ainda não configurado no ambiente de teste.'},{status:503});
        if(cents!==PIX_TEST_CENTS)return NextResponse.json({error:'Para o cenário de teste oficial do Pix, selecione R$ 50,00.'},{status:400});
        return NextResponse.json({url:await createPixSandboxCheckout(email,pix)});
      }
      if(method==='pix'&&config.mode==='production'){
        const pix=pixLiveConfiguration();
        if(!pix.ready)return NextResponse.json({error:'Pix indisponível no momento.'},{status:503});
        return NextResponse.json({url:await createPixLiveCheckout(cents,email,pix)});
      }
      return NextResponse.json({url:await createOrdersCheckout(cents,method,email,appUrl(),config)});
    }
    const ref=makeReference(cents,config.mode,config.signing!);
    const base=appUrl();
    const back=(page:string)=>`${base}/doacao/${page}?ref=${encodeURIComponent(ref)}`;
    const p=await mpRequest('/checkout/preferences',config.token!,{
      items:[{id:'natal-solidario',title:'Natal Solidário — Doação',description:'Apoio a familiares atingidos pelas enchentes',currency_id:'BRL',quantity:1,unit_price:cents/100}],
      payment_methods:paymentMethods,external_reference:ref,back_urls:{success:back('aprovada'),pending:back('pendente'),failure:back('recusada')},auto_return:'approved',
      notification_url:base+'/api/mercadopago/webhook?source_news=webhooks',expires:true,expiration_date_to:new Date(Date.now()+30*60*1000).toISOString()
    });
    return NextResponse.json({url:checkoutUrl(p.init_point)});
   } catch(e) {
    const detail=e instanceof MercadoPagoError
      ? {status:e.status,operation:e.operation,...e.diagnostics}
      : e instanceof OrderApplicationMismatch
      ? {reason:'order_application_mismatch',expectedApplication:e.expectedApplication??'missing',returnedApplication:e.returnedApplication??'missing'}
      : {reason:e instanceof Error&&['payment_methods_invalid','payment_method_unavailable','order_environment_mismatch','order_currency_mismatch','order_reference_mismatch','order_amount_mismatch','order_application_mismatch','Checkout ausente','URL inválida','pix_test_not_configured','pix_order_mismatch','pix_payment_mismatch','pix_ticket_missing','pix_ticket_not_sandbox','pix_live_not_configured','pix_ticket_not_live','pix_payment_not_pending','order_seller_mismatch'].includes(e.message)?e.message:'unexpected_error'};
    if(e instanceof Error&&e.message==='payment_method_unavailable')return NextResponse.json({error:'Esta forma de pagamento ainda não está disponível na conta recebedora. Escolha outra opção.'},{status:503});
    console.error('Falha ao gerar checkout',{incident,api:config.api,mode:config.mode,method:selectedMethod,...detail});
    return NextResponse.json({error:`Não foi possível abrir o checkout. Tente novamente. Código: ${incident.slice(0,8)}`},{status:502});
  }
}
