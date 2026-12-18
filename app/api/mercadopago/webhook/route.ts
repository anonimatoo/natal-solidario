import { NextResponse } from 'next/server';
import { verifyWebhook } from '@/lib/security';
import { paymentStatus,configuration } from '@/lib/mercadopago';
export const runtime='nodejs';
export async function POST(req:Request) {
  const id=new URL(req.url).searchParams.get('data.id')||'';
  const config=configuration();
  const secret=config.webhookSecret;
  if(!secret) return new Response('Webhook não configurado',{status:503});
  if(!verifyWebhook(id,req.headers.get('x-request-id')||'',req.headers.get('x-signature')||'',secret)) return new Response('Assinatura inválida',{status:401});
  try {
    const body=await req.json();
    if(body.type!==(config.api==='orders'?'order':'payment') || String(body.data?.id)!==id) return new Response('Evento inválido',{status:400});
    const status=await paymentStatus(id);
    // Consulta idempotente, sem alterar saldo local ou produzir efeitos duplicados.
    console.info('Natal Solidário: evento verificado',status);
    return NextResponse.json({received:true});
  } catch {return new Response('Tente novamente',{status:503});}
}
