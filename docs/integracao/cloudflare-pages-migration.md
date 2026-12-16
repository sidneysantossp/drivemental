# Migração da hospedagem para Cloudflare Pages

**Aplicação:** Drive Mental  
**Repositório:** `sidneysantossp/drivemental`  
**Projeto Cloudflare Pages:** `drivemental`  
**Projeto Cloudflare ID:** `c885e713-fddc-41eb-83d6-37b70cd43b65`  
**URL Pages:** `https://drivemental.pages.dev`  
**Branch de validação:** `migration/cloudflare-pages`  
**Hospedagem antiga preservada:** `https://drivemental.vercel.app`  
**Backend:** Supabase atual de produção, sem alterações.

## Arquitetura e escopo

A plataforma é uma PWA estática. O comando `npm run build` gera `dist`. O browser acessa Supabase diretamente para autenticação, dados e Edge Functions. Cloudflare Pages passa a servir HTML, CSS, JavaScript, assets, manifesto e service worker; não há migração do banco nesta mudança.

## Configuração Pages ativa nesta fase

- Git provider: GitHub
- Repo: `sidneysantossp/drivemental`
- Root: repositório
- Build: `npm run build`
- Output: `dist`
- Branch principal registrada: `main`
- Deploy de produção: desativado
- Preview: restrito à branch `migration/cloudflare-pages`
- Domínio de preview: `drivemental.pages.dev` e URL de deployment gerada pela Cloudflare
- Environment secrets: nenhum necessário para o frontend.

O projeto Cloudflare Pages foi criado com ID `c885e713-fddc-41eb-83d6-37b70cd43b65`. O filtro de preview está configurado para a branch `migration/cloudflare-pages`; deploys da branch `main` permanecem desativados. O projeto foi criado sem alterar DNS, domínio customizado, Vercel ou Supabase.

## Recursos Cloudflare

O build inclui os arquivos Pages:
- `_headers`: preserva CSP, Permissions Policy, HSTS, Referrer Policy, X-Frame-Options e a política no-store do service worker.
- `_redirects`: fallback SPA para rotas como `/login`, `/admin`, `/app/*` e `/chakras/*`.

As regras são empacotadas dentro de `dist` pelo próprio script de build.

## Plano de validação

1. Confirmar deployment do branch de migração como preview.
2. Verificar a resposta HTTP de `/`, `/login`, `/admin`, `/app`, `/privacy.html` e `/terms.html`.
3. Verificar MIME type do manifesto e cache-control de `/sw.js`.
4. Conferir CSP e demais headers.
5. Testar login, logout, navegação interna e atualização do PWA com sessão de teste.
6. Testar no mínimo desktop e mobile, além de uma sessão limpa sem cache legado.

## Ativação de produção (não executada nesta fase)

Antes de habilitar deploy da branch `main`:
- Confirmar qual domínio final será usado (o endereço `vercel.app` não pode ser reaproveitado como hostname Pages).
- Adicionar/validar o domínio na conta Cloudflare e configurar o DNS quando autorizado.
- Incluir o domínio definitivo na allow-list de Redirect URLs e ajustar Site URL no Supabase.
- Rodar smoke tests de Auth, PWA e rotas.
- Habilitar `production_deployments_enabled` somente após aceite.
- Manter Vercel como rollback até a janela de estabilização terminar.

Não mudar agora o project ref Supabase nem dados/usuários. A migração de backend está separada do PR de hospedagem.
