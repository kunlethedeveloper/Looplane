import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = {};
for (const path of [
  "lib/domain",
  "lib/product",
  "server/payment-validation",
  "server/core",
  "app/api/[...path]/route",
  "app/api/config/route",
]) {
  source[path] = ts.transpileModule(
    await readFile(new URL(`../${path}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
}

// Execute the real routes AND core middleware. Only external provider I/O and
// Next's request cookie store are substituted; validation, CSRF, sessions,
// recovery grants, rate-limit handling and error responses execute unchanged.
function fixture(overrides = {}) {
  const env = {
    APP_URL: "https://looplane.test",
    NODE_ENV: "production",
    ALLOW_SIGNUPS: "true",
    CAPTCHA_SITE_KEY: "test-site",
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_PUBLISHABLE_KEY: "test-public",
    SUPABASE_SECRET_KEY: "test-server",
    SECURITY_HMAC_KEY: "test-only-secret-32-characters-long",
    ...overrides,
  };
  const calls = [];
  const cookies = new Map([
    ["ll_access", { value: "test-access" }],
    ["ll_refresh", { value: "test-refresh" }],
  ]);
  const state = {
    user: {
      id: "test-user",
      email: "alice@example.test",
      email_confirmed_at: "2026-10-01T00:00:00Z",
      phone: "",
      phone_confirmed_at: null,
    },
    session: { access_token: "test-access", refresh_token: "test-refresh" },
    authError: null,
    allowed: true,
    access: {
      state: "free_beta",
      policy: "free_beta",
      allowed: true,
      ends_at: null,
    },
  };
  const auth = {};
  for (const name of [
    "signUp",
    "signInWithPassword",
    "verifyOtp",
    "setSession",
    "updateUser",
    "resetPasswordForEmail",
    "resend",
  ]) {
    auth[name] = async (...args) => {
      calls.push({ name, args });
      return {
        data: { session: state.session, user: state.user },
        error: state.authError,
      };
    };
  }
  auth.admin = {
    signOut: async (...args) => {
      calls.push({ name: "signOut", args });
      return { error: null };
    },
  };
  const client = {
    auth,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return {
        error: null,
        data:
          name === "service_rate"
            ? state.allowed
            : name === "app_snapshot"
              ? {
                  profile: { id: state.user.id },
                  access: state.access,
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
      source[path],
      {
        exports,
        process: { env },
        console,
        Request,
        Response,
        URL,
        Buffer,
        require: (name) => {
          if (name === "@supabase/supabase-js")
            return { createClient: () => client };
          if (name === "next/headers")
            return {
              cookies: async () => ({
                get: (key) => cookies.get(key),
                set: (key, value, options) =>
                  cookies.set(key, { value, ...options }),
              }),
            };
          if (name === "@/server/paystack")
            return {
              webhook: async () => ({ ok: true }),
              checkout: async (...args) => {
                calls.push({ name: "checkout", args });
                return { url: "https://checkout.paystack.com/test-checkout" };
              },
              verifyPayment: async (...args) => {
                calls.push({ name: "verifyPayment", args });
                return { ok: true };
              },
            };
          if (["@/lib/domain", "../lib/domain"].includes(name))
            return load("lib/domain");
          if (["@/lib/product", "../lib/product"].includes(name))
            return load("lib/product");
          if (name === "./payment-validation")
            return load("server/payment-validation");
          if (name === "@/server/core") return load("server/core");
          return require(name);
        },
      },
      { filename: path },
    );
    return exports;
  }
  const route = load("app/api/[...path]/route"),
    config = load("app/api/config/route");
  async function request(path, body, origin = env.APP_URL) {
    const method = body === undefined ? "GET" : "POST";
    const headers = { "Content-Type": "application/json" };
    if (origin) headers.Origin = origin;
    const response = await route[method](
      new Request(`${env.APP_URL}/api/${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { params: Promise.resolve({ path: path.split("/") }) },
    );
    return { response, value: await response.json() };
  }
  return { env, calls, cookies, state, request, config };
}
const signup = {
  name: "Alice",
  username: "alice",
  email: " Alice@Example.test ",
  password: "long-test-password",
  captchaToken: "test-token",
};

test("free beta rejects checkout and management even with keys, forged prices or old clients", async () => {
  const f = fixture({
    PAYSTACK_SECRET_KEY: "sk_live_test_fixture_only",
    PAYSTACK_CREATOR_PLAN_CODE: "PLN_fixture",
  });
  for (const path of ["billing/checkout", "billing/manage"]) {
    for (const paymentKind of ["transfer", "subscription", "cash"]) {
      const result = await f.request(path, {
        paymentKind,
        user_id: "forged",
        amount: 1,
      });
      assert.equal(result.response.status, 410);
      assert.match(result.value.error, /free during beta/);
    }
  }
  assert.equal(
    f.calls.some((c) => ["checkout", "manage"].includes(c.name)),
    false,
  );
  assert.equal(
    f.calls.some(
      (c) => c.name === "app_command" && c.args.operation === "billing_check",
    ),
    false,
  );
  assert.equal(
    (await f.request("billing/checkout", {}, "https://other.test")).response
      .status,
    403,
  );
  f.cookies.clear();
  assert.equal((await f.request("billing/checkout", {})).response.status, 401);
});

test("free beta config never advertises payments and does not expose provider secrets", async () => {
  const f = fixture({
    PAYSTACK_SECRET_KEY: "sk_live_secret",
    PAYSTACK_CREATOR_PLAN_CODE: "PLN_paid",
  });
  const config = await (await f.config.GET()).json();
  assert.equal(config.accessMode, "free_beta");
  assert.equal(config.payments, false);
  assert.doesNotMatch(
    JSON.stringify(config),
    /sk_live_secret|PLN_paid|test-server/,
  );
});

test("retired trial and billing-check commands cannot call a database grant", async () => {
  const f = fixture();
  for (const op of ["trial", "billing_check"])
    assert.equal((await f.request("command", { op })).response.status, 410);
  assert.equal(
    f.calls.some((c) => c.name === "app_command"),
    false,
  );
});

test("a missing free-beta database migration fails visibly instead of showing a paid lock", async () => {
  const f = fixture();
  f.state.access = { state: "expired", allowed: false };
  const result = await f.request("workspace");
  assert.equal(result.response.status, 503);
  assert.match(result.value.error, /free beta update is not installed/);
});

test("payment verification always binds the reference to the authenticated account", async () => {
  const f = fixture();
  const r = await f.request("billing/verify", {
    reference: "ll-example",
    user_id: "forged",
  });
  assert.equal(r.response.status, 200);
  assert.deepEqual(
    [...f.calls.find((c) => c.name === "verifyPayment").args],
    ["ll-example", "test-user"],
  );
});

test("email-only signup submits only approved metadata and leaves verification to email", async () => {
  const f = fixture();
  const { response, value } = await f.request("auth/signup", {
    ...signup,
    phone: "forged",
    role: "admin",
    trial: true,
  });
  assert.equal(response.status, 200);
  assert.equal(value.redirect, "/verify-email");
  const p = f.calls.find((c) => c.name === "signUp").args[0];
  assert.equal(p.email, "alice@example.test");
  assert.equal("phone" in p, false);
  assert.deepEqual(Object.keys(p.options.data).sort(), ["name", "username"]);
  assert.equal(p.options.captchaToken, "test-token");
  assert.equal(p.options.emailRedirectTo, "https://looplane.test/verify-email");
});

test("production registration fails closed without CAPTCHA configuration or a token", async () => {
  for (const [env, input, status] of [
    [{ CAPTCHA_SITE_KEY: "" }, signup, 503],
    [{ ALLOW_SIGNUPS: "false" }, signup, 503],
    [{}, { ...signup, captchaToken: "" }, 422],
  ]) {
    const f = fixture(env);
    assert.equal(
      (await f.request("auth/signup", input)).response.status,
      status,
    );
    assert.equal(
      f.calls.some((c) => c.name === "signUp"),
      false,
    );
  }
  const closed = fixture({ CAPTCHA_SITE_KEY: "" });
  assert.equal(
    (await (await closed.config.GET()).json()).signupsEnabled,
    false,
  );
  const open = fixture();
  assert.equal((await (await open.config.GET()).json()).signupsEnabled, true);
});

test("provider rejection and rate limiting cannot produce signup success", async () => {
  const rejected = fixture();
  rejected.state.authError = { message: "CAPTCHA failed" };
  assert.equal(
    (await rejected.request("auth/signup", signup)).response.status,
    422,
  );
  const throttled = fixture();
  throttled.state.allowed = false;
  const result = await throttled.request("auth/signup", signup);
  assert.equal(result.response.status, 429);
  assert.equal(result.response.headers.get("retry-after"), "60");
  assert.equal(
    throttled.calls.some((c) => c.name === "signUp"),
    false,
  );
});

test("verified email login goes to the app without a phone and saves secure cookies", async () => {
  const f = fixture();
  const { response, value } = await f.request("auth/login", {
    email: "alice@example.test",
    password: signup.password,
    captchaToken: "token",
  });
  assert.equal(response.status, 200);
  assert.equal(value.redirect, "/app");
  const cookie = f.cookies.get("ll_access");
  assert.equal(cookie.httpOnly, true);
  assert.equal(cookie.secure, true);
  assert.equal(cookie.sameSite, "lax");
});

test("email verification redirects to the app, and invalid links never succeed", async () => {
  const f = fixture();
  assert.equal(
    (
      await f.request("auth/verify-email", {
        token_hash: "a-valid-test-hash",
        type: "email",
      })
    ).value.redirect,
    "/app",
  );
  f.state.authError = { message: "Expired" };
  assert.equal(
    (
      await f.request("auth/verify-email", {
        token_hash: "a-valid-test-hash",
        type: "email",
      })
    ).response.status,
    401,
  );
});

test("verified email is sufficient for workspace; account responses omit phone data", async () => {
  const f = fixture();
  assert.equal((await f.request("workspace")).value.access.allowed, true);
  assert.deepEqual((await f.request("account")).value, {
    email: "alice@example.test",
    verified: true,
  });
  f.state.user.email_confirmed_at = null;
  assert.equal((await f.request("workspace")).value.redirect, "/verify-email");
});

test("retired SMS endpoints return 410 without contacting an auth or SMS provider", async () => {
  const f = fixture();
  for (const path of ["auth/phone/send", "auth/phone/verify"]) {
    assert.equal(
      (await f.request(path, { phone: "+2348123456789", token: "123456" }))
        .response.status,
      410,
    );
  }
  assert.equal(f.calls.length, 0);
});

test("missing sessions and foreign origins remain blocked", async () => {
  const f = fixture();
  f.cookies.clear();
  assert.equal((await f.request("workspace")).response.status, 401);
  assert.equal(
    (await f.request("auth/signup", signup, "https://evil.test")).response
      .status,
    403,
  );
  assert.equal(
    (await f.request("auth/signup", signup, "")).response.status,
    403,
  );
  assert.equal(f.calls.length, 0);
});

test("removing phone verification preserves the signed password recovery flow", async () => {
  const f = fixture();
  assert.equal(
    (await f.request("auth/reset", { password: "new-test-password" })).response
      .status,
    403,
  );
  assert.equal(
    f.calls.some((c) => c.name === "updateUser"),
    false,
  );
  const verify = await f.request("auth/verify-email", {
    token_hash: "test-recovery-hash",
    type: "recovery",
  });
  assert.equal(verify.value.redirect, "/reset-password");
  assert.ok(f.cookies.get("ll_recovery").value);
  const reset = await f.request("auth/reset", {
    password: "new-test-password",
  });
  assert.equal(reset.response.status, 200);
  assert.equal(reset.value.redirect, "/login");
  assert.equal(f.calls.find((c) => c.name === "signOut").args[1], "global");
  assert.equal(f.cookies.get("ll_access").value, "");
});
