# Plano de integração — permissões comerciais Drive Mental

## Códigos de plano

- `COMPLETE_30D` é mapeado para o nível completo (`premium`) no frontend.
- `ESSENTIAL_3D` é mapeado para o nível Essencial (`essential`) e permanece limitado à área principal.
- `FREE_ACCESS` é mapeado para `free`.
- `MENTOR_LEGACY` não é oferecido para novas concessões neste fluxo até que o produto confirme sua semântica.

## Correção da autorização de novas leituras

O destino tem RLS em `readings` com policy `readings_insert_with_access`, que delega a
`public.can_insert_reading(user_id, focus_area_id, reading_date)`.

A função observada reconhecia os códigos legados `premium`, `mentor`, etc., mas não
`COMPLETE_30D`. O RPC `admin_save_access_action` grava o código canônico em
`user_access_plans`; por isso um usuário com acesso completo podia ter a nova leitura
negada mesmo após a concessão válida.

Foi criada a migration incremental
`202612150001_align_complete_30d_reading_access.sql`, que inclui apenas
`COMPLETE_30D` na lista de códigos que autorizam todas as áreas. Não inclui
`ESSENTIAL_3D`: o Essencial segue limitado a `profiles.primary_area_id`, conforme a
política de 3 dias / área principal. O controle de uma leitura concluída por área/dia
continua preservado.

## Regras visuais

O frontend usa uma regra separada de acesso completo a áreas. Assim, `ESSENTIAL_3D`
não desbloqueia todas as áreas na interface; `COMPLETE_30D` sim. O acesso a progresso
e jornada continua seguindo os limites devolvidos pelo backend.

## Estado e aplicação

A migration está no GitHub branch, mas **não foi aplicada** em Supabase. A execução de
migrations continua bloqueada pelo guardrail no script de deploy até que o schema do
destino seja reconciliado e o baseline aprovado.

Validação necessária após a aplicação, em ambiente de teste:
1. `COMPLETE_30D` consegue inserir consulta em área diferente da principal;
2. `ESSENTIAL_3D` só consegue inserir consulta na área principal;
3. `FREE_ACCESS` não ganha permissão para todas as áreas;
4. usuários não podem inserir leitura para outro `user_id`;
5. não permite segunda leitura concluída para mesma área/data.
