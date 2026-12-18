import {verifyWebhook} from '@/lib/security';
import {pixTestConfiguration,pixSandboxStatus,pixLiveConfiguration,pixLiveStatus} from '@/lib/pix';
export const runtime='nodejs';
export async function POST(req:Request){
 const production=process.env.MP_ENVIRONMENT==='production';
 const config=production?pixLiveConfiguration():pixTestConfiguration(),id=new URL(req.url).searchParams.get('data.id')||'';
 if(!config.ready||!config.webhookSecret)return new Response('Pix indisponível',{status:503});
 if(!verifyWebhook(id,req.headers.get('x-request-id')||'',req.headers.get('x-signature')||'',config.webhookSecret))return new Response('Assinatura inválida',{status:401});
 try{
  const b=await req.json();
  if(b.type!=='order'||String(b.data?.id)!==id)return new Response('Evento inválido',{status:400});
  const status=production?await pixLiveStatus(id):await pixSandboxStatus(id);
  console.info('Pix: evento verificado',status);
  return Response.json({received:true});
 }catch{return new Response('Tente novamente',{status:503})}
}
