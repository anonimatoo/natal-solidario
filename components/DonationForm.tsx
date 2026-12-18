'use client';
import { useState } from 'react';
const presets=['10','25','50','100','200'];
export default function DonationForm({ready,sandbox}:{ready:boolean;sandbox:boolean}){
 const [selected,setSelected]=useState('25'),[custom,setCustom]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const amount=selected==='custom'?custom:selected;
 const number=Number(amount.replace(',','.'));
 const valid=/^\d{1,5}([.,]\d{1,2})?$/.test(amount)&&number>=10&&number<=10000;
 const label=valid?number.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'';
 async function submit(e:React.FormEvent){e.preventDefault();if(!ready||busy||!valid)return;setBusy(true);setError('');
 try{const r=await fetch('/api/donations/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({amount})});const data=await r.json();if(!r.ok||!data.url)throw new Error(data.error||'Tente novamente.');window.location.assign(data.url);}catch(e){setError(e instanceof Error?e.message:'Tente novamente.');setBusy(false);}}
 return <form id="doar" className="donation-card" onSubmit={submit}><div className="eyebrow text-[#9e332e]">CADA GESTO IMPORTA</div><h2>Faça uma doação</h2><p>Escolha quanto você deseja contribuir.</p><div className="amounts">{presets.map(a=><button type="button" key={a} aria-pressed={selected===a} className={selected===a?'selected':''} onClick={()=>setSelected(a)}>R$ {a}</button>)}<button type="button" className={selected==='custom'?'selected':''} aria-pressed={selected==='custom'} onClick={()=>setSelected('custom')}>Outro valor</button></div>{selected==='custom'&&<label className="custom">Valor em reais<input inputMode="decimal" placeholder="Ex.: 75,00" value={custom} onChange={e=>setCustom(e.target.value)} /></label>}<p className="minimum">Doação mínima de R$ 10,00.</p><button type="submit" disabled={!ready||!valid||busy} className="donate-button">{busy?'Abrindo checkout…':`♥  ${sandbox?'TESTAR DOAÇÃO':'DOAR AGORA'} ${label}`}<span aria-hidden="true">→</span></button>{error&&<p role="alert" className="error">{error}</p>}{!ready&&<p role="status" className="notice">Checkout ainda não disponível. Aguarde a liberação.</p>}<div className="trust">Pagamento processado pelo Mercado Pago</div><div className="payment-options"><span>Pix</span><span>Cartão de crédito</span></div>{sandbox&&<p className="notice">Ambiente de homologação. Não faça pagamentos reais nem use dados de cartão reais.</p>}</form>
}
