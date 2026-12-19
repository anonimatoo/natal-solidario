# Natal Solidário

Campanha familiar em Next.js 16 e TypeScript. Checkout Transparente via Orders para Pix, cartão de crédito e boleto. A arrecadação permanece bloqueada até a homologação.

## Desenvolvimento

Use Node 22+ e npm. Copie `.env.example` para `.env.local`, mantenha o modo sandbox e execute `npm ci` e `npm run dev`. Sem credenciais a campanha permanece visível e as rotas financeiras respondem 503. Use `npm run typecheck`, `npm test` e `npm run build`. A suíte simula o provedor.

## Preview

No projeto existente `natal-solidario-2026`, configure as variáveis no escopo Preview da branch. Mantenha `MP_ENVIRONMENT=sandbox`, `MP_CHECKOUT_API=orders`, `ENABLE_REAL_DONATIONS=false` e `PRODUCTION_READINESS_CONFIRMED=false`. Use a URL gerada pelo Vercel para coincidir com a origem aceita.

- Cadastre apenas credenciais de teste da NATAL SOLIDARIO PIX. A aplicação de teste deve ser confirmada no painel e vinculada em `MP_ORDERS_TEST_APPLICATION_ID`. O código verifica o ID e o vendedor no formato de token já tratado pelo projeto. A conta de produção é bloqueada no sandbox.
- Os três métodos usam `MP_PIX_TEST_ACCESS_TOKEN` e `MP_PIX_TEST_WEBHOOK_SECRET`. Use pelo menos 32 caracteres para a assinatura do webhook e um segredo independente, aleatório, com pelo menos 32 caracteres para `DONATION_SIGNING_SECRET`.
- O cartão exige `NEXT_PUBLIC_MP_TEST_PUBLIC_KEY` de teste. A ausência ou um formato desconhecido bloqueia o cartão. Nunca copie a chave de produção para esse campo. Refaça o Preview após configurar.
- Não envie chaves por chat, não versione arquivos locais e não use dados reais. Rotacione qualquer credencial exposta no provedor.

## Fluxo

A rota POST `/api/donations/checkout` recebe valor em reais, método, e-mail, UUID da tentativa e os campos específicos. O Card Payment Brick oficial coleta cartão e CVV e retorna um token. O servidor usa centavos, referência assinada e chave de idempotência por tentativa. Após a criação consulta o ID no Mercado Pago. Para consultar novamente, a página envia ID e referência à mesma rota. Não repita uma cobrança de resultado incerto sem conciliá-la.

A URL oficial permanece https://natal-solidario-familias-2026.vercel.app/api/mercadopago/pix-webhook e o alias é `/api/mercadopago/webhook`. Configure eventos de order no painel da aplicação. Use uma URL de teste acessível ao provedor para homologar. Não altere o domínio de produção.

Veja [o relatório](RELATORIO-ENTREGA.md) para limitações, critérios financeiros e rollback.

## Identidade e proteção distribuída

O sandbox exige aplicação 931621678466487 e vendedor 3949505896 tanto na configuração do token como na conciliação da order. O prefixo APP_USR é possível nos dois ambientes. Para cartão, a chave pública precisa corresponder à impressão SHA-256 do ambiente em lib/mercadopago.ts. A comparação local não comprova o vínculo no painel. Ao renovar uma chave, confirmar aplicação e vendedor no Mercado Pago e revisar a impressão correspondente antes do novo deploy. O cartão permanece indisponível enquanto a chave não corresponder.

Configure UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN em escopos separados para ativar o contador Redis por minuto, IP pseudonimizado e rota. Checkout e resultado admitem 30 requisições por minuto cada. Webhooks autenticados admitem 300. O Redis grava a combinação de order e requisição por 20 minutos após a consulta válida. Repetições simultâneas ainda podem repetir o GET, sem lançamentos. Em produção, falhas ou ausência do Redis bloqueiam a operação. Sandbox sem as duas variáveis usa limite local e reconciliação de leitura sem cache compartilhado. Teste com mais de uma instância antes de liberar.
