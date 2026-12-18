import { NextResponse } from 'next/server';
import { parseAmount, makeReference } from '@/lib/security';
import { appUrl, configuration, mpRequest, checkoutUrl, paymentPreference } from '@/lib/mercadopago';
export const runtime='nodejs';
export async function POST(req: Request) {
  const config=configuration();
  if(!config.ready) return NextResponse.json({error:'Doações indisponíveis no momento.'},{status:503});
  if(req.headers.get('origin')!==appUrl()) return NextResponse.json({error:'Origem inválida.'},{status:403});
  try {
    if(Number(req.headers.get('content-length')||0)>2048) return NextResponse.json({error:'Requisição muito grande.'},{status:413});
    const {amount,method}=await req.json();
    const paymentMethods=paymentPreference(method);
    if(!paymentMethods) return NextResponse.json({error:"Selecione Pix ou cartão de crédito."},{status:400});
    const cents=parseAmount(amount);
    if(cents===null) return NextResponse.json({error:'Informe um valor de R$ 10 a R$ 10.000.'},{status:400});
    const ref=makeReference(cents,config.mode,config.signing!);
    const base=appUrl();
    const back=(page:string)=>`${base}/doacao/${page}?ref=${encodeURIComponent(ref)}`;
    const p=await mpRequest('/checkout/preferences',config.token!,{
      items:[{id:'natal-solidario',title:'Natal Solidário — Doação',description:'Apoio a familiares atingidos pelas enchentes',currency_id:'BRL',quantity:1,unit_price:cents/100}],
      payment_methods:paymentMethods,external_reference:ref,back_urls:{success:back('aprovada'),pending:back('pendente'),failure:back('recusada')},auto_return:'approved',
      notification_url:base+'/api/mercadopago/webhook?source_news=webhooks',expires:true,expiration_date_to:new Date(Date.now()+30*60*1000).toISOString()
    });
    return NextResponse.json({url:checkoutUrl(p.init_point)});
  } catch(e) {console.error('Falha ao gerar checkout',e instanceof Error?e.message:'erro');return NextResponse.json({error:'Não foi possível abrir o checkout. Tente novamente.'},{status:502});}
}
