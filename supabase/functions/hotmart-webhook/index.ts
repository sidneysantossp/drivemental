import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_BODY_BYTES = 256 * 1024;
const ALLOWED_VERSION = "2.0.0";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hotmart-hottok",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

async function secureEquals(left: string, right: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const a = new Uint8Array(leftHash);
  const b = new Uint8Array(rightHash);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a[index] ^ b[index];
  }
  return difference === 0;
}

function env(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  const hottok = env("HOTMART_HOTTOK");
  const suppliedToken = (request.headers.get("X-HOTMART-HOTTOK") || "").trim();
  if (!hottok || !suppliedToken || !(await secureEquals(suppliedToken, hottok))) {
    return jsonResponse({ error: "unauthorized_webhook" }, 401);
  }

  const supabaseUrl = env("SUPABASE_URL");
  const serviceRoleKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const essentialProductId = env("HOTMART_PRODUCT_ESSENTIAL_ID");
  const completeProductId = env("HOTMART_PRODUCT_COMPLETE_ID");
  if (!supabaseUrl || !serviceRoleKey || !essentialProductId || !completeProductId) {
    return jsonResponse({ error: "webhook_configuration_incomplete" }, 503);
  }
  if (essentialProductId === completeProductId) {
    return jsonResponse({ error: "hotmart_product_mapping_invalid" }, 503);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "payload_too_large" }, 413);
  }

  let event: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "invalid_payload" }, 400);
    }
    event = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  const eventId = typeof event.id === "string" ? event.id.trim() : "";
  const eventType = typeof event.event === "string" ? event.event.trim().toUpperCase() : "";
  if (!eventId || eventId.length > 160 || !/^[A-Za-z0-9._:-]+$/.test(eventId)) {
    return jsonResponse({ error: "invalid_event_id" }, 400);
  }
  if (event.version !== ALLOWED_VERSION) {
    return jsonResponse({ error: "unsupported_webhook_version" }, 400);
  }
  if (!eventType || eventType.length > 80) {
    return jsonResponse({ error: "invalid_event_type" }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("process_hotmart_webhook_event", {
    p_event: event,
    p_essential_product_id: essentialProductId,
    p_complete_product_id: completeProductId,
  });

  if (error) {
    // Keep logs free of buyer data, HOTTOK and raw webhook payload.
    console.error(JSON.stringify({
      service: "hotmart-webhook",
      event: "processing_failed",
      event_id: eventId,
      event_type: eventType,
      code: error.code || "RPC_ERROR",
    }));
    return jsonResponse({ error: "event_processing_failed", event_id: eventId }, 500);
  }

  const result = data && typeof data === "object" ? data as Record<string, unknown> : {};
  console.info(JSON.stringify({
    service: "hotmart-webhook",
    event: "processed",
    event_id: eventId,
    event_type: eventType,
    result_status: String(result.status || "unknown"),
  }));

  return jsonResponse({
    received: true,
    event_id: eventId,
    status: String(result.status || "accepted"),
  }, 200);
});
