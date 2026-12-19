# Entrega para revisão • Natal Solidário

**Homologação financeira pendente.** Revisão sobre `1dea50c`. Branch `fix/checkout-definitivo-20261219-034648`. Sem autorização para merge ou produção.

## Situação em 19/12/2026 • revisão sobre 71bec45

**Redis remoto validado. Mercado Pago ainda bloqueado.** Nenhuma alteração no checkout ou nos 38 testes. A instalação limpa, o typecheck, os 38 testes e o build local passaram. O comando opcional de lint não executou verificações, pois o projeto não tem script de lint.

O [Upstash temporário](https://upstash.com/docs/redis/overall/getstarted) é gratuito por 72 horas. A primeira resposta não foi aproveitada porque o formato divergiu do esperado. A segunda instância foi vinculada à branch de homologação em 19/12/2026 às 04:45:34 UTC. Expiração prevista em **22/12/2026 às 04:45:34 UTC (01:45:34 de Brasília)**. A primeira, sem uso, expira aproximadamente 11 segundos antes. Não houve contratação paga.

- A URL e o token estão em variáveis Sensitive somente no Preview da branch. O teste direto retornou PONG. No [build de validação](https://natal-solidario-2026-7tdut0e2t-clayron-silva-s-projects.vercel.app/) de d208b39, a Vercel registrou REDIS_PREVIEW_OK. O script scripts/check-preview-redis.mjs executou o EVAL do limitador, GET e SET NX EX de deduplicação e verificou a repetição. As chaves isoladas expiram em 120 e 1200 segundos. O teste da 31ª chamada ocorreu no Redis local.
- O teste de build só acessa Redis com CHECK_PREVIEW_REDIS=true em Preview e exige Orders em sandbox e as duas liberações desativadas. Desativar essa verificação após a homologação evita que a expiração interrompa futuros builds. A aplicação recusa operações quando o Redis configurado falha. Antes do vencimento, substituir as duas variáveis juntas por credenciais válidas de outro banco isolado e reimplantar.
- A chave pública e o ID de aplicação de teste conferem com os informados. MP_PIX_TEST_ACCESS_TOKEN e MP_PIX_TEST_WEBHOOK_SECRET continuam ausentes no Preview. O segredo de referência está cadastrado. Não se usaram tokens legados ou de produção. Cadastrar os dois segredos renovados como Sensitive no escopo da branch, conforme README, e reimplantar.
- Pix, QR, cópia, tokenização, emissão de boleto, entrega autenticada e liquidação seguem sem validação oficial. A suíte local usa simulações financeiras. É necessário habilitar entrega compatível com a proteção do Preview antes da prova de webhook externo.

## Histórico de diagnóstico e alterações

O fluxo anterior combinava preferências, Orders manuais hospedadas e Pix separado. A configuração exigia duas aplicações distintas e os webhooks seguiam caminhos diferentes. O erro do CLI no Kali não foi reproduzido nem investigado na máquina do usuário. A execução ocorreu no Cloud com o GitHub.

- `lib/mercadopago.ts`, `lib/orders.ts`, `lib/security.ts`, `lib/card.ts` e `lib/routes.ts` centralizam configuração, validação, comunicação e reconciliação. Removido `lib/pix.ts`. Nenhuma aplicação foi excluída no Mercado Pago.
- `app/api/donations/checkout/route.ts` e os dois `route.ts` de `app/api/mercadopago` usam esses módulos. Os webhooks verificam HMAC SHA-256, ID de requisição, timestamp com tolerância de dez minutos e evento antes de consultar a order. O processamento é somente leitura. Repetições consultam o estado atual sem lançar créditos, enviar mensagens ou incrementar totais. Antes de introduzir efeitos, persistir chave única por order e transição financeira em transação atômica.
- Aprovação exige conta, aplicação, ambiente, referência assinada, BRL, uma transação integral e estados de crédito da order e do pagamento. Ausência de identidade ou moeda bloqueia a validação. A chave por tentativa usa a idempotência do Mercado Pago. Recarregar a página inicia outra tentativa. O limite distribuído e a deduplicação de entregas em lib/limits.ts dependem do Redis descrito no README.
- `components/DonationForm.tsx`, `components/Card.tsx`, `app/page.tsx`, `app/doacao/[resultado]/page.tsx`, `app/globals.css` e `next.config.mjs` atualizam formulário, consulta, mensagens e cabeçalhos. Foto, WhatsApp e Open Graph preservados. Sem mudanças nos pacotes, lockfile ou executor de testes.
- `tests/checkout.test.ts` substitui os cenários dos antigos `live.test.ts` e `pix.test.ts`. Adaptado `tests/security.test.ts`. Configuração e operação em `.env.example` e `README.md`.

## Evidências e limites

Node 24.22.3. Instalação limpa com `npm ci` usando cache gravável após falha de acesso ao cache padrão. `npm run lint --if-present` terminou sem executar lint porque o script inexiste. `npm run typecheck` e `npm run build` passaram. `npm test` passou com 34 de 34, sem chamadas financeiras. Chromium local em 375 e 1366 px carregou a imagem, sem rolagem horizontal, abriu Outro valor e manteve os pagamentos bloqueados sem credenciais. Checkout e ambos os webhooks responderam 503 nessa condição.

[Visão geral](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/overview) e [referência](https://www.mercadopago.com.br/developers/pt/reference) retornaram HTTP 403. Conferidos POST /v1/orders, GET /v1/orders/{id} e tipos de requisição/resposta no SDK oficial mercadopago 3.7.0, além do [contrato do Brick](https://github.com/mercadopago/sdk-js/blob/main/docs/bricks/card-payment.md) e sdk-react 1.2.0. Isso não comprova o contrato integral da conta brasileira. Tokenização, desafio 3DS, emissão, vencimento, assinatura de eventos reais e liquidação não foram homologados. Nenhuma cobrança realizada.

## Homologação e publicação

1. Metadados da Vercel mostraram MP_PIX_TEST_ACCESS_TOKEN e MP_PIX_TEST_WEBHOOK_SECRET somente em Production. NEXT_PUBLIC_MP_TEST_PUBLIC_KEY, MP_ORDERS_TEST_APPLICATION_ID, CAMPAIGN_RESPONSIBLE e CAMPAIGN_CONTACT foram cadastrados no Preview da branch. DONATION_SIGNING_SECRET disponível em Preview, sem validar conteúdo. MP_TEST_ACCESS_TOKEN legado não é usado. As quatro variáveis de modo e bloqueio permanecem configuradas apenas para o Preview desta branch conforme README. Nenhum segredo foi solicitado em claro. Não é possível determinar comprometimento por nome. Rotacionar os segredos expostos e validar o vínculo das chaves com NATAL SOLIDARIO PIX.
2. Revisar na documentação oficial o formato das credenciais de teste, BRL, user_id, integration_data, URLs, validade, campos do boleto bolbradesco e 3DS. Formatos inesperados podem impedir apresentação ou confirmação. A interface usa apenas vencimentos devolvidos pelo provedor, restringe tickets ao caminho do ambiente e desafios a domínios Mercado Pago. Não flexibilizar sem evidência oficial.
3. Depois de configurar o escopo de teste, gerar novo Preview do mesmo projeto. Validar Pix de R$ 50 com APRO conforme cenário herdado, QR e cópia sem transferência real. Usar apenas cartões e pagadores de teste autorizados. Verificar bandeira, parcelas, autenticação, recusa, pendência e aprovação. Conferir boleto, link, linha e vencimento. Comparar cada status à API e reenviar notificações assinadas, duplicadas e inválidas para ambas as rotas. Garantir que valores parciais não sejam aprovados.
4. Publicação agora limitada a Preview. Não promover. Exigir revisão, homologação, rotação, confirmação do responsável legal, localização e contato, aplicação 6235363148537746 e recebedor 1405341823 antes de qualquer liberação futura. Manter interruptores desligados até decisão expressa.
5. Para rollback, interromper o uso do Preview, fechar o PR sem merge e restaurar apenas as configurações de Preview desta branch se necessário. Para desfazer em histórico compartilhado, usar git revert do commit por PR, sem force push. Preservar bloqueios e conciliar ordens em aberto antes de qualquer nova tentativa.


## Revisão de compatibilidade do sandbox

A validação anterior exigia TEST- e descartava a chave de teste informada. O servidor agora verifica a impressão da chave pública por ambiente e fixa também os IDs de teste. Um ensaio local com o token simulado e as chaves públicas fornecidas aceitou a chave de teste e rejeitou a de produção em sandbox. Sem acesso ao painel e sem os dois segredos renovados em Preview, o vínculo com as credenciais ativas não foi confirmado. A página de credenciais, a visão geral, a referência e o carregamento direto do SDK JS retornaram HTTP 403 neste ambiente.

- Pix de R$ 50, estado financeiro e falha de rede simulados. Sem QR real para verificar cópia ou vencimento.
- Cartão validado na fronteira do Brick com dados simulados. Campos seguros, tokenização, bandeira, parcelas e desafio do emissor precisam de teste integrado.
- Boleto validado por simulação do formulário e resposta. Emissão, vencimento e compensação pendentes.
- Webhooks validados localmente por assinaturas simuladas, inclusive eventos adulterados e repetidos. A proteção SSO do Preview pode impedir POSTs externos. Não desativar a proteção de produção.
- Na primeira revisão, Redis ainda não estava provisionado no Preview. Contador, falha fechada e repetição de entrega testados com respostas simuladas. A rota de resultado também aplica o limite. Nenhuma liberação financeira recomendada.

## Revisão de sincronização e homologação sobre 0011281

Reproduzida a ausência da referência de correção em clone GitHub limitado à main. O script scripts/sync-checkout.sh foi executado duas vezes, mantendo o refspec da main e uma única entrada de correção. HEAD e upstream coincidiram. Uma terceira tentativa com arquivo local interrompeu a troca e preservou o arquivo. No clone de trabalho o refspec já cobria todas as branches. A busca explícita e o rastreamento foram configurados sem alterar a main.

A auditoria encontrou MP_ORDERS_APPLICATION_ID divergente no Preview geral. Foi aplicado o ID público esperado apenas à branch. APP_URL e os dados públicos de teste foram conferidos. As chaves e tokens de produção permanecem fora do checkout sandbox. Naquela revisão faltavam os dois segredos de teste e as duas variáveis Upstash. O procedimento único consta no README.

lib/mercadopago.ts passou a validar o UUID v4, o ambiente da referência antes da consulta e live_mode quando fornecido. lib/routes.ts recusa IDs ambíguos e eventos de outro ambiente. Os 34 casos anteriores e quatro novos em tests/checkout.test.ts passaram. npm ci, typecheck e build passaram. O comando opcional de lint não encontrou script.

Redis 8.0.2 local, isolado em socket Unix, executou os comandos reais via adaptador de teste no lugar do transporte REST. Duas instâncias do módulo compartilharam o limite de 30 chamadas e a 31ª retornou 429. A gravação SET NX, a leitura cruzada e os prazos de 120 e 1200 segundos foram confirmados. Não equivale a validar a rede do Upstash ou a persistência da Vercel.

O parâmetro oficial da Vercel foi testado localmente com assinatura válida e inválida. A camada de proteção externa é independente do HMAC. Nenhuma exceção global foi aplicada. A validação financeira real dos três métodos continua pendente.
