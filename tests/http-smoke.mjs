// Run after `pnpm build:next`: node tests/http-smoke.mjs
// Starts an isolated production server with no live auth/payment credentials.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const port = process.env.LOOPLANE_TEST_PORT || "3111";
const base = `http://127.0.0.1:${port}`;
const child = spawn(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    port,
  ],
  {
    env: {
      ...process.env,
      APP_URL: base,
      ALLOW_SIGNUPS: "false",
      SUPABASE_URL: "",
      SUPABASE_PUBLISHABLE_KEY: "",
      SUPABASE_SECRET_KEY: "",
      CAPTCHA_SITE_KEY: "",
      PAYSTACK_SECRET_KEY: "",
      X_TRACKING_ENABLED: "false",
      TWITTERAPI_IO_KEY: "",
      TWITTRAPI_API_KEY: "",
      CRON_SECRET: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Test server did not start")),
      20000,
    );
    child.stdout.on("data", (b) => {
      if (String(b).includes("Ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Test server exited: ${code}`));
    });
  });
  for (const path of [
    "/",
    "/signup",
    "/login",
    "/onboarding",
    "/app",
    "/app/posts",
    "/app/mutuals",
    "/app/subscription",
    "/app/tracking",
  ]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.ok(html.includes("_next/"), path);
    if (path === "/signup") {
      for (const name of ["name", "username", "email", "password"])
        assert.ok(html.includes(`name="${name}"`), name);
      assert.ok(!html.includes('name="phone"'));
    }
    if (path === "/") {
      assert.ok(html.includes("Unlimited mutuals"));
      assert.ok(html.includes("Unlimited daily posts"));
      assert.ok(!html.includes("up to two posts"));
      assert.ok(html.includes("Free during beta"));
      assert.ok(html.includes("Join the free beta"));
      assert.ok(!html.includes("₦1,000"));
      assert.ok(!html.includes("7-day trial"));
    }
  }
  const config = await (await fetch(base + "/api/config")).json();
  assert.equal(config.payments, false);
  assert.equal(config.accessMode, "free_beta");
  assert.equal(config.trackingEnabled, false);
  for (const path of ["/api/tracking/status", "/api/tracking/admin"]) {
    assert.equal((await fetch(base + path)).status, 401, path);
  }
  assert.equal(
    (await fetch(base + "/api/cron/x-tracking", { method: "HEAD" })).status,
    410,
  );
  assert.equal((await fetch(base + "/api/cron/x-tracking")).status, 410);
  assert.equal(
    (
      await fetch(base + "/api/tracking/sync", {
        method: "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    401,
  );
  const old = await fetch(base + "/verify-phone", { redirect: "manual" });
  assert.equal(old.status, 307);
  assert.equal(old.headers.get("location"), "/app");
  for (const path of ["/api/auth/phone/send", "/api/auth/phone/verify"]) {
    const response = await fetch(base + path, {
      method: "POST",
      headers: { Origin: base, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 410);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  console.log(
    "PASS: nine production HTTP pages, email-only signup, free beta, protected automatic tracking, retired cron and SMS endpoints.",
  );
} finally {
  child.kill();
}
