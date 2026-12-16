const assert = require("assert");
const fs = require("fs");

const manifest = JSON.parse(fs.readFileSync("manifest.webmanifest", "utf8"));
const indexHtml = fs.readFileSync("index.html", "utf8");
const stylesheet = fs.readFileSync("styles.css", "utf8");
const serviceWorker = fs.readFileSync("sw.js", "utf8");
const platformSource = fs.readFileSync("platform.js", "utf8");
const runtimeConfigSource = fs.readFileSync("runtime-config.js", "utf8");
const supabaseClientSource = fs.readFileSync("supabase-client.js", "utf8");
const serverSource = fs.readFileSync("server.js", "utf8");
const privacyHtml = fs.readFileSync("privacy.html", "utf8");
const termsHtml = fs.readFileSync("terms.html", "utf8");
const netlifyConfig = fs.readFileSync("netlify.toml", "utf8");
const vercelConfig = fs.readFileSync("vercel.json", "utf8");
const cloudflareHeaders = fs.readFileSync("_headers", "utf8");
const cloudflareRedirects = fs.readFileSync("_redirects", "utf8");
const staticBuildScript = fs.readFileSync("scripts/build-static.js", "utf8");

assert.strictEqual(manifest.name, "Drive Mental");
assert.strictEqual(manifest.start_url, "/");
assert.strictEqual(manifest.scope, "/");
assert.strictEqual(manifest.display, "standalone");
assert.strictEqual(manifest.theme_color, "#020d0b");
assert.ok(manifest.icons.some((icon) => icon.purpose === "any"));
assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"));
for (const icon of manifest.icons) {
  assert.ok(fs.existsSync(icon.src.replace(/^\//, "")), icon.src);
}

assert.ok(indexHtml.includes('rel="manifest" href="/manifest.webmanifest"'));
assert.ok(indexHtml.includes('id="connection-status"'));
assert.ok(indexHtml.includes('href="/styles.css?v=drive-mental-v44"'));
assert.ok(indexHtml.includes('src="/app.js?v=drive-mental-v44"'));
assert.ok(indexHtml.includes('src="/platform.js?v=drive-mental-v44"'));
assert.ok(indexHtml.includes('src="/runtime-config.js?v=drive-mental-v44"'));
assert.ok(indexHtml.includes('src="/supabase-client.js?v=drive-mental-v44"'));
assert.ok(indexHtml.includes('src="/src/domain/sincronario/engine.js"'));
assert.ok(indexHtml.includes("mobile-web-app-capable"));

for (const asset of [
  "/index.html",
  "/styles.css",
  "/runtime-config.js",
  "/supabase-client.js",
  "/app.js",
  "/platform.js",
  "/manifest.webmanifest",
  "/privacy.html",
  "/terms.html",
  "/src/domain/sincronario/engine.js",
  "/src/domain/sincronario/thirteen-moons-engine.js",
]) {
  assert.ok(serviceWorker.includes(`"${asset}"`), asset);
}
assert.ok(serviceWorker.includes('self.addEventListener("install"'));
assert.ok(serviceWorker.includes('self.addEventListener("fetch"'));
assert.ok(serviceWorker.includes("self.skipWaiting()"));
assert.ok(serviceWorker.includes("self.clients.claim()"));
assert.ok(serviceWorker.includes("drive-mental-web-v46"));
assert.ok(stylesheet.includes("font-size: clamp(1.95rem, 3.05vw, 3rem)"));
assert.ok(stylesheet.includes("@media (max-width: 900px)"));
assert.ok(stylesheet.includes("@media (max-width: 620px)"));
assert.ok(stylesheet.includes("overflow-wrap: break-word"));
assert.ok(stylesheet.includes(".dashboard-continuity-columns"));
assert.ok(stylesheet.includes(".dashboard-areas-grid"));
assert.ok(stylesheet.includes(".dashboard-real-progress-grid"));
assert.ok(stylesheet.includes("@media (prefers-reduced-motion: reduce)"));

assert.ok(platformSource.includes('navigator.serviceWorker.register("/sw.js")'));
assert.ok(platformSource.includes("isLocalDevelopmentHost"));
assert.ok(platformSource.includes("registration.unregister()"));
assert.ok(platformSource.includes('"beforeinstallprompt"'));
assert.ok(platformSource.includes('"appinstalled"'));
assert.ok(platformSource.includes('"offline"'));
assert.ok(runtimeConfigSource.includes('environment: "production"'));
assert.ok(runtimeConfigSource.includes('authMode: "supabase"'));
assert.ok(runtimeConfigSource.includes("https://qgvlkpaociypyxduvsqm.supabase.co"));
assert.ok(runtimeConfigSource.includes("sb_publishable_1Lh5PLaeNXnD_6DFGa6H6A_yhqO0Ocs"));
assert.ok(runtimeConfigSource.includes('billingMode: "external-checkout"'));
assert.ok(supabaseClientSource.includes("DriveAstralSupabase"));
assert.ok(supabaseClientSource.includes('const currentOrigin = String(globalScope.location?.origin || "").trim().replace(/\\/$/, "");'));
assert.ok(supabaseClientSource.indexOf("const currentOrigin") < supabaseClientSource.indexOf("const configured"));
assert.ok(supabaseClientSource.includes("@supabase/supabase-js@2.102.0"));

assert.ok(serverSource.includes('".webmanifest": "application/manifest+json; charset=utf-8"'));
assert.ok(serverSource.includes('"Content-Security-Policy"'));
assert.ok(serverSource.includes('"Service-Worker-Allowed"'));
assert.ok(serverSource.includes('"X-Content-Type-Options": "nosniff"'));
assert.ok(netlifyConfig.includes("Content-Security-Policy"));
assert.ok(netlifyConfig.includes("Permissions-Policy"));
assert.ok(vercelConfig.includes("Content-Security-Policy"));
assert.ok(vercelConfig.includes("Strict-Transport-Security"));
assert.ok(cloudflareHeaders.includes("Content-Security-Policy"));
assert.ok(cloudflareHeaders.includes("Strict-Transport-Security"));
assert.ok(cloudflareHeaders.includes("Cache-Control: no-cache, no-store, must-revalidate"));
assert.ok(cloudflareHeaders.includes("connect-src 'self' https://*.supabase.co wss://*.supabase.co"));
assert.ok(cloudflareRedirects.includes("/* /index.html 200"));
assert.ok(staticBuildScript.includes('"_headers"'));
assert.ok(staticBuildScript.includes('"_redirects"'));

assert.ok(privacyHtml.includes("Privacidade e Dados"));
assert.ok(privacyHtml.includes("armazenados localmente"));
assert.ok(privacyHtml.includes("baixar um backup local do estado dispon&iacute;vel neste navegador"));
assert.ok(privacyHtml.includes("n&atilde;o &eacute; uma exporta&ccedil;&atilde;o completa dos dados"));
assert.ok(privacyHtml.includes("portabilidade"));
assert.ok(privacyHtml.includes("Excluir meus dados deste dispositivo"));
assert.ok(termsHtml.includes("Termos de Uso"));
assert.ok(termsHtml.includes("Fase beta e contas"));
assert.ok(fs.existsSync("netlify.toml"));
assert.ok(fs.existsSync("vercel.json"));
assert.ok(fs.existsSync("docs/plataforma-web/README.md"));
assert.ok(fs.existsSync("docs/producao/api-contract.md"));
assert.ok(fs.existsSync("docs/producao/checklist-lancamento.md"));
assert.ok(fs.existsSync("docs/producao/admin-planejamento.md"));
assert.ok(fs.existsSync("infra/postgres/schema.sql"));
assert.ok(fs.existsSync("supabase/migrations/202606240002_admin_foundation.sql"));
assert.ok(fs.existsSync("supabase/migrations/202606240003_admin_users_plans.sql"));

console.log("web-platform tests passed");
