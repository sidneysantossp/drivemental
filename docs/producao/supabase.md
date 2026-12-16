# Supabase — operação e integração Drive Mental

## Projeto de destino desta integração

- Project ref: `xvwbtxsryehozinshyfr`
- Project URL: `https://xvwbtxsryehozinshyfr.supabase.co`
- Região: `us-west-2`
- Status observado durante a reconciliação: `ACTIVE_HEALTHY`
- Aplicação: `https://drivemental.vercel.app`

O repositório anterior estava configurado para `qgvlkpaociypyxduvsqm`. A mudança para
`xvwbtxsryehozinshyfr` deve ser promovida somente após o plano de preservação/migração
de Auth e dados descrito em
`docs/integracao/2026-12-xvwb-reconciliation.md`. Não desligar nem apagar o projeto
anterior durante esta integração.

## Estado conhecido do destino

A leitura somente de metadados encontrou 19 tabelas públicas, todas com RLS ligado:
`access_grants`, `access_requests`, `admin_audit_logs`, `admin_roles`,
`app_settings`, `consent_records`, `external_orders`,
`financial_adjustments`, `financial_transactions`, `journey_progress`,
`plan_catalog`, `plan_entitlements`, `profiles`, `protocol_progress`,
`readings`, `subscription_cycles`, `subscriptions`, `timeline_events` e
`user_access_plans`.

O destino já contém dados e não é um banco vazio. A inspeção agregada encontrou:
- 1 usuário em Supabase Auth;
- 1 perfil, 1 leitura e 1 papel administrativo ativo `owner`;
- 4 configurações e 7 registros em `plan_catalog`;
- 2 registros em `journey_progress`;
- 36 registros em `plan_entitlements`;
- sem pedidos, concessões, assinaturas ou transações nas tabelas comerciais verificadas.

A consulta de migrations não encontrou histórico versionado no destino, embora o
schema já esteja criado e contenha extensões próprias do produto comercial. Por isso,
as migrations iniciais deste repositório **não podem ser aplicadas cegamente**: foram
escritas para criar um banco novo e podem conflitar com objetos/constraints existentes.

## Política de deploy durante a reconciliação

O script `scripts/deploy-supabase.ps1` não executa `db push` por padrão. Ele só
aplica migrations quando `-ApplyDatabaseMigrations` é informado explicitamente.
Esse opt-in não substitui o baseline. Para o project ref `xvwbtxsryehozinshyfr`, o script bloqueia explicitamente o deploy de banco mesmo quando a opção é passada, até que o schema real seja comparado, versionado e a tabela de migrations reconciliada.

Deploy somente da Edge Function:

```powershell
.\scripts\deploy-supabase.ps1
```

Pular também a publicação de funções:

```powershell
.\scripts\deploy-supabase.ps1 -SkipFunctions
```

Não utilizar `supabase db push` nem aplicar migrations iniciais no destino nesta fase.
O projeto de destino não tinha Edge Functions publicadas quando foi auditado.

## Auth e URLs

Em Authentication → URL Configuration, antes de habilitar o tráfego:
- Site URL: `https://drivemental.vercel.app`
- Redirect URL: `https://drivemental.vercel.app/login`
- Redirect URL de recuperação: `https://drivemental.vercel.app/login?recovery=1`
- Adicionar localhost somente para desenvolvimento controlado.

E-mail/senha e confirmação de e-mail devem ser mantidos conforme a política aprovada.
A mudança de project ref não migra automaticamente usuários, senhas, sessões ou identidades
do projeto anterior. Não fazer o corte de produção antes da estratégia de Auth estar validada.

## Chaves e funções

O frontend usa somente a publishable key pública do destino. Nunca incluir
`service_role` ou secret key em `runtime-config.js`, no navegador, em logs ou no Git.

A função `delete-account` usa autenticação do usuário via `auth.getUser()` e uma
chave administrativa somente no runtime da Edge Function. A configuração
`verify_jwt = false` é intencional porque o handler valida o bearer token por conta
própria; a ausência de JWT válido deve continuar retornando 401. O handler também deve
exigir confirmação explícita antes de excluir a própria conta.

## Contrato da aplicação

O frontend atual consome diretamente:
- `profiles`, `consent_records`, `readings`;
- `timeline_events`, `journey_progress`, `protocol_progress`;
- `admin_roles`, `app_settings`, `plan_catalog`, `user_access_plans`;
- Edge Function `delete-account`.

O destino contém essas tabelas, com colunas adicionais e políticas RLS próprias.
O módulo comercial adicional usa `access_grants`, `access_requests`,
`external_orders`, `plan_entitlements`, `subscriptions`,
`subscription_cycles`, `financial_transactions` e `financial_adjustments`.
O cliente atual ainda não integra integralmente esse contrato comercial, sobretudo
os códigos `ESSENTIAL_3D` e `COMPLETE_30D`. Não assumir equivalência automática
com `premium` e `mentor`; documentar e testar o mapeamento antes de habilitar vendas.

## Validação antes de produção

- cadastro e confirmação de e-mail no destino;
- login, logout, recuperação e atualização de senha;
- conta owner consegue acessar somente telas administrativas autorizadas;
- usuário A não acessa perfil, leituras ou progresso do usuário B;
- leitura nova respeita perfil, data de nascimento, área primária e plano;
- jornada, protocolo e eventos sincronizam e persistem;
- planos e concessões refletem corretamente no frontend;
- função de exclusão responde OPTIONS 200, GET 405 e POST sem JWT 401;
- exclusão da própria conta só acontece com sessão válida e confirmação explícita;
- dados e identidades do projeto anterior foram migrados e reconciliados antes do corte;
- backup/rollback foram validados.

Referências:
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/functions
