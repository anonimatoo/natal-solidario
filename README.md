# Natal Solidário
Campanha familiar de apoio às vítimas das enchentes. Next.js, TypeScript e Tailwind CSS.

## Executar
`npm install`, `npm test`, `npm run typecheck`, `npm run build`, `npm run dev`.

## Mercado Pago — Checkout Pro
Copie .env.example para .env.local e configure as variáveis privadas. Para homologação use MP_ENVIRONMENT=sandbox e token TEST; nunca use cartões reais. O backend cria preferências com valor validado e referência HMAC, retorna apenas a URL oficial init_point e consulta pagamentos diretamente na API. Não armazena dados de cartão, nomes de doadores ou saldo. Pix e cartão dependem das opções da conta/ambiente. A página de retorno não presume aprovação por query string.

Configure APP_URL com o endereço HTTPS exato do deployment. Use DONATION_SIGNING_SECRET aleatório (32+ caracteres e estável). No painel Mercado Pago, configurar tópico payment e URL HTTPS /api/mercadopago/webhook, inserir MP_WEBHOOK_SECRET. A rota valida HMAC, timestamp e consulta o pagamento; é idempotente por não gerar efeitos adicionais. Sem banco, o painel Mercado Pago é o registro financeiro oficial. Não existem contadores de arrecadação.

## Ativação real (bloqueada inicialmente)
Rotacionar credenciais divulgadas; definir MP_PRODUCTION_ACCESS_TOKEN novo na Vercel; confirmar responsável, contato e localização; configurar webhook e testar; definir MP_ENVIRONMENT=production e ENABLE_REAL_DONATIONS=true somente após aceite. Manter segredo de assinatura. Validar Pix e cartão ponta a ponta, retorno e webhook. Reavaliar robots antes da divulgação. Não commitar .env.local. A chave pública e OAuth não são necessários para Checkout Pro de uma única conta.
