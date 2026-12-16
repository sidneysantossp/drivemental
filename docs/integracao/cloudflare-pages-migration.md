# Migração de hospedagem — Cloudflare Pages

**Aplicação:** Drive Mental  
**Repositório:** `sidneysantossp/drivemental`  
**Projeto Cloudflare planejado:** `drivemental`  
**Hospedagem atual preservada:** Vercel (`drivemental.vercel.app`)  
**Backend preservado:** Supabase (URL configurada no runtime da branch)  
**Fase:** validação isolada; sem troca de domínio ou tráfego de produção.

## Arquitetura

O Drive Mental é uma aplicação estática/PWA compilada por `npm run build` para a pasta `dist`. O browser conversa diretamente com Supabase Auth/PostgREST/Edge Functions. Não há servidor Node obrigatório no caminho público da aplicação. Assim, Cloudflare Pages hospeda apenas o frontend estático e o Supabase continua como backend.

## Configuração Pages

- Build command: `npm test && npm run build` (the six repository test suites must pass before publishing the preview).
- Build output: `dist`
- Root directory: raiz do repositório
- Provider: GitHub
- Owner: `sidneysantossp`
- Repository: `drivemental`
- Production branch: `main` (deploy de produção permanece desativado na fase de validação)
- Preview branch de integração: `integration/drive-mental-xvwb`
- Preview deployments: somente a branch de integração nesta fase
- Build environment variables/secrets: nenhuma necessária para o frontend atual; URL e publishable key do Supabase fazem parte do runtime-config público. Nunca adicionar service-role/secret key ao Pages.

## Compatibilidade com Cloudflare Pages

O build copia `_headers` e `_redirects` para `dist`:
- `_headers` replica a CSP, Permissions Policy, HSTS, Referrer Policy, X-Frame-Options e desativa cache do service worker.
- O fallback SPA é fornecido pelo próprio Cloudflare Pages quando não existe um `404.html` de nível superior. O arquivo `_redirects` fica vazio: a regra catch-all `/* /index.html 200` foi rejeitada pelo parser do Pages como loop infinito e não deve ser publicada.

A Vercel configuration permanece no repositório durante o rollout para manter rollback simples. Netlify configuration também permanece intacta. Não apagar arquivos de hospedagem antiga antes de confirmar domínio e PWA na nova origem.


### Atualização de cache da PWA

Quando `app.js`, `supabase-client.js` ou `runtime-config.js` mudarem, os parâmetros de versão desses assets devem ser incrementados no `index.html`. O `CACHE_VERSION` do service worker também deve ser incrementado para forçar a instalação de um novo App Shell e remover o cache anterior.

## Testes de aceitação em preview

1. `/` carrega sem erros de console.
2. Rotas diretas `/login`, `/cadastro`, `/admin`, `/admin/usuarios`, `/app`, `/app/jornada` retornam a aplicação e não 404.
3. `/privacy.html`, `/terms.html`, ícones e manifesto continuam sendo servidos como arquivos.
4. `/sw.js` tem Cache-Control no-store/no-cache e instala o cache PWA.
5. CSP permite apenas os hosts necessários: jsDelivr, Google Fonts e Supabase.
6. Login/logout, recuperação de senha e consulta Supabase funcionam no domínio Pages de preview (validar Redirect URLs no Supabase antes de qualquer corte).
7. PWA instala, atualiza o cache e mantém fallback offline.
8. Testar com sessão nova/limpa e sem dados locais antigos.

## Rollout e rollback

- Criar o projeto Pages ligado ao GitHub com deploys de produção desligados; permitir preview somente para a branch de integração.
- Validar o endereço `*.pages.dev` antes de adicionar um domínio próprio.
- Antes de conectar domínio de produção, ajustar Supabase Auth Site URL e redirect allow-list para incluir o domínio definitivo.
- Somente depois do aceite, habilitar deploy da branch principal e migrar DNS/domínio. A Vercel permanece disponível para rollback.
- Não alterar Supabase schema, Auth users ou dados como parte da migração de hospedagem.

