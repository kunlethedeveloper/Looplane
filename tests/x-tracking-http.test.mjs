import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const require = createRequire(import.meta.url),
  sources = {};
for (const path of [
  "lib/domain",
  "server/core",
  "server/payment-validation",
  "server/tracking",
  "app/api/tracking/[[...action]]/route",
  "app/api/cron/x-tracking/route",
  "app/api/config/route",
  "lib/product",
]) {
  sources[path] = ts.transpileModule(
    await readFile(new URL(`../${path}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
}
function fixture(overrides = {}) {
  const env = {
    APP_URL: "https://looplane.test",
    NODE_ENV: "production",
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "public",
    SUPABASE_SECRET_KEY: "private-service-key",
    SECURITY_HMAC_KEY: "security-key-with-more-than-32-characters",
    X_TRACKING_ENABLED: "true",
    TWITTRAPI_API_KEY: "private-twitter-key",
    CRON_SECRET: "private-cron-secret-with-more-than-32-characters",
    ...overrides,
  };
  const calls = [],
    jar = new Map([
      ["ll_access", { value: "access" }],
      ["ll_refresh", { value: "refresh" }],
    ]);
  const state = {
    verified: true,
    validSession: true,
    dbError: null,
    version: 2,
    refreshStatus: "pending",
    workerStatus: "done",
  };
  const client = {
    auth: {
      setSession: async () => ({
        data: {
          user: {
            id: "alice-id",
            email_confirmed_at: state.verified ? "2026-01-01" : null,
          },
          session: { access_token: "access", refresh_token: "refresh" },
        },
        error: null,
      }),
    },
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "app_session" && !state.validSession)
        return { data: null, error: { message: "AUTH_REQUIRED" } };
      if (
        [
          "app_tracking",
          "app_tracking_admin",
          "app_tracking_refresh",
          "tracking_service",
        ].includes(name) &&
        state.dbError
      )
        return { data: null, error: state.dbError };
      return {
        error: null,
        data:
          name === "service_rate"
            ? true
            : name === "app_tracking" || name === "app_tracking_admin"
              ? { version: state.version, enrolled: true, enabled: true }
              : name === "app_tracking_refresh"
                ? {
                    status:
                      args.action === "begin"
                        ? state.refreshStatus
                        : state.workerStatus,
                    id: "1737ad64-64a6-4ed9-9de6-8b9b364e3316",
                  }
                : { ok: true },
      };
    },
  };
  const cache = {};
  function load(path) {
    if (cache[path]) return cache[path];
    const exports = {};
    cache[path] = exports;
    vm.runInNewContext(
      sources[path],
      {
        exports,
        process: { env },
        Request,
        Response,
        URL,
        Buffer,
        console: { error() {}, warn() {} },
        require: (name) => {
          if (name === "@supabase/supabase-js")
            return { createClient: () => client };
          if (name === "next/headers")
            return {
              cookies: async () => ({
                get: (name) => jar.get(name),
                set: (name, value) => jar.set(name, { value }),
              }),
            };
          if (name === "@/server/twittrapi.mjs")
            return {
              runTrackingSync: async ({ service, refreshId }) => {
                calls.push({ name: "sync", refreshId });
                await service("lease", { refresh_id: refreshId });
                return { status: state.workerStatus, requests: 2 };
              },
            };
          if (["@/lib/domain", "../lib/domain"].includes(name))
            return load("lib/domain");
          if (name === "@/lib/product") return load("lib/product");
          if (["@/server/core", "./core"].includes(name))
            return load("server/core");
          if (name === "@/server/tracking") return load("server/tracking");
          if (name === "./payment-validation")
            return load("server/payment-validation");
          return require(name);
        },
        fetch: async () => {
          throw new Error("No real network is allowed in route tests");
        },
      },
      { filename: path },
    );
    return exports;
  }
  const routes = load("app/api/tracking/[[...action]]/route"),
    cron = load("app/api/cron/x-tracking/route"),
    config = load("app/api/config/route");
  async function request(action, payload, origin = env.APP_URL) {
    const method = payload === undefined ? "GET" : "POST";
    const req = new Request(`${env.APP_URL}/api/tracking/${action}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(origin ? { Origin: origin } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const response = await routes[method](req, {
      params: Promise.resolve({ action: action.split("?")[0].split("/") }),
    });
    return { response, value: await response.json() };
  }
  return { env, calls, state, jar, request, cron, config };
}
test("tracking routes require verified, non-revoked sessions and protect writes from foreign origins", async () => {
  const f = fixture();
  assert.equal((await f.request("status")).response.status, 200);
  assert.equal(
    (await f.request("add", { handle: "alice" }, "https://other.test")).response
      .status,
    403,
  );
  f.state.verified = false;
  assert.equal((await f.request("queue")).response.status, 403);
  f.state.verified = true;
  f.state.validSession = false;
  assert.equal((await f.request("queue")).response.status, 401);
  f.jar.clear();
  assert.equal((await f.request("status")).response.status, 401);
});
test("tracking HTTP validation strips forged allowances and user IDs and never exposes provider keys", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.request("add", {
        handle: "@JoshDev",
        user_id: "other",
        limit: 100000,
        role: "admin",
      })
    ).response.status,
    200,
  );
  const call = f.calls.find((c) => c.name === "app_tracking");
  assert.deepEqual(Object.keys(call.args.payload), ["handle"]);
  assert.equal(call.args.payload.handle, "joshdev");
  assert.equal(
    (await f.request("add", { handle: "a OR from:b" })).response.status,
    422,
  );
  assert.equal((await f.request("queue?offset=-1")).response.status, 422);
  assert.equal(
    (await f.request("complete", { id: 9007199254740993 })).response.status,
    422,
  );
  const status = await f.request("status");
  assert.match(status.response.headers.get("cache-control"), /no-store/);
  const config = await (await f.config.GET()).text();
  assert.doesNotMatch(
    config + JSON.stringify(status.value),
    /private-twitter-key|private-service-key|private-cron-secret/,
  );
});
test("tracking enrollment/admin requests remain role-protected by the database", async () => {
  const f = fixture();
  f.state.dbError = { message: "ADMIN_REQUIRED" };
  assert.equal(
    (await f.request("admin", { action: "enroll", username: "alice" })).response
      .status,
    403,
  );
  assert.equal((await f.request("admin")).response.status, 403);
});
test("disabled imports and missing migrations give useful errors without a provider request", async () => {
  const f = fixture({ X_TRACKING_ENABLED: "false" });
  assert.equal((await f.request("status")).value.configured, false);
  assert.equal(
    (await f.request("add", { handle: "alice" })).response.status,
    503,
  );
  assert.equal(
    (await f.request("queue")).response.status,
    200,
    "cached posts stay readable while paid fetching is disabled",
  );
  f.state.dbError = { code: "PGRST202", message: "Missing RPC" };
  const result = await f.request("status");
  assert.equal(result.response.status, 503);
  assert.match(result.value.error, /database update is not installed/);
  assert.equal(
    f.calls.some((c) => c.name === "sync"),
    false,
  );
});
test("the retired cron always returns 410 without starting paid work, even with a former secret", async () => {
  const f = fixture();
  for (const authorization of [
    "",
    "Bearer wrong",
    "Bearer ",
    `Bearer ${f.env.CRON_SECRET}extra`,
    `Bearer ${"é".repeat(f.env.CRON_SECRET.length)}`,
  ]) {
    const response = await f.cron.GET(
      new Request(`${f.env.APP_URL}/api/cron/x-tracking`, {
        headers: { authorization },
      }),
    );
    assert.equal(response.status, 410);
  }
  assert.equal(f.calls.length, 0);
  const response = await f.cron.GET(
    new Request(`${f.env.APP_URL}/api/cron/x-tracking`, {
      headers: { authorization: `Bearer ${f.env.CRON_SECRET}` },
    }),
  );
  assert.equal(response.status, 410);
  assert.equal(f.calls.filter((c) => c.name === "sync").length, 0);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await f.cron.HEAD()).status, 410);
});
test("disabled or incomplete server configuration cannot start paid work even with the cron secret", async () => {
  for (const env of [
    { X_TRACKING_ENABLED: "false" },
    { TWITTRAPI_API_KEY: "" },
  ]) {
    const f = fixture(env);
    const response = await f.cron.GET(
      new Request(`${f.env.APP_URL}/api/cron/x-tracking`, {
        headers: { authorization: `Bearer ${f.env.CRON_SECRET}` },
      }),
    );
    assert.equal(response.status, 410);
    assert.equal(f.calls.length, 0);
  }
});
test("automatic sync is POST-only, same-origin, authenticated, and strips client-forged budget and scope", async () => {
  const f = fixture();
  assert.equal((await f.request("sync")).response.status, 405);
  assert.equal(
    (await f.request("sync", {}, "https://other.test")).response.status,
    403,
  );
  assert.equal(
    f.calls.some((c) => c.name === "sync"),
    false,
  );
  const result = await f.request("sync", {
    user_id: "other",
    accounts: ["other"],
    cost: 0,
    limit: 999999,
    refreshes: 1000,
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.value.status, "done");
  const call = f.calls.find((c) => c.name === "app_tracking_refresh");
  assert.equal(call.args.action, "begin");
  assert.deepEqual(Object.keys(call.args.payload), []);
  assert.equal(f.calls.filter((c) => c.name === "sync").length, 1);
  assert.equal(
    f.calls.find((c) => c.name === "sync").refreshId,
    "1737ad64-64a6-4ed9-9de6-8b9b364e3316",
  );
  assert.match(result.response.headers.get("cache-control"), /no-store/);
});
test("fresh caches, paused imports, daily limits and backoff never start a worker", async () => {
  for (const status of [
    "fresh",
    "paused",
    "daily_limit",
    "budget",
    "retry_later",
    "volume_limit",
  ]) {
    const f = fixture();
    f.state.refreshStatus = status;
    assert.equal((await f.request("sync", {})).value.status, status);
    assert.equal(
      f.calls.some((c) => c.name === "sync"),
      false,
    );
  }
  const disabled = fixture({ TWITTRAPI_API_KEY: "" });
  assert.equal((await disabled.request("sync", {})).response.status, 503);
  assert.equal(
    disabled.calls.some((c) => c.name === "sync"),
    false,
  );
});
test("a missing on-demand migration and an old status version fail visibly before paid work or admin mutations", async () => {
  const f = fixture();
  f.state.version = 1;
  assert.equal((await f.request("status")).response.status, 503);
  assert.equal(
    (await f.request("admin", { action: "toggle", enabled: true })).response
      .status,
    503,
  );
  assert.equal(
    f.calls.some(
      (c) => c.name === "app_tracking_admin" && c.args.action === "toggle",
    ),
    false,
  );
  f.state.dbError = { code: "PGRST202", message: "Missing RPC" };
  assert.equal((await f.request("sync", {})).response.status, 503);
  assert.equal(
    f.calls.some((c) => c.name === "sync"),
    false,
  );
});
