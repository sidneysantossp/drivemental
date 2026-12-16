# Integração de pagamentos Hotmart — Drive Mental

## Objetivo

Receber notificações Hotmart Webhook V2, validar o HOTTOK no servidor, registrar eventos com idempotência e liberar o plano apenas após confirmação PURCHASE_APPROVED. O navegador nunca recebe HOTTOK nem a chave service-role.

## Endpoint

Depois de aplicar a migration e implantar a Edge Function no projeto Supabase xvwbtxsryehozinshyfr, cadastrar na Hotmart este endpoint:

https://xvwbtxsryehozinshyfr.supabase.co/functions/v1/hotmart-webhook

Selecionar versão 2.0.0 e, no mínimo, os eventos:
- PURCHASE_APPROVED
- PURCHASE_REFUNDED
- PURCHASE_CHARGEBACK
- PURCHASE_PROTEST
- SUBSCRIPTION_CANCELLATION

Eventos de boleto/pagamento pendente, expirado ou cancelado podem ser adicionados para auditoria, mas não concedem acesso.

## Segredos do Supabase Edge Functions

Configurar no cofre de secrets do projeto — nunca em runtime-config.js, GitHub, app_settings público ou no browser:

| Secret | Conteúdo |
|---|---|
| HOTMART_HOTTOK | Token exibido na aba Autenticação do Webhook da Hotmart |
| HOTMART_PRODUCT_ESSENTIAL_ID | ID numérico do produto Hotmart que vende ESSENTIAL_3D |
| HOTMART_PRODUCT_COMPLETE_ID | ID numérico do produto Hotmart que vende COMPLETE_30D |

A Function também usa os secrets gerenciados SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY fornecidos pelo Supabase.

Os IDs de produto devem ser confirmados no painel da Hotmart. Não os inferir pelos nomes.

## Configuração dos planos no Drive Mental

No painel administrativo > Planos, inserir a URL completa do checkout de cada produto. Conferir os códigos:
- ESSENTIAL_3D — Jornada Essencial, R$ 9,90, compra única.
- COMPLETE_30D — Jornada Completa, R$ 49,90, cobrança mensal.

Marcar Ativar compra somente depois de realizar e validar o teste do checkout. O campo purchasable também precisa permanecer true no catálogo Supabase.

A jornada exige cadastro/login antes de enviar o comprador ao checkout. O comprador deve informar no checkout exatamente o mesmo e-mail da conta Drive Mental. Se o webhook chegar antes do cadastro, o evento fica em unmatched_user e o trigger de novo usuário tenta vinculá-lo assim que a conta for criada.

## Proteções implementadas

- Validação do cabeçalho X-HOTMART-HOTTOK com comparação de tempo constante.
- Webhook V2 obrigatório e corpo limitado a 256 KiB.
- Chaves privilegiadas somente no ambiente da Edge Function.
- RLS habilitado e sem leitura/escrita de eventos pelo anon ou authenticated.
- Chave única por evento Hotmart e bloqueio de transação repetida.
- Compra só concede acesso em PURCHASE_APPROVED com ID de produto mapeado, usuário localizado e valor/moeda válidos.
- O valor da oferta é conferido por purchase.price.value contra o price_cents do catálogo. O total bruto pago é registrado por purchase.full_price.value, que pode incluir taxas/juros.
- Evento não associado a usuário fica em fila e pode ser vinculado na criação posterior da conta.
- Renovação cria o próximo ciclo sem interromper o acesso já pago. Se a renovação for estornada, o ciclo anterior pago é restaurado.
- Estorno/chargeback encerra a concessão vinculada àquela transação; em renovações, não revoga o período anterior que continua pago.
- Cancelamento de assinatura usa o código do assinante para identificar o vínculo e preserva acesso até a data de fim do ciclo informado pela Hotmart.
- Valor bruto pago é registrado; valor líquido permanece explicitamente pendente de conciliação com extrato, sem inventar comissão/taxa.

## Sequência de implantação

1. Reconciliar o baseline de migrations do projeto destino; não executar db push cego.
2. Aplicar supabase/migrations/202612160001_hotmart_webhook_engine.sql.
3. Configurar os três secrets Hotmart.
4. Implantar supabase/functions/hotmart-webhook com verify_jwt=false (a autenticação do endpoint é feita pelo HOTTOK).
5. Cadastrar o endpoint na Hotmart e enviar evento de teste V2.
6. Validar PURCHASE_APPROVED, duplicidade do mesmo evento, duplicidade da transação, usuário inexistente, estorno e cancelamento em ambiente controlado.
7. Fazer uma compra real controlada antes de ativar as URLs e o campo checkout_active dos planos.

## Limites desta entrega

A migration e a Edge Function estão preparadas no repositório, mas não foram aplicadas nem implantadas no Supabase: a reconciliação do histórico/base ainda é um bloqueio conhecido. Nenhum HOTTOK ou ID de produto foi inventado. Até a configuração e o teste, os botões de compra permanecem bloqueados.
