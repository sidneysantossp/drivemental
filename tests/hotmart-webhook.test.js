const assert = require("assert");
const fs = require("fs");

const migration = fs.readFileSync(
  "supabase/migrations/202612160001_hotmart_webhook_engine.sql",
  "utf8",
);
const functionSource = fs.readFileSync(
  "supabase/functions/hotmart-webhook/index.ts",
  "utf8",
);
const config = fs.readFileSync("supabase/config.toml", "utf8");
const app = fs.readFileSync("app.js", "utf8");

assert.ok(migration.includes("create table if not exists public.payment_webhook_events"));
assert.ok(migration.includes("unique (provider, provider_event_id)"));
assert.ok(migration.includes("payment_webhook_events_unmatched_email_idx"));
assert.ok(migration.includes("alter table public.payment_webhook_events enable row level security"));
assert.ok(migration.includes("revoke all on public.payment_webhook_events from anon, authenticated"));
assert.ok(migration.includes("grant all on public.payment_webhook_events to service_role"));
assert.ok(migration.includes("grant execute on function public.process_hotmart_webhook_event(jsonb, text, text) to service_role"));
assert.ok(migration.includes("SERVICE_ROLE_REQUIRED"));
assert.ok(migration.includes("PURCHASE_APPROVED"));
assert.ok(migration.includes("SUBSCRIPTION_CANCELLATION"));
assert.ok(migration.includes("PURCHASE_REFUNDED"));
assert.ok(migration.includes("PURCHASE_CHARGEBACK"));
assert.ok(migration.includes("duplicate_transaction"));
assert.ok(migration.includes("unmatched_user"));
assert.ok(migration.includes("process_unmatched_hotmart_events_for_new_user"));
assert.ok(migration.includes("financial_transactions_status_check"));
assert.ok(migration.includes("alter column created_by drop not null"));
assert.ok(migration.includes("financial_transactions_created_by_fkey"));
assert.ok(migration.includes("net_amount_reconciled"));
assert.ok(migration.includes("offer_amount_value <> plan_row.price_cents"));
assert.ok(migration.includes("purchase,price"));
assert.ok(migration.includes("and not is_renewal_value"));
assert.ok(migration.includes("least(public.user_access_plans.starts_at, excluded.starts_at)"));
assert.ok(migration.includes("external_order_id = order_row.id::text"));
assert.ok(migration.includes("cancel_at_period_end = true"));
assert.ok(migration.includes("metadata ->> 'subscriber_code' = subscriber_code_value"));
assert.ok(migration.includes("id = subscription_id_value"));
assert.ok(!migration.includes("grant execute on function public.apply_hotmart_approved_purchase"));

assert.ok(functionSource.includes('request.headers.get("X-HOTMART-HOTTOK")'));
assert.ok(functionSource.includes('env("HOTMART_HOTTOK")'));
assert.ok(functionSource.includes('env("SUPABASE_SERVICE_ROLE_KEY")'));
assert.ok(functionSource.includes('env("HOTMART_PRODUCT_ESSENTIAL_ID")'));
assert.ok(functionSource.includes('env("HOTMART_PRODUCT_COMPLETE_ID")'));
assert.ok(functionSource.includes("Deno.env.get(name)"));
assert.ok(functionSource.includes("crypto.subtle.digest"));
assert.ok(functionSource.includes("MAX_BODY_BYTES"));
assert.ok(functionSource.includes('event.version !== ALLOWED_VERSION'));
assert.ok(functionSource.includes('supabase.rpc("process_hotmart_webhook_event"'));
assert.ok(!functionSource.includes("console.log(rawBody"));
assert.ok(!functionSource.includes("console.log(hottok"));
assert.ok(config.includes("[functions.hotmart-webhook]"));
assert.ok(config.includes("verify_jwt = false"));

assert.ok(app.includes("function planCheckoutIsEnabled(plan)"));
assert.ok(app.includes("function parsePriceLabelToCents(value)"));
assert.ok(app.includes("price_cents: parsePriceLabelToCents(priceLabel)"));
assert.ok(app.includes("Para ativar a compra, informe uma URL HTTPS"));
assert.ok(app.includes("state.publicPlansLoaded && !publishedPlan"));
assert.ok(app.includes("state.authenticated"));
assert.ok(app.includes("state.account.email"));
assert.ok(app.includes("checkout_active === true"));
assert.ok(app.includes("No checkout, use este mesmo e-mail:"));

console.log("hotmart webhook tests passed");
