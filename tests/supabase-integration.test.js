const assert = require("assert");
const fs = require("fs");

const migration = fs.readFileSync(
  "supabase/migrations/202606130001_initial_schema.sql",
  "utf8",
);
const paymentRemovalMigration = fs.readFileSync(
  "supabase/migrations/202606240001_remove_payment_integration.sql",
  "utf8",
);
const adminMigration = fs.readFileSync(
  "supabase/migrations/202606240002_admin_foundation.sql",
  "utf8",
);
const adminUsersPlansMigration = fs.readFileSync(
  "supabase/migrations/202606240003_admin_users_plans.sql",
  "utf8",
);
const adminAuditTrailMigration = fs.readFileSync(
  "supabase/migrations/202608210001_admin_audit_trail.sql",
  "utf8",
);
const firstReadingMigration = fs.readFileSync(
  "supabase/migrations/202607160001_first_reading_flow.sql",
  "utf8",
);
const canonicalPlanAccessMigration = fs.readFileSync(
  "supabase/migrations/202612150001_align_complete_30d_reading_access.sql",
  "utf8",
);
const consultationGuardrailsMigration = fs.readFileSync(
  "supabase/migrations/202607170001_consultation_guardrails.sql",
  "utf8",
);
const deleteAccount = fs.readFileSync(
  "supabase/functions/delete-account/index.ts",
  "utf8",
);
const supabaseConfig = fs.readFileSync("supabase/config.toml", "utf8");
const clientSource = fs.readFileSync("supabase-client.js", "utf8");
const deployScript = fs.readFileSync("scripts/deploy-supabase.ps1", "utf8");
const runtimeExample = fs.readFileSync("runtime-config.example.js", "utf8");
const workflow = fs.readFileSync(".github/workflows/ci.yml", "utf8");
const appSource = fs.readFileSync("app.js", "utf8");

assert.ok(migration.includes("references auth.users(id) on delete cascade"));
assert.strictEqual(
  (migration.match(/enable row level security/g) || []).length,
  8,
);
for (const table of [
  "profiles",
  "consent_records",
  "readings",
  "journey_progress",
  "protocol_progress",
  "timeline_events",
  "access_entitlements",
  "payment_webhook_events",
]) {
  assert.ok(
    migration.includes(`alter table public.${table} enable row level security`),
    table,
  );
}
assert.ok(migration.includes('(select auth.uid()) = user_id'));
assert.ok(paymentRemovalMigration.includes("drop table if exists public.payment_webhook_events"));
assert.ok(paymentRemovalMigration.includes("drop table if exists public.access_entitlements"));
assert.ok(!fs.existsSync("supabase/functions/payment-webhook/index.ts"));
assert.ok(adminMigration.includes("create table if not exists public.admin_roles"));
assert.ok(adminMigration.includes("create table if not exists public.app_settings"));
assert.ok(adminMigration.includes("create table if not exists public.admin_audit_logs"));
assert.ok(adminMigration.includes("alter table public.admin_roles enable row level security"));
assert.ok(adminMigration.includes("alter table public.app_settings enable row level security"));
assert.ok(adminMigration.includes("create policy admin_roles_select_own"));
assert.ok(adminMigration.includes("create policy app_settings_select_admin"));
assert.ok(adminMigration.includes("create policy app_settings_update_admin"));
assert.ok(adminMigration.includes("grant select, update on public.app_settings to authenticated"));
assert.ok(adminMigration.includes("'plans.display'"));
assert.ok(adminMigration.includes('"premiumPrice": "29,90"'));
assert.ok(adminMigration.includes('"mentorPrice": "97,00"'));
assert.ok(adminUsersPlansMigration.includes("create table if not exists public.plan_catalog"));
assert.ok(adminUsersPlansMigration.includes("create table if not exists public.user_access_plans"));
assert.ok(adminUsersPlansMigration.includes("create policy profiles_select_admin"));
assert.ok(adminUsersPlansMigration.includes("create policy plan_catalog_update_admin"));
assert.ok(adminUsersPlansMigration.includes("create policy user_access_plans_select_admin"));
assert.ok(adminUsersPlansMigration.includes("grant select, insert, update on public.plan_catalog to authenticated"));
assert.ok(adminUsersPlansMigration.includes("grant select, insert, update on public.user_access_plans to authenticated"));
assert.ok(adminUsersPlansMigration.includes("'premium'"));
assert.ok(adminUsersPlansMigration.includes("'mentor'"));
assert.ok(adminAuditTrailMigration.includes("add column if not exists actor_role text"));
assert.ok(adminAuditTrailMigration.includes("add column if not exists result text not null default 'success'"));
assert.ok(adminAuditTrailMigration.includes("add column if not exists request_id text"));
assert.ok(adminAuditTrailMigration.includes("create or replace function public.audit_admin_mutation()"));
assert.ok(adminAuditTrailMigration.includes("security definer"));
assert.ok(adminAuditTrailMigration.includes("ADMIN_AUDIT_ACTOR_NOT_AUTHORIZED"));
assert.ok(adminAuditTrailMigration.includes("insert into public.admin_audit_logs"));
for (const table of ["app_settings", "plan_catalog", "user_access_plans"]) {
  assert.ok(
    adminAuditTrailMigration.includes(`after insert or update or delete on public.${table}`),
    table,
  );
}
assert.ok(adminAuditTrailMigration.includes("before_summary"));
assert.ok(adminAuditTrailMigration.includes("after_summary"));
assert.ok(adminAuditTrailMigration.includes("request.jwt.claim.request_id"));
assert.ok(adminAuditTrailMigration.includes("revoke all on function public.audit_admin_mutation()"));
assert.ok(firstReadingMigration.includes("reading_type text not null default 'consultation'"));
assert.ok(firstReadingMigration.includes("reading_status text not null default 'completed'"));
assert.ok(firstReadingMigration.includes("'first-reading'"));
assert.ok(firstReadingMigration.includes("readings_first_reading_lookup_idx"));
assert.ok(firstReadingMigration.includes("revoke update on public.readings from authenticated"));
assert.ok(consultationGuardrailsMigration.includes("readings_focus_area_id_check"));
assert.ok(consultationGuardrailsMigration.includes("readings_completed_cycle_unique_idx"));
assert.ok(consultationGuardrailsMigration.includes("user_id,\n    reading_type,\n    focus_area_id,\n    reading_date,\n    engine_version"));
assert.ok(consultationGuardrailsMigration.includes("READING_USER_MISMATCH"));
assert.ok(consultationGuardrailsMigration.includes("READING_BIRTH_DATE_MISMATCH"));
assert.ok(consultationGuardrailsMigration.includes("READING_AREA_NOT_AVAILABLE_FOR_PLAN"));
assert.ok(consultationGuardrailsMigration.includes("from public.profiles"));
assert.ok(consultationGuardrailsMigration.includes("from public.admin_roles"));
assert.ok(consultationGuardrailsMigration.includes("from public.user_access_plans"));
assert.ok(consultationGuardrailsMigration.includes("before insert on public.readings"));
assert.ok(canonicalPlanAccessMigration.includes("'COMPLETE_30D'"));
assert.ok(canonicalPlanAccessMigration.includes("can_insert_reading"));
assert.ok(canonicalPlanAccessMigration.includes("ESSENTIAL_3D deliberately remains limited"));

assert.ok(deleteAccount.includes("auth.admin.deleteUser"));
assert.ok(deleteAccount.includes("requestBody?.confirmation !== true"));
assert.ok(deleteAccount.includes('.eq("role", "owner")'));
assert.ok(deleteAccount.includes("owner_account_delete_blocked"));
assert.ok(deleteAccount.indexOf("owner_account_delete_blocked") < deleteAccount.indexOf("admin.auth.admin.deleteUser"));
assert.ok(deleteAccount.indexOf("requestBody?.confirmation !== true") < deleteAccount.indexOf("admin.auth.admin.deleteUser"));
assert.ok(deleteAccount.includes("auth.getUser"));
assert.ok(deleteAccount.includes("X-Request-ID"));
assert.ok(deleteAccount.includes("request_id: requestId"));
assert.ok(deleteAccount.includes('console.info(JSON.stringify'));
assert.ok(deleteAccount.includes('Authorization, cookies, payloads, user IDs, emails, or error details'));
assert.ok(!supabaseConfig.includes("[functions.payment-webhook]"));
assert.ok(supabaseConfig.includes("[functions.delete-account]"));
assert.ok(supabaseConfig.includes("verify_jwt = false"));

assert.ok(clientSource.includes("signInWithPassword"));
assert.ok(clientSource.includes("function authRedirectBase()"));
assert.ok(clientSource.includes("globalScope.location?.origin"));
assert.ok(clientSource.includes("getPublicLaunchConfig"));
assert.ok(clientSource.includes('client.rpc("get_public_launch_config")'));
assert.ok(clientSource.includes("emailRedirectTo: `${authRedirectBase()}/login`"));
assert.ok(clientSource.includes("redirectTo: `${authRedirectBase()}/login?recovery=1`"));
assert.ok(clientSource.includes("loadCurrentAccessPlans"));
assert.ok(clientSource.includes('planId: normalizeAccessPlanId(activeAccess?.plan_id || "free")'));
assert.ok(clientSource.includes("resetPasswordForEmail"));
assert.ok(clientSource.includes('functions.invoke("delete-account"'));
assert.ok(!clientSource.includes('from("access_entitlements")'));
assert.ok(clientSource.includes("getAdminRole"));
assert.ok(clientSource.includes("loadAdminSettings"));
assert.ok(clientSource.includes("saveAdminSettings"));
assert.ok(clientSource.includes("listAdminUsers"));
assert.ok(clientSource.includes("listAdminPlans"));
assert.ok(clientSource.includes("saveAdminPlan"));
assert.ok(clientSource.includes("assignAdminUserPlan"));
assert.ok(clientSource.includes('client.rpc("admin_save_access_action"'));
assert.ok(clientSource.includes('COMPLETE_30D: "premium"'));
assert.ok(clientSource.includes('ESSENTIAL_3D: "essential"'));
assert.ok(clientSource.includes('ACCESS_END_DATE_REQUIRED'));
assert.ok(clientSource.includes("loadReadingById"));
assert.ok(clientSource.includes("findFirstReading"));
assert.ok(clientSource.includes("findReadingForCycle"));
assert.ok(clientSource.includes("loadLatestFirstReading"));
assert.ok(clientSource.includes('.eq("reading_type", "first-reading")'));
assert.ok(clientSource.includes('.eq("idempotency_key", readingId)'));
assert.ok(clientSource.includes('from("admin_roles")'));
assert.ok(clientSource.includes('from("app_settings")'));
assert.ok(clientSource.includes('from("profiles")'));
assert.ok(clientSource.includes('from("plan_catalog")'));
assert.ok(clientSource.includes('from("user_access_plans")'));
assert.ok(deployScript.includes("npx.cmd"));
assert.ok(deployScript.includes('ProjectRef = "xvwbtxsryehozinshyfr"'));
assert.ok(deployScript.includes("[switch]$ApplyDatabaseMigrations"));
assert.ok(deployScript.includes("if ($ApplyDatabaseMigrations)"));
assert.ok(deployScript.includes("Database migrations NOT applied"));
assert.ok(deployScript.includes("Database migrations are locked for the Drive Mental target"));
assert.ok(supabaseConfig.includes('project_id = "xvwbtxsryehozinshyfr"'));
assert.ok(deployScript.includes("--db-url"));
assert.ok(runtimeExample.includes('authMode: "supabase"'));
assert.ok(runtimeExample.includes('publicAppUrl: "https://drivemental.pages.dev"'));
assert.ok(runtimeExample.includes("supabasePublishableKey"));
assert.ok(runtimeExample.includes('paymentProvider: "hotmart"'));

assert.ok(workflow.includes("permissions:"));
assert.ok(workflow.includes("contents: read"));
assert.ok(workflow.includes("npm test"));
assert.ok(workflow.includes("xvwbtxsryehozinshyfr"));
assert.ok(workflow.includes("2026.12.15-xvwb-rc1"));
assert.ok(appSource.includes('COMPLETE_30D: "premium"'));
assert.ok(appSource.includes('ESSENTIAL_3D: "essential"'));
assert.ok(appSource.includes('["FREE_ACCESS", "ESSENTIAL_3D", "COMPLETE_30D"]'));
assert.ok(appSource.includes('CommercialPlanCard("ESSENTIAL_3D"'));
assert.ok(appSource.includes('CommercialPlanCard("COMPLETE_30D"'));
assert.ok(appSource.includes("function requestPublicLaunchConfig()"));
assert.ok(appSource.includes("checkout_active === true"));
assert.ok(appSource.includes("function hasFullAreaAccess()"));
assert.ok(appSource.includes('currentPlanId() === "essential"'));
assert.ok(appSource.includes("isFullPlan: hasFullAreaAccess()"));

console.log("supabase integration tests passed");
