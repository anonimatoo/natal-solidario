'use client';
import {useState} from 'react';
export default function Share({url,sandbox}:{url:string;sandbox:boolean}){
 const [copied,setCopied]=useState(false);
 const msg=sandbox?'Conheça a prévia da campanha Natal Solidário (em homologação, sem doações reais).':'Neste Natal, ajude familiares atingidos pelas enchentes. Doe esperança a partir de R$ 10.';
 return <div className="share-actions"><a href={'https://wa.me/?text='+encodeURIComponent(msg+' '+url)} target="_blank" rel="noopener noreferrer">Compartilhar no WhatsApp ↗</a><button onClick={async()=>{try{await navigator.clipboard.writeText(url);setCopied(true)}catch{setCopied(false)}}}>{copied?'Link copiado!':'Copiar link'}</button></div>
}
