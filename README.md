# Natal Solidário
Campanha familiar de apoio às vítimas das enchentes. Next.js, TypeScript e Tailwind CSS.

## Executar
`npm install`, `npm test`, `npm run typecheck`, `npm run build`, `npm run dev`.

## Mercado Pago — Checkout Pro
Copie .env.example para .env.local e configure as variáveis privadas. Para homologação use MP_ENVIRONMENT=sandbox e token TEST; nunca use cartões reais. O backend cria preferências com valor validado e referência HMAC, retorna apenas a URL oficial init_point e consulta pagamentos diretamente na API. Não armazena dados de cartão, nomes de doadores ou saldo. Pix e cartão dependem das opções da conta/ambiente. A página de retorno não presume aprovação por query string.

Configure APP_URL com o endereço HTTPS exato do deployment. Use DONATION_SIGNING_SECRET aleatório (32+ caracteres e estável). No painel Mercado Pago, configurar tópico payment e URL HTTPS /api/mercadopago/webhook, inserir MP_WEBHOOK_SECRET. A rota valida HMAC, timestamp e consulta o pagamento; é idempotente por não gerar efeitos adicionais. Sem banco, o painel Mercado Pago é o registro financeiro oficial. Não existem contadores de arrecadação.

## Ativação real (bloqueada inicialmente)
Rotacionar credenciais divulgadas; definir MP_PRODUCTION_ACCESS_TOKEN novo na Vercel; confirmar responsável, contato e localização; configurar webhook e testar; definir MP_ENVIRONMENT=production e ENABLE_REAL_DONATIONS=true somente após aceite. Manter segredo de assinatura. Validar Pix e cartão ponta a ponta, retorno e webhook. Reavaliar robots antes da divulgação. Não commitar .env.local. A chave pública e OAuth não são necessários para Checkout Pro de uma única conta.

## Nova API de Orders (compatibilidade preparada)
A integração clássica continua como padrão. Para homologar uma nova aplicação Checkout Pro via Orders, configure MP_CHECKOUT_API=orders, MP_ENVIRONMENT=sandbox, MP_ORDERS_APPLICATION_ID (ID da aplicação de produção, preservado), MP_ORDERS_TEST_ACCESS_TOKEN (exclusivamente obtido no ambiente Teste do painel), e MP_ORDERS_TEST_WEBHOOK_SECRET. Não confunda tokens APP_USR de teste e produção. No sandbox, o ID é extraído do Client ID da credencial de teste, conforme o formato documentado de Access Token. MP_ORDERS_TEST_APPLICATION_ID é opcional para formatos futuros; se for incompatível com o token, o checkout é bloqueado. A rota cria uma order manual, exige somente e-mail para o comprovante, restringe meios de pagamento em produção e deixa o checkout hospedado determinar os métodos no sandbox, assina uma referência compacta e usa um UUID de idempotência. A resposta deve corresponder ao ambiente e à aplicação. Configure o tópico Order (Mercado Pago) no webhook /api/mercadopago/webhook. Antes de ativar produção, homologue criação de order, pagamento, retorno e assinatura do webhook com credenciais válidas, confirme a conta recebedora e use novo Access Token privado de produção. A disponibilidade dos métodos e o formato das respostas precisam ser confirmados na API; testes locais não substituem homologação real.

### Compatibilidade Kali/Termux
Os testes compilam TypeScript com a versão local do TypeScript e executam JavaScript
pelo Node.js, sem depender de suporte nativo a TypeScript. Use `npm ci && npm test`.

### Diagnóstico de HTTP 400 (Orders)
A ocorrência 973a760c confirmou que o catálogo `GET /v1/payment_methods` bloqueava localmente o sandbox com payment_method_unavailable. Agora a homologação cria uma order sem filtros de pagamento e deixa o checkout hospedado oferecer os meios disponíveis. A produção mantém a consulta e as restrições, e continua desativada. Pix no sandbox não é garantido pelo catálogo. A duração segue o padrão do Mercado Pago. Os logs registram a operação, status, códigos conhecidos e nomes de campos, sem corpo da resposta, e-mail ou credenciais. O código de ocorrência mostrado na página permite localizar o erro na Vercel.
A documentação de referência está em https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/create-order e https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/additional-settings/exclude-payment-methods. A causa original do HTTP 400 não é comprovável sem a resposta anterior do provedor. Para homologação, use credenciais de teste rotacionadas e mantenha `ENABLE_REAL_DONATIONS=false`.


### Diagnóstico de identidade (51583a6c)
A order de homologação foi criada, mas o sistema a rejeitou por divergência de application_id. O sandbox agora valida o Client ID da credencial dedicada de teste, não o ID configurado para produção. Se o retorno da criação não trouxer esse campo, consulta a mesma order com o mesmo token para verificar a identidade. IDs divergentes continuam bloqueados, inclusive na consulta de pagamento. Os logs mostram somente os IDs numéricos não secretos esperados/recebidos em caso de divergência; nunca registram o Access Token. Referência de formato de credencial: https://www.mercadopago.com.br/developers/en/reference/authentication/oauth/_oauth_token/post.


## Pix direto em homologação
O Checkout Pro Orders hospedado pode não mostrar Pix durante a homologação.
Para disponibilizar o QR Code e Pix Copia e Cola sem depender do catálogo do
Checkout Pro, o botão Pix usa uma aplicação **separada de Checkout Transparente,
API Orders** via endpoint oficial. A aplicação de cartão permanece inalterada.
Crie a nova aplicação no painel, selecione Teste e configure as credenciais novas,
privadas, na Vercel: MP_PIX_TEST_ACCESS_TOKEN e MP_PIX_TEST_WEBHOOK_SECRET.
O webhook separado é `https://natal-solidario-familias-2026.vercel.app/api/mercadopago/pix-webhook`,
evento Order (Mercado Pago), em Teste. O botão só fica disponível se houver
credencial de teste distinta da aplicação de cartão, assinatura configurada,
MP_ENVIRONMENT=sandbox e ENABLE_REAL_DONATIONS=false. Não reutilize tokens expostos.
O cenário oficial utiliza R$50 e titular APRO. O portal oficial de teste do
Mercado Pago (ticket_url com /sandbox/payments/) apresenta instruções Pix; nunca
é retornada uma URL real de Pix neste fluxo. O provedor pode aprovar a simulação
automaticamente; não pague o QR por aplicativo bancário real. O valor não é
arrecadação. A rotina não habilita Pix direto real.
Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix
e https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix.
