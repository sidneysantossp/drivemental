# Reconciliacao tecnica — Drive Mental / Supabase xvwb

**Data da inspeção:** 15/12/2026  
**Repositório:** `sidneysantossp/drivemental`  
**Branch de integração:** `integration/drive-mental-xvwb`  
**Projeto de destino:** `xvwbtxsryehozinshyfr`  
**Escopo:** leitura de código, metadados de schema, políticas, funções, contagens agregadas e configuração. Nenhum dado de usuário foi lido em conteúdo, copiado ou alterado.

## 1. Resumo executivo

O projeto `xvwbtxsryehozinshyfr` é uma instância Supabase saudável chamada **Drive Mental**, na região `us-west-2`. Ela contém o conjunto principal de tabelas que o frontend atual consome e ainda possui um módulo comercial/financeiro maior.

A instância, porém, não é uma réplica vazia do banco configurado atualmente no código. Ela já tem dados, extensões, funções SQL e políticas próprias. Além disso, a tabela de histórico de migrations foi retornada vazia. Não é seguro rodar as migrations iniciais deste repositório diretamente nela.

A produção atual da aplicação está configurada em `runtime-config.js` para o projeto anterior `qgvlkpaociypyxduvsqm`. O projeto anterior não está acessível pelas conexões Supabase disponíveis nesta sessão; portanto, não foi possível comparar seus usuários e dados nem produzir um plano de migração de conteúdo com contagens de origem.

**Decisão técnica:** preparar o código para o destino numa branch, validar por CI e manter o corte de produção bloqueado até reconciliar Auth/dados da origem, autenticação/redirects e mapeamento comercial.

## 2. Inventário observado no destino

- Nome: `Drive Mental`
- Project ref: `xvwbtxsryehozinshyfr`
- URL: `https://xvwbtxsryehozinshyfr.supabase.co`
- Região: `us-west-2`
- Estado: `ACTIVE_HEALTHY`
- PostgreSQL: 17
- Tabelas públicas: 19
- Tabelas públicas com RLS: 19 de 19
- Migrations retornadas pela ferramenta: 0
- Edge Functions publicadas: 0

### Tabelas públicas

| Área | Tabelas |
|---|---|
| Identidade e consentimento | `profiles`, `consent_records`, `admin_roles` |
| Leitura e jornada | `readings`, `journey_progress`, `protocol_progress`, `timeline_events` |
| Administração | `app_settings`, `admin_audit_logs` |
| Planos e direitos | `plan_catalog`, `plan_entitlements`, `user_access_plans`, `access_grants` |
| Comercial | `access_requests`, `external_orders`, `subscriptions`, `subscription_cycles` |
| Financeiro | `financial_transactions`, `financial_adjustments` |

### Contagens agregadas

| Objeto | Registros |
|---|---:|
| Supabase Auth users | 1 |
| `profiles` | 1 |
| `readings` | 1 |
| `admin_roles` | 1 |
| `app_settings` | 4 |
| `plan_catalog` | 7 |
| `journey_progress` | 2 |
| `plan_entitlements` | 36 |
| `user_access_plans` | 0 |
| `access_grants` | 0 |
| `access_requests` | 0 |
| `external_orders` | 0 |
| `subscriptions` | 0 |
| `subscription_cycles` | 0 |
| `financial_transactions` | 0 |
| `financial_adjustments` | 0 |

A única role administrativa encontrada nas contagens é `owner`, ativa. Não foi necessário consultar e-mail, nome, UUID ou conteúdo de perfil para confirmar essas contagens.

## 3. Contrato entre frontend e destino

O arquivo `supabase-client.js` consulta diretamente estas tabelas:

| Tabela | Uso no frontend | Situação no destino |
|---|---|---|
| `profiles` | carregar e atualizar perfil | Existe; as colunas esperadas existem |
| `consent_records` | registro de aceite no trigger de cadastro | Existe |
| `readings` | gravar, localizar e listar leituras | Existe; colunas de payload, status e chave idempotente existem |
| `timeline_events` | histórico de eventos | Existe |
| `journey_progress` | progresso da jornada | Existe |
| `protocol_progress` | conclusão de práticas | Existe |
| `admin_roles` | autorização administrativa | Existe; há role owner ativa |
| `app_settings` | configurações administrativas | Existe; as quatro chaves esperadas existem |
| `plan_catalog` | catálogo de planos | Existe; contém campos esperados e campos comerciais adicionais |
| `user_access_plans` | direitos de acesso consultados pelo frontend | Existe; ainda sem registros |

A tabela `profiles` tem os campos adicionais de contato e comunicação. A tabela `readings` usa `reading_id` como chave primária, mas mantém as colunas que o cliente consulta, incluindo `idempotency_key`, `payload`, `reading_type` e `reading_status`.

As políticas RLS do destino são próprias e mais detalhadas que o baseline inicial do repositório. O código não deve substituir essas políticas em bloco; qualquer ajuste exige comparar e testar ownership, privilégios e comportamento para usuários distintos.

## 4. Diferença comercial: precisa de um adaptador explícito

O frontend atual interpreta principalmente os planos `free`, `premium` e `mentor`. Ele carrega direitos de `user_access_plans` e a função `activeAccessPlan` dá peso a códigos legados como `premium`, `mentor`, `monthly` e `guided`.

O catálogo encontrado no destino tem sete entradas, incluindo:
- `ESSENTIAL_3D` e `COMPLETE_30D` visíveis/ativos;
- `free`, `premium`, `mentor`, `FREE_ACCESS` e `MENTOR_LEGACY` como entradas ocultas/legadas.

O destino também tem `plan_entitlements` (36 registros), `access_grants`, `access_requests`, `subscriptions` e tabelas financeiras. O frontend atual não consulta diretamente esses objetos comerciais. Portanto, não é seguro assumir que `COMPLETE_30D` equivale a `premium` ou que `ESSENTIAL_3D` equivale a `free`.

**Trabalho pendente:** definir um mapeamento de códigos e capacidades entre os planos comerciais do destino e o modelo de acesso que o frontend apresenta; depois implementar e testar um adaptador. Não alterar planos, preços, pedidos ou concessões na base durante essa etapa.

## 5. Administração

- A aplicação considera `owner` e `admin` como perfis administrativos.
- O destino contém uma role `owner` ativa.
- O constraint atual de `admin_roles.role` aceita `owner`, `admin` e `user`; não aceita `support`, `mentor` ou `content` como roles administrativas, apesar de migrations históricas do repositório preverem esses nomes.
- As quatro chaves de `app_settings` correspondem às chaves esperadas pelo frontend: `platform.general`, `plans.display`, `checkout.external`, `methodology.lunar`.
- O módulo comercial do destino inclui funções administrativas próprias, por exemplo para revisão de solicitações e concessão de acesso. O frontend atual ainda não invoca essas funções.

A role owner existente precisa ser associada ao operador autorizado por identidade, sem expor ou copiar dados pessoais no relatório.

## 6. Edge Function de exclusão

O frontend chama `delete-account` via `supabase.functions.invoke`. O destino não tinha Edge Functions publicadas no momento da inspeção.

O handler versionado:
- valida o JWT do usuário com `auth.getUser()`;
- usa chave administrativa apenas no runtime da Edge Function;
- exclui somente o próprio usuário autenticado;
- retorna request ID e evita registrar token, e-mail, payload ou IDs de usuário.

Nesta branch foi adicionada validação de `confirmation: true` no corpo antes da chamada de exclusão. O contrato esperado é manter `verify_jwt = false` para permitir que o handler faça sua própria validação do bearer token. A publicação e os probes de resposta devem ocorrer antes do corte da aplicação.

## 7. Alertas Supabase encontrados

A análise de advisors apresentou avisos, não evidência de exploração confirmada:

1. Funções `SECURITY DEFINER` executáveis por `anon` e/ou `authenticated` (inclui helpers e funções de trigger). É necessário inspecionar grants e intenção de cada função; não revogar permissões em massa sem analisar o uso por policies, triggers e RPCs.
2. Proteção de senha vazada desabilitada no Auth.
3. Políticas permissivas sobrepostas para algumas tabelas; isso pode gerar custo adicional de avaliação e deve ser otimizado sem mudar o resultado de autorização.

Esses alertas devem ser tratados com migrations incrementais, testes de RLS e revisão dos grants. Não aplicar correções genéricas em todas as funções.

## 8. Risco de corte de produção: origem e Auth

O `runtime-config.js` original no branch `main` aponta para `qgvlkpaociypyxduvsqm`. A documentação do repositório também descrevia esse projeto como destino canônico anterior.

A nova instância `xvwb...` contém apenas um usuário Auth no momento da inspeção. Não foi possível ler o projeto `qgvl...` via as conexões Supabase disponíveis. Assim, não se sabe, nesta sessão:
- quantos usuários existem na origem;
- quantas leituras, perfis, consentimentos, jornadas e eventos precisam ser preservados;
- se o Auth user atual do destino representa a mesma identidade administrativa da origem;
- se UUIDs, hashes de senha, provedores de identidade e configurações SMTP podem ser preservados de forma compatível.

Não alternar o runtime de produção até migrar/reconciliar Auth e dados relacionados, verificar ownership e executar teste de login e isolamento. Não apagar nem pausar o projeto de origem.

## 9. Migrations e baseline

O destino apresenta um schema já criado, mas o histórico Supabase de migrations foi retornado vazio. As migrations iniciais do repositório contêm `CREATE TABLE`, policies, triggers, seeds e remoções de tabelas antigas. Executá-las diretamente pode falhar ou colidir com objetos/dados existentes.

Nesta branch, o script de deploy passa a pular `db push` por padrão e exige a opção explícita `-ApplyDatabaseMigrations`. Isso é um guardrail de execução, não uma autorização para aplicar migrations. Mantenha o deploy de banco suspenso até:
1. obter snapshot completo do schema de destino;
2. comparar constraints, grants, policies, triggers e funções com o Git;
3. criar baseline/reconciliação de migrations aprovada;
4. validar em ambiente de desenvolvimento ou branch Supabase;
5. preparar backup e rollback.

## 10. Mudanças preparadas nesta branch

- runtime config direcionada ao Supabase `xvwb...` com sua publishable key pública;
- `supabase/config.toml` direcionado ao project ref novo;
- URL do runtime proof e workflow CI direcionadas ao novo endpoint;
- teste do runtime atualizado para não depender de uma chave pública literal específica;
- script de deploy não executa migrations por padrão;
- documentação operacional atualizada;
- confirmação explícita no endpoint de exclusão de conta.

A branch é um candidato de integração. O PR não deve ser promovido à produção antes de fechar as pendências das seções 4, 6, 7, 8 e 9 e validar as configurações de Auth/Redirects.

## 11. Critérios de aceite para corte

- [ ] A origem `qgvl...` foi inspecionada e os dados/usuários foram inventariados por contagens agregadas.
- [ ] Backup lógico e plano de rollback foram validados.
- [ ] Auth users/identities e relações de perfil foram reconciliados sem quebrar UUIDs e ownership.
- [ ] Redirect URLs, Site URL, SMTP e confirmação de e-mail foram verificados.
- [ ] Mapeamento `ESSENTIAL_3D`/`COMPLETE_30D` para direitos do frontend foi especificado e testado.
- [ ] Grants e funções `SECURITY DEFINER` foram revisados individualmente.
- [ ] Edge Function foi publicada e passou nos probes não destrutivos.
- [ ] CI, build, runtime preview, login/logout e isolamento entre usuários passaram.
- [ ] Só então promover o PR e executar o runtime proof de produção.
