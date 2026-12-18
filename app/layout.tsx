import type { Metadata } from 'next';
import { appUrl } from '@/lib/mercadopago';
import './globals.css';
const title='Natal Solidário — Doe esperança. Transforme vidas.';
const description='Ajude familiares atingidos pelas enchentes a reconstruir a esperança. Contribuições a partir de R$ 10.';
export const metadata:Metadata={metadataBase:new URL(appUrl()),title,description,openGraph:{type:'website',locale:'pt_BR',title,description,images:[{url:'/images/og-campanha.jpg',width:1200,height:675,alt:'Casas atingidas pela enchente'}]},twitter:{card:'summary_large_image',title,description,images:['/images/og-campanha.jpg']},robots:{index:false,follow:false}};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="pt-BR"><body>{children}</body></html>}
