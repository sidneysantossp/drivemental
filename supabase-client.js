(function createDriveAstralSupabase(globalScope) {
  const SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.102.0/dist/umd/supabase.min.js";
  let clientPromise = null;
  let lifecycleDiagnosticSink = null;
  const lifecycleDiagnosticStatuses = new Set(["not_run", "success", "error", "skipped"]);

  function setLifecycleDiagnosticSink(sink) {
    lifecycleDiagnosticSink = typeof sink === "function" ? sink : null;
  }

  function emitLifecycleDiagnostic(event, payload = {}) {
    if (typeof lifecycleDiagnosticSink !== "function") {
      return;
    }
    const safePayload = { event };
    if (typeof payload.status === "string" && lifecycleDiagnosticStatuses.has(payload.status)) {
      safePayload.status = payload.status;
    }
    [
      "authenticated_user_present",
      "profile_row_present",
      "source_birth_present",
      "source_primary_area_present",
      "mapped_account_present",
      "mapped_birth_present",
      "mapped_primary_area_present",
    ].forEach((key) => {
      if (typeof payload[key] === "boolean") {
        safePayload[key] = payload[key];
      }
    });
    try {
      lifecycleDiagnosticSink(safePayload);
    } catch {
      // Diagnostic reporting must never affect the application flow.
    }
  }

  function config() {
    return globalScope.DriveAstralRuntimeConfig || {};
  }

  function authRedirectBase() {
    const currentOrigin = String(globalScope.location?.origin || "").trim().replace(/\/$/, "");
    if (/^https?:\/\//i.test(currentOrigin)) {
      return currentOrigin;
    }
    const configured = String(config().publicAppUrl || "").trim().replace(/\/$/, "");
    return /^https?:\/\//i.test(configured) ? configured : "";
  }

  function isEnabled() {
    const current = config();
    return current.authMode === "supabase"
      && Boolean(current.supabaseUrl)
      && Boolean(current.supabasePublishableKey);
  }

  function loadSdk() {
    if (globalScope.supabase && globalScope.supabase.createClient) {
      return Promise.resolve(globalScope.supabase);
    }

    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-supabase-sdk="true"]');
      if (existing) {
        existing.addEventListener("load", () => resolve(globalScope.supabase), { once: true });
        existing.addEventListener("error", () => reject(new Error("SUPABASE_SDK_LOAD_FAILED")), { once: true });
        return;
      }

      const script = document.createElement("script");
      script.src = SDK_URL;
      script.async = true;
      script.dataset.supabaseSdk = "true";
      script.addEventListener("load", () => resolve(globalScope.supabase), { once: true });
      script.addEventListener("error", () => reject(new Error("SUPABASE_SDK_LOAD_FAILED")), { once: true });
      document.head.appendChild(script);
    });
  }

  async function getClient() {
    if (!isEnabled()) {
      return null;
    }
    if (!clientPromise) {
      clientPromise = loadSdk().then((sdk) => sdk.createClient(
        config().supabaseUrl,
        config().supabasePublishableKey,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        },
      ));
    }
    return clientPromise;
  }

  function normalizeAccessPlanId(value) {
    const raw = String(value || "").trim();
    const code = raw.toUpperCase();
    const canonical = {
      COMPLETE_30D: "premium",
      ESSENTIAL_3D: "essential",
      FREE_ACCESS: "free",
    };
    return canonical[code] || raw.toLowerCase();
  }

  function activeAccessPlan(accessPlans) {
    const now = Date.now();
    const planWeight = {
      mentor: 30,
      guided: 30,
      premium: 20,
      monthly: 20,
      essential: 15,
      free: 10,
    };
    return (accessPlans || [])
      .filter((access) => {
        const status = String(access.status || "active").toLowerCase();
        const startsAt = access.starts_at ? Date.parse(access.starts_at) : null;
        const expiresAt = access.expires_at ? Date.parse(access.expires_at) : null;
        return ["active", "courtesy"].includes(status)
          && (!startsAt || Number.isNaN(startsAt) || startsAt <= now)
          && (!expiresAt || Number.isNaN(expiresAt) || expiresAt > now);
      })
      .sort((left, right) => (
        (planWeight[normalizeAccessPlanId(right.plan_id)] || 0)
        - (planWeight[normalizeAccessPlanId(left.plan_id)] || 0)
      ))[0] || null;
  }

  function accountFrom(user, profile, accessPlans = [], hasFirstReading = false) {
    if (!user) {
      return null;
    }
    const activeAccess = activeAccessPlan(accessPlans);
    return {
      id: user.id,
      email: user.email || profile?.email || "",
      name: profile?.display_name || user.user_metadata?.display_name || "",
      birth: profile?.birth_date || "",
      primaryAreaId: profile?.primary_area_id || "",
      onboardingComplete: Boolean(profile?.birth_date && profile?.primary_area_id && hasFirstReading),
      accessMode: "supabase",
      planId: normalizeAccessPlanId(activeAccess?.plan_id || "free"),
      accessPlans,
    };
  }

  async function loadCurrentAccessPlans(userId) {
    const client = await getClient();
    if (!client || !userId) {
      return [];
    }
    const { data, error } = await client
      .from("user_access_plans")
      .select("assignment_id,user_id,plan_id,status,starts_at,expires_at,updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });
    if (error) {
      return [];
    }
    return data || [];
  }

  async function getAccount() {
    const client = await getClient();
    if (!client) {
      emitLifecycleDiagnostic("auth_get_user", { status: "skipped", authenticated_user_present: false });
      return null;
    }

    let user = null;
    if (typeof lifecycleDiagnosticSink === "function") {
      const { data: userData, error: userError } = await client.auth.getUser();
      emitLifecycleDiagnostic("auth_get_user", {
        status: userError ? "error" : "success",
        authenticated_user_present: Boolean(userData?.user),
      });
      if (userError) {
        throw userError;
      }
      user = userData?.user || null;
    } else {
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      user = sessionError ? null : sessionData.session?.user || null;
    }

    if (!user) {
      emitLifecycleDiagnostic("auth_get_user", { status: "success", authenticated_user_present: false });
      return null;
    }

    let profile;
    let profileError;
    try {
      ({ data: profile, error: profileError } = await client
        .from("profiles")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle());
    } catch (error) {
      emitLifecycleDiagnostic("profile_query", { status: "error", profile_row_present: false });
      throw error;
    }
    emitLifecycleDiagnostic("profile_query", {
      status: profileError ? "error" : "success",
      profile_row_present: Boolean(profile),
    });
    if (profileError) {
      throw profileError;
    }
    emitLifecycleDiagnostic("profile_source", {
      source_birth_present: Boolean(profile?.birth_date),
      source_primary_area_present: Boolean(profile?.primary_area_id),
    });

    const [accessPlans, firstReading] = await Promise.all([
      loadCurrentAccessPlans(user.id),
      loadLatestFirstReading(),
    ]);
    const account = accountFrom(user, profile, accessPlans, Boolean(firstReading));
    emitLifecycleDiagnostic("account_mapping", {
      mapped_account_present: Boolean(account),
      mapped_birth_present: Boolean(account?.birth),
      mapped_primary_area_present: Boolean(account?.primaryAreaId),
    });
    return account;
  }

  async function signUp({ name, email, password, privacyVersion, termsVersion }) {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const acceptedAt = new Date().toISOString();
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${authRedirectBase()}/login`,
        data: {
          display_name: name,
          privacy_version: privacyVersion,
          terms_version: termsVersion,
          consent_accepted_at: acceptedAt,
        },
      },
    });
    if (error) {
      throw error;
    }
    return {
      requiresEmailConfirmation: !data.session,
      account: data.session ? await getAccount() : null,
    };
  }

  async function signIn({ email, password }) {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      throw error;
    }
    return getAccount();
  }

  async function signOut() {
    const client = await getClient();
    if (client) {
      await client.auth.signOut();
    }
  }

  async function resetPassword(email) {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: `${authRedirectBase()}/login?recovery=1`,
    });
    if (error) {
      throw error;
    }
  }

  async function updatePassword(password) {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const { error } = await client.auth.updateUser({ password });
    if (error) {
      throw error;
    }
  }

  async function updateProfile({ name, birth, primaryAreaId }) {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const { error } = await client
      .from("profiles")
      .update({
        display_name: name,
        birth_date: birth || null,
        primary_area_id: primaryAreaId || null,
      })
      .eq("user_id", userData.user.id);
    if (error) {
      throw error;
    }
    return getAccount();
  }

  function readingEntryFromRow(row) {
    return row && row.payload && row.payload.historyEntry ? row.payload.historyEntry : null;
  }

  async function loadLatestFirstReading() {
    const client = await getClient();
    if (!client) {
      return null;
    }
    const { data, error } = await client
      .from("readings")
      .select("payload")
      .eq("reading_type", "first-reading")
      .eq("reading_status", "completed")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return readingEntryFromRow(data);
  }

  async function loadReadingById(readingId) {
    const client = await getClient();
    if (!client || !readingId) {
      return null;
    }
    const { data, error } = await client
      .from("readings")
      .select("payload")
      .eq("idempotency_key", readingId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return readingEntryFromRow(data);
  }

  async function findFirstReading({ areaId, readingDate, engineVersion }) {
    const client = await getClient();
    if (!client) {
      return null;
    }
    const { data, error } = await client
      .from("readings")
      .select("payload")
      .eq("reading_type", "first-reading")
      .eq("focus_area_id", areaId)
      .eq("reading_date", readingDate)
      .eq("engine_version", engineVersion)
      .eq("reading_status", "completed")
      .maybeSingle();
    if (error) {
      throw error;
    }
    return readingEntryFromRow(data);
  }

  async function findReadingForCycle({
    areaId,
    readingDate,
    engineVersion,
    readingType = "",
  }) {
    const client = await getClient();
    if (!client) {
      return null;
    }
    let query = client
      .from("readings")
      .select("payload")
      .eq("focus_area_id", areaId)
      .eq("reading_date", readingDate)
      .eq("engine_version", engineVersion)
      .eq("reading_status", "completed");
    if (readingType) {
      query = query.eq("reading_type", readingType);
    }
    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return readingEntryFromRow(data);
  }

  async function saveReading(entry) {
    const client = await getClient();
    if (!client) {
      return;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const reading = entry.readingSnapshot || {};
    const payload = {
      user_id: userData.user.id,
      idempotency_key: entry.readingId,
      reading_type: entry.readingType || "consultation",
      reading_status: entry.readingStatus || "completed",
      focus_area_id: entry.areaId || "general",
      birth_date: entry.inputSnapshot?.birthDate,
      reading_date: reading?.input?.current_date?.value || entry.date,
      engine_version: reading?.engine?.version || "unknown",
      knowledge_version: entry.contentVersion || "unknown",
      payload: {
        reading,
        historyEntry: entry,
      },
    };
    const { data, error } = await client
      .from("readings")
      .insert(payload)
      .select("payload")
      .single();
    if (error && error.code === "23505") {
      const existing = await findReadingForCycle({
        areaId: payload.focus_area_id,
        readingDate: payload.reading_date,
        engineVersion: payload.engine_version,
        readingType: payload.reading_type,
      }) || await loadReadingById(entry.readingId);
      if (existing) return existing;
    }
    if (error) {
      throw error;
    }
    return readingEntryFromRow(data) || entry;
  }

  async function loadCloudState() {
    const client = await getClient();
    if (!client) {
      return { history: [], timelineEvents: [] };
    }
    const [{ data: readings, error: readingsError }, { data: timeline, error: timelineError }] = await Promise.all([
      client
        .from("readings")
        .select("payload")
        .order("created_at", { ascending: false })
        .limit(8),
      client
        .from("timeline_events")
        .select("*")
        .order("event_date", { ascending: false }),
    ]);
    if (readingsError || timelineError) {
      throw readingsError || timelineError;
    }
    return {
      history: (readings || [])
        .map((item) => item.payload?.historyEntry)
        .filter(Boolean),
      timelineEvents: (timeline || []).map((item) => ({
        eventId: item.event_id,
        schemaVersion: "cosmic-timeline-event-v1",
        createdAt: item.created_at,
        title: item.title,
        eventDate: item.event_date,
        category: item.category,
        note: item.note,
        coordinatesSnapshot: item.coordinates?.coordinatesSnapshot || {},
        relationToPersonalKin: item.coordinates?.relationToPersonalKin || null,
        engineVersion: item.coordinates?.engineVersion || "",
      })),
    };
  }

  async function saveTimelineEvent(event) {
    const client = await getClient();
    if (!client) {
      return;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const { error } = await client.from("timeline_events").upsert({
      event_id: event.eventId,
      user_id: userData.user.id,
      title: event.title,
      event_date: event.eventDate,
      category: event.category,
      note: event.note || "",
      coordinates: {
        coordinatesSnapshot: event.coordinatesSnapshot,
        relationToPersonalKin: event.relationToPersonalKin,
        engineVersion: event.engineVersion,
      },
    });
    if (error) {
      throw error;
    }
  }

  async function saveJourneyProgress(progress) {
    const client = await getClient();
    if (!client || !progress) {
      return;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const { error } = await client.from("journey_progress").upsert({
      user_id: userData.user.id,
      context_key: progress.contextKey,
      start_date: progress.startDate,
      completed_days: progress.completedDays,
    });
    if (error) {
      throw error;
    }
  }

  async function saveProtocolProgress(progress) {
    const client = await getClient();
    if (!client || !progress) {
      return;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const { error } = await client.from("protocol_progress").upsert({
      user_id: userData.user.id,
      practice_date: progress.date,
      completed_moments: progress.completed,
    });
    if (error) {
      throw error;
    }
  }

  async function loadProgress({ contextKey, date }) {
    const client = await getClient();
    if (!client) {
      return { journey: null, protocol: null };
    }
    const [{ data: journey, error: journeyError }, { data: protocol, error: protocolError }] = await Promise.all([
      contextKey
        ? client
          .from("journey_progress")
          .select("*")
          .eq("context_key", contextKey)
          .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      client
        .from("protocol_progress")
        .select("*")
        .eq("practice_date", date)
        .maybeSingle(),
    ]);
    if (journeyError || protocolError) {
      throw journeyError || protocolError;
    }
    return {
      journey: journey
        ? {
          contextKey: journey.context_key,
          startDate: journey.start_date,
          completedDays: journey.completed_days || [],
        }
        : null,
      protocol: protocol
        ? {
          date: protocol.practice_date,
          completed: protocol.completed_moments || [],
        }
        : null,
    };
  }

  async function getAdminRole() {
    const client = await getClient();
    if (!client) {
      return null;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }
    const { data, error } = await client
      .from("admin_roles")
      .select("role,is_active")
      .eq("user_id", userData.user.id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return data?.role || null;
  }

  async function getPublicLaunchConfig() {
    const client = await getClient();
    if (!client) {
      return { settings: {}, plans: [] };
    }
    const { data, error } = await client.rpc("get_public_launch_config");
    if (error) {
      throw error;
    }
    return data && typeof data === "object" ? data : { settings: {}, plans: [] };
  }

  async function loadAdminSettings() {
    const client = await getClient();
    if (!client) {
      return {};
    }
    const { data, error } = await client
      .from("app_settings")
      .select("setting_key,setting_value");
    if (error) {
      throw error;
    }
    return (data || []).reduce((settings, item) => {
      settings[item.setting_key] = item.setting_value || {};
      return settings;
    }, {});
  }

  async function saveAdminSettings(settings) {
    const client = await getClient();
    if (!client) {
      return;
    }
    const updates = Object.entries(settings || {}).map(([settingKey, settingValue]) => (
      client
        .from("app_settings")
        .update({ setting_value: settingValue })
        .eq("setting_key", settingKey)
    ));
    const results = await Promise.all(updates);
    const failed = results.find((result) => result.error);
    if (failed) {
      throw failed.error;
    }
  }

  async function listAdminUsers() {
    const client = await getClient();
    if (!client) {
      return { profiles: [], accessPlans: [] };
    }
    const [profilesResult, accessResult] = await Promise.all([
      client
        .from("profiles")
        .select("user_id,email,display_name,birth_date,primary_area_id,created_at,updated_at")
        .order("created_at", { ascending: false })
        .limit(100),
      client
        .from("user_access_plans")
        .select("assignment_id,user_id,plan_id,status,starts_at,expires_at,updated_at")
        .order("updated_at", { ascending: false }),
    ]);
    if (profilesResult.error) {
      throw profilesResult.error;
    }
    if (accessResult.error) {
      throw accessResult.error;
    }
    return {
      profiles: profilesResult.data || [],
      accessPlans: accessResult.data || [],
    };
  }

  async function listAdminPlans() {
    const client = await getClient();
    if (!client) {
      return [];
    }
    const { data, error } = await client
      .from("plan_catalog")
      .select("plan_id,code,public_name,display_name,badge,price_cents,price_label,currency,billing_type,billing_label,description,cta_text,checkout_url,checkout_active,purchasable,active,visible,is_visible,sort_order,display_order,features,updated_at")
      .order("sort_order", { ascending: true });
    if (error) {
      throw error;
    }
    return data || [];
  }

  async function saveAdminPlan(plan) {
    const client = await getClient();
    if (!client) {
      return;
    }
    const { error } = await client
      .from("plan_catalog")
      .upsert(plan, { onConflict: "plan_id" });
    if (error) {
      throw error;
    }
  }

  async function assignAdminUserPlan(access) {
    const client = await getClient();
    if (!client) {
      return;
    }
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError || !userData.user) {
      throw userError || new Error("AUTH_REQUIRED");
    }

    const planCode = String(access.plan_id || "").trim().toUpperCase();
    const allowedPlanCodes = new Set(["FREE_ACCESS", "ESSENTIAL_3D", "COMPLETE_30D"]);
    if (!allowedPlanCodes.has(planCode)) {
      throw new Error("ACCESS_PLAN_NOT_SUPPORTED");
    }

    const statusInput = String(access.status || "active").toLowerCase();
    const targetStatus = {
      active: "active",
      paused: "suspended",
      expired: "expired",
      canceled: "cancelled",
      courtesy: "active",
    }[statusInput];
    if (!targetStatus) {
      throw new Error("ACCESS_STATUS_NOT_SUPPORTED");
    }

    const startsAt = access.starts_at || new Date().toISOString();
    const endsAt = access.expires_at || (
      planCode === "COMPLETE_30D" && ["active", "courtesy"].includes(statusInput)
        ? new Date(Date.parse(startsAt) + (30 * 24 * 60 * 60 * 1000)).toISOString()
        : null
    );
    const source = statusInput === "courtesy" ? "courtesy" : "manual";
    const reason = String(access.notes || "Acesso atualizado manualmente pelo painel Drive Mental").trim();

    if (planCode === "COMPLETE_30D" && ["active", "courtesy"].includes(statusInput) && !endsAt) {
      throw new Error("ACCESS_END_DATE_REQUIRED");
    }

    const { data: previousAccess, error: previousError } = await client
      .from("user_access_plans")
      .select("assignment_id,user_id,plan_id,status,source,starts_at,expires_at")
      .eq("user_id", access.user_id)
      .eq("plan_id", planCode)
      .maybeSingle();
    if (previousError) {
      throw previousError;
    }

    const { error } = await client.rpc("admin_save_access_action", {
      p_action: {
        mode: "grant",
        user_id: access.user_id,
        plan_code: planCode,
        source,
        status: targetStatus,
        starts_at: startsAt,
        ends_at: endsAt,
        reason,
      },
      p_previous_access: previousAccess || {},
    });
    if (error) {
      throw error;
    }
  }

  async function deleteAccount() {
    const client = await getClient();
    if (!client) {
      throw new Error("SUPABASE_NOT_CONFIGURED");
    }
    const { error } = await client.functions.invoke("delete-account", {
      body: { confirmation: true },
    });
    if (error) {
      throw error;
    }
    await client.auth.signOut({ scope: "local" });
  }

  globalScope.DriveAstralSupabase = Object.freeze({
    isEnabled,
    setLifecycleDiagnosticSink,
    getClient,
    getAccount,
    loadCurrentAccessPlans,
    signUp,
    signIn,
    signOut,
    resetPassword,
    updatePassword,
    updateProfile,
    saveReading,
    loadReadingById,
    findFirstReading,
    findReadingForCycle,
    loadLatestFirstReading,
    loadCloudState,
    saveTimelineEvent,
    saveJourneyProgress,
    saveProtocolProgress,
    loadProgress,
    getAdminRole,
    getPublicLaunchConfig,
    loadAdminSettings,
    saveAdminSettings,
    listAdminUsers,
    listAdminPlans,
    saveAdminPlan,
    assignAdminUserPlan,
    deleteAccount,
  });
})(window);
