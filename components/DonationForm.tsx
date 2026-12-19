'use client';
import {useState} from 'react';
const presets=['10','25','50','100','200'];
type Method='pix'|'card'|'boleto'|'other';
export default function DonationForm({ready,sandbox,orders=false,pixTestReady=false,pixLiveReady=false}:{ready:boolean;sandbox:boolean;orders?:boolean;pixTestReady?:boolean;pixLiveReady?:boolean}){
 const [selected,setSelected]=useState(sandbox&&orders&&pixTestReady?'50':'25'),[custom,setCustom]=useState(''),[busy,setBusy]=useState<Method|null>(null),[error,setError]=useState('');
 const [email,setEmail]=useState('');
 const emailValid=!orders||(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=128);
 const amount=selected==='custom'?custom:selected;
 const number=Number(amount.replace(',','.'));
 const valid=/^\d{1,5}([.,]\d{1,2})?$/.test(amount)&&number>=10&&number<=10000;
 const directPix=sandbox&&orders;
 const pixAvailable=!orders||(sandbox?pixTestReady:pixLiveReady);
 const label=valid?number.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'';
 async function checkout(method:Method){
  if(!ready||busy||!valid||!emailValid||(method==='pix'&&(!pixAvailable||(directPix&&number!==50))))return;
  setBusy(method);setError('');
  try{const r=await fetch('/api/donations/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amount,method,...(orders?{email}:{})})});const data=await r.json();if(!r.ok||!data.url)throw new Error(data.error||'Tente novamente.');window.location.assign(data.url);}
  catch(e){setError(e instanceof Error?e.message:'Tente novamente.');setBusy(null);}
 }
 return <section id="doar" className="donation-card" aria-busy={busy!==null}>
  <div className="eyebrow text-[#9e332e]">CADA GESTO IMPORTA</div>
  <h2>Faça uma doação</h2><p>Escolha quanto você deseja contribuir.</p>
  <div className="amounts">{presets.map(a=><button type="button" key={a} disabled={busy!==null} aria-pressed={selected===a} className={selected===a?'selected':''} onClick={()=>setSelected(a)}>R$ {a}</button>)}<button type="button" disabled={busy!==null} className={selected==='custom'?'selected':''} aria-pressed={selected==='custom'} onClick={()=>setSelected('custom')}>Outro valor</button></div>
  {selected==='custom'&&<label className="custom">Valor em reais<input disabled={busy!==null} inputMode="decimal" placeholder="Ex.: 75,00" value={custom} onChange={e=>setCustom(e.target.value)} /></label>}
  <p className="minimum">Doação mínima de R$ 10,00.</p>
  {orders&&<label className="custom">E-mail para o comprovante<input type="email" autoComplete="email" maxLength={128} disabled={busy!==null} placeholder="seu@email.com" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
  <h3 className="payment-title">Como você quer doar?</h3>
  <div className="payment-choice">
    <button type="button" disabled={!ready||!pixAvailable||!valid||!emailValid||busy!==null||(directPix&&number!==50)} className="payment-button payment-pix" onClick={()=>checkout('pix')}>
      <span className="payment-symbol pix-symbol" aria-hidden="true"><i/><i/><i/><i/></span>
      <span className="payment-copy"><strong>{busy==='pix'?'Abrindo checkout…':'Doar via Pix'}</strong><small>{!pixAvailable?'Pix temporariamente indisponível':directPix?'QR Code e Copia e Cola de teste (R$ 50)':'QR Code ou Pix Copia e Cola'}</small></span><span className="payment-price">{label}<span aria-hidden="true"> →</span></span>
    </button>
    <button type="button" disabled={!ready||!valid||!emailValid||busy!==null} className="payment-button payment-card" onClick={()=>checkout('card')}>
      <span className="payment-symbol card-symbol" aria-hidden="true"><i/></span>
      <span className="payment-copy"><strong>{busy==='card'?'Abrindo checkout…':'Doar com cartão de crédito'}</strong><small>{sandbox&&orders?'Selecione cartão de teste no Mercado Pago':'Checkout seguro do Mercado Pago'}</small></span><span className="payment-price">{label}<span aria-hidden="true"> →</span></span>
    </button>
    <button type="button" disabled={!ready||!valid||!emailValid||busy!==null} className="payment-button payment-boleto" onClick={()=>checkout('boleto')}>
      <span className="payment-symbol boleto-symbol" aria-hidden="true"><i/></span>
      <span className="payment-copy"><strong>{busy==='boleto'?'Abrindo checkout…':'Doar com boleto bancário'}</strong><small>{sandbox?'Selecione boleto de teste no Mercado Pago':'Confirmação após compensação'}</small></span><span className="payment-price">{label}<span aria-hidden="true"> →</span></span>
    </button>
    <button type="button" disabled={!ready||!valid||!emailValid||busy!==null} className="payment-button payment-other" onClick={()=>checkout('other')}>
      <span className="payment-symbol other-symbol" aria-hidden="true"><i/></span>
      <span className="payment-copy"><strong>{busy==='other'?'Abrindo checkout…':'Outras formas de pagamento'}</strong><small>Consulte as opções do Mercado Pago</small></span><span className="payment-price">{label}<span aria-hidden="true"> →</span></span>
    </button>
  </div>
  {directPix&&pixTestReady&&number!==50&&<p className="notice">Selecione R$ 50,00 para testar o cenário oficial do Pix.</p>}
  {error&&<p role="alert" className="error">{error}</p>}
  {!ready&&<p role="status" className="notice">Checkout ainda não disponível. Aguarde a liberação.</p>}
  <div className="trust">Pagamento processado pelo Mercado Pago</div>
  {sandbox&&<p className="notice">Ambiente de homologação. Não faça pagamentos reais nem use dados de cartão reais. Cartão, boleto e outras opções são testados no Checkout Pro. O Pix direto usa uma integração de teste separada; não pague boletos nem transfira dinheiro real.</p>}
 </section>
}
