# Entrega para revisão • Natal Solidário

**Homologação financeira pendente.** Base `main` em `45d4163`. Branch nova `fix/checkout-definitivo-20261219-034648`. Sem autorização para merge ou produção.

## Diagnóstico e alterações

O fluxo anterior combinava preferências, Orders manuais hospedadas e Pix separado. A configuração exigia duas aplicações distintas e os webhooks seguiam caminhos diferentes. O erro do CLI no Kali não foi reproduzido nem investigado na máquina do usuário. A execução ocorreu no Cloud com o GitHub.

- `lib/mercadopago.ts`, `lib/orders.ts`, `lib/security.ts`, `lib/card.ts` e `lib/routes.ts` centralizam configuração, validação, comunicação e reconciliação. Removido `lib/pix.ts`. Nenhuma aplicação foi excluída no Mercado Pago.
- `app/api/donations/checkout/route.ts` e os dois `route.ts` de `app/api/mercadopago` usam esses módulos. Os webhooks verificam HMAC SHA-256, ID de requisição, timestamp com tolerância de dez minutos e evento antes de consultar a order. O processamento é somente leitura. Repetições consultam o estado atual sem lançar créditos, enviar mensagens ou incrementar totais. Antes de introduzir efeitos, persistir chave única por order e transição financeira em transação atômica.
- Aprovação exige conta, aplicação, ambiente, referência assinada, BRL, uma transação integral e estados de crédito da order e do pagamento. Ausência de identidade ou moeda bloqueia a validação. A chave por tentativa usa a idempotência do Mercado Pago. Recarregar a página inicia outra tentativa. O limite local de 30 requisições por minuto por IP e instância precisa de complemento distribuído na borda antes de produção.
- `components/DonationForm.tsx`, `components/Card.tsx`, `app/page.tsx`, `app/doacao/[resultado]/page.tsx`, `app/globals.css` e `next.config.mjs` atualizam formulário, consulta, mensagens e cabeçalhos. Foto, WhatsApp e Open Graph preservados. Sem mudanças nos pacotes, lockfile ou executor de testes.
- `tests/checkout.test.ts` substitui os cenários dos antigos `live.test.ts` e `pix.test.ts`. Adaptado `tests/security.test.ts`. Configuração e operação em `.env.example` e `README.md`.

## Evidências e limites

Node 24.22.3. Instalação limpa com `npm ci` usando cache gravável após falha de acesso ao cache padrão. `npm run lint --if-present` terminou sem executar lint porque o script inexiste. `npm run typecheck` e `npm run build` passaram. `npm test` passou com 31 de 31, sem chamadas financeiras. Chromium local em 375 e 1366 px carregou a imagem, sem rolagem horizontal, abriu Outro valor e manteve os pagamentos bloqueados sem credenciais. Checkout e ambos os webhooks responderam 503 nessa condição.

[Visão geral](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/overview) e [referência](https://www.mercadopago.com.br/developers/pt/reference) retornaram HTTP 403. Conferidos POST /v1/orders, GET /v1/orders/{id} e tipos de requisição/resposta no SDK oficial mercadopago 3.7.0, além do [contrato do Brick](https://github.com/mercadopago/sdk-js/blob/main/docs/bricks/card-payment.md) e sdk-react 1.2.0. Isso não comprova o contrato integral da conta brasileira. Tokenização, desafio 3DS, emissão, vencimento, assinatura de eventos reais e liquidação não foram homologados. Nenhuma cobrança realizada.

## Homologação e publicação

1. Metadados da Vercel mostraram MP_PIX_TEST_ACCESS_TOKEN e MP_PIX_TEST_WEBHOOK_SECRET somente em Production. NEXT_PUBLIC_MP_TEST_PUBLIC_KEY e MP_ORDERS_TEST_APPLICATION_ID ausentes. DONATION_SIGNING_SECRET disponível em Preview, sem validar conteúdo. MP_TEST_ACCESS_TOKEN legado não é usado. Quatro variáveis de modo e bloqueio configuradas apenas para o Preview desta branch conforme README. Nenhum segredo foi solicitado em claro. Não é possível determinar comprometimento por nome. Rotacionar os segredos expostos e validar o vínculo das chaves com NATAL SOLIDARIO PIX.
2. Revisar na documentação oficial o formato das credenciais de teste, BRL, user_id, integration_data, URLs, validade, campos do boleto bolbradesco e 3DS. Formatos inesperados podem impedir apresentação ou confirmação. A interface usa apenas vencimentos devolvidos pelo provedor, restringe tickets ao caminho do ambiente e desafios a domínios Mercado Pago. Não flexibilizar sem evidência oficial.
3. Depois de configurar o escopo de teste, gerar novo Preview do mesmo projeto. Validar Pix de R$ 50 com APRO conforme cenário herdado, QR e cópia sem transferência real. Usar apenas cartões e pagadores de teste autorizados. Verificar bandeira, parcelas, autenticação, recusa, pendência e aprovação. Conferir boleto, link, linha e vencimento. Comparar cada status à API e reenviar notificações assinadas, duplicadas e inválidas para ambas as rotas. Garantir que valores parciais não sejam aprovados.
4. Publicação agora limitada a Preview. Não promover. Exigir revisão, homologação, rotação, confirmação do responsável legal, localização e contato, aplicação 6235363148537746 e recebedor 1405341823 antes de qualquer liberação futura. Manter interruptores desligados até decisão expressa.
5. Para rollback, interromper o uso do Preview, fechar o PR sem merge e restaurar apenas as configurações de Preview desta branch se necessário. Para desfazer em histórico compartilhado, usar git revert do commit por PR, sem force push. Preservar bloqueios e conciliar ordens em aberto antes de qualquer nova tentativa.
