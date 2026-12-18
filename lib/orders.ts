import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {parseAmount,MIN_CENTS,MAX_CENTS} from './security.ts';
type Mode='sandbox'|'production';
const mac=(p:string,s:string)=>createHmac('sha256',s).update(p).digest('base64url').slice(0,22);
export function createOrderReference(cents:number,mode:Mode,secret:string){
 const p=`ns_${mode==='sandbox'?'t':'p'}_${cents}_${randomUUID().replaceAll('-','').slice(0,20)}`;
 return p+'_'+mac(p,secret);
}
export function verifyOrderReference(ref:unknown,secret:string){
 if(typeof ref!=='string')return null;
 const m=/^ns_([tp])_(\d{4,7})_([a-f0-9]{20})_([a-zA-Z0-9_-]{22})$/.exec(ref);
 if(!m||!timingSafeEqual(Buffer.from(m[4]),Buffer.from(mac(ref.slice(0,-23),secret))))return null;
 const cents=Number(m[2]);if(cents<MIN_CENTS||cents>MAX_CENTS)return null;
 return {mode:m[1]==='t'?'sandbox':'production',cents};
}
export function validEmail(value:unknown):value is string{return typeof value==='string'&&value.length<=128&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)}
export function orderIdMatches(id:string,mode:Mode){
 return /^ORD[A-Z0-9]{16,45}$/.test(id)&&(id.startsWith('ORDTST')===(mode==='sandbox'));
}
export function createOrderBody(cents:number,method:'pix'|'card',email:string,ref:string,base:string){
 const back=(page:string)=>base+'/doacao/'+page+'?ref='+encodeURIComponent(ref);
 const notAllowed=['debit_card','prepaid_card','ticket','atm','digital_currency','account_money','wallet',method==='pix'?'credit_card':'bank_transfer'];
 const total=(cents/100).toFixed(2);
 return {type:'online',processing_mode:'manual',capture_mode:'automatic_async',total_amount:total,external_reference:ref,expiration_time:'PT30M',payer:{email},items:[{title:'Natal Solidário — Doação',unit_price:total,quantity:1}],config:{online:{success_url:back('aprovada'),pending_url:back('pendente'),failure_url:back('recusada'),auto_return:'approved'},payment_method:{not_allowed_types:notAllowed}}};
}
export function classifyOrder(p:Record<string,unknown>,id:string,mode:Mode,secret:string,expected?:string,application?:string){
 const ref=verifyOrderReference(p.external_reference,secret);
 const data=p.integration_data as {application_id?:unknown}|undefined;
 if(!orderIdMatches(id,mode)||p.id!==id||!ref||ref.mode!==mode||(expected&&expected!==p.external_reference)||p.currency!=='BRL'||parseAmount(p.total_amount)!==ref.cents||(application&&String(data?.application_id)!==application))return 'unverified';
 if(p.status==='processed'&&p.status_detail==='accredited'&&parseAmount(p.total_paid_amount)===ref.cents)return 'approved';
 if(['failed','canceled','cancelled','expired','refunded','charged_back'].includes(String(p.status)))return 'failed';
 return 'pending';
}
