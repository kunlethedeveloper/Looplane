import { test } from "node:test";
import assert from "node:assert/strict";
import { stopRenewal } from "../server/renewals.mjs";
import { stopPaidRenewals } from "../scripts/stop-paid-renewals.mjs";

function provider({
  status = "active",
  missingToken = false,
  failDisable = false,
  staysActive = false,
} = {}) {
  const calls = [],
    syncs = [];
  const subscription = {
    subscription_code: "SUB_owned",
    status,
    email_token: missingToken ? undefined : "secret-provider-token",
  };
  return {
    calls,
    syncs,
    subscription,
    request: async (path, body) => {
      calls.push({ path, body });
      if (path === "/subscription/disable") {
        if (failDisable) throw new Error("Provider refused");
        if (!staysActive) subscription.status = "non-renewing";
        return {};
      }
      return { ...subscription };
    },
    sync: async (value) => syncs.push(value),
  };
}

test("stopping an active renewal fetches its token and confirms the provider before syncing", async () => {
  const f = provider();
  await stopRenewal("SUB_owned", f);
  assert.deepEqual(
    f.calls.map((call) => call.path),
    [
      "/subscription/SUB_owned",
      "/subscription/disable",
      "/subscription/SUB_owned",
    ],
  );
  assert.deepEqual(f.calls[1].body, {
    code: "SUB_owned",
    token: "secret-provider-token",
  });
  assert.deepEqual(f.syncs, [
    { subscription_code: "SUB_owned", status: "non-renewing", cancelled: true },
  ]);
});
test("cancellation retries are idempotent and still check Paystack when local flags might be stale", async () => {
  for (const status of ["non-renewing", "cancelled", "complete"]) {
    const f = provider({ status });
    await stopRenewal("SUB_owned", f);
    await stopRenewal("SUB_owned", f);
    assert.equal(f.calls.filter((call) => call.body).length, 0);
    assert.equal(f.syncs.length, 2);
  }
});
test("provider failure, missing token, unknown status or pending cancellation never sets local cancelled", async () => {
  for (const options of [
    { failDisable: true },
    { missingToken: true },
    { staysActive: true },
    { status: "unrecognized" },
  ]) {
    const f = provider(options);
    await assert.rejects(() => stopRenewal("SUB_owned", f));
    assert.equal(f.syncs.length, 0);
  }
  const mismatch = provider();
  mismatch.subscription.subscription_code = "SUB_other";
  await assert.rejects(
    () => stopRenewal("SUB_owned", mismatch),
    /did not match/,
  );
  assert.equal(mismatch.syncs.length, 0);
  const invalid = provider();
  await assert.rejects(
    () => stopRenewal("SUB_x/../other", invalid),
    /Invalid subscription code/,
  );
  assert.equal(invalid.calls.length, 0);
});
test("rollout dry run inventories all pages without disabling or synchronizing subscriptions", async () => {
  const f = provider(),
    calls = [],
    logs = [];
  const result = await stopPaidRenewals({
    provider: f.request,
    log: (line) => logs.push(line),
    billing: async (action, payload) => {
      calls.push({ action, payload });
      return payload.after
        ? {
            mode: "free_beta",
            subscriptions: [{ user_id: "2", subscription_code: "SUB_owned" }],
            has_more: false,
          }
        : {
            mode: "free_beta",
            subscriptions: [{ user_id: "1", subscription_code: "SUB_owned" }],
            has_more: true,
          };
    },
  });
  assert.deepEqual(result, {
    checked: 2,
    stopped: 0,
    needsCancellation: 2,
    failed: 0,
  });
  assert.ok(calls.every((call) => call.action === "free_beta_subscriptions"));
  assert.deepEqual(calls[1].payload, { after: "1" });
  assert.ok(f.calls.every((call) => call.body === undefined));
  assert.doesNotMatch(logs.join("\n"), /secret-provider-token|email_token/);
});
test("rollout apply verifies every linked subscription including locally cancelled flags", async () => {
  const f = provider(),
    syncs = [];
  const result = await stopPaidRenewals({
    provider: f.request,
    apply: true,
    log() {},
    billing: async (action, payload) => {
      if (action === "sync") {
        syncs.push(payload);
        return { ok: true };
      }
      return {
        mode: "free_beta",
        subscriptions: [
          {
            user_id: "1",
            subscription_code: "SUB_owned",
            cancel_at_period_end: true,
          },
        ],
        has_more: false,
      };
    },
  });
  assert.equal(result.failed, 0);
  assert.equal(result.stopped, 1);
  assert.equal(syncs[0].cancelled, true);
  assert.equal(f.calls[1].path, "/subscription/disable");
});
test("rollout failures are counted and never presented as confirmed cancellations", async () => {
  const f = provider({ failDisable: true }),
    actions = [],
    logs = [];
  const result = await stopPaidRenewals({
    provider: f.request,
    apply: true,
    log: (line) => logs.push(line),
    billing: async (action) => {
      actions.push(action);
      return {
        mode: "free_beta",
        subscriptions: [{ user_id: "1", subscription_code: "SUB_owned" }],
        has_more: false,
      };
    },
  });
  assert.equal(result.failed, 1);
  assert.equal(result.stopped, 0);
  assert.deepEqual(actions, ["free_beta_subscriptions"]);
  assert.doesNotMatch(
    logs.join("\n"),
    /secret-provider-token|Provider refused/,
  );
});
test("an uninstalled migration or non-advancing cursor stops the rollout script", async () => {
  const f = provider();
  await assert.rejects(
    () =>
      stopPaidRenewals({
        provider: f.request,
        log() {},
        billing: async () => ({ subscriptions: [] }),
      }),
    /Install the free-beta/,
  );
  let count = 0;
  await assert.rejects(
    () =>
      stopPaidRenewals({
        provider: f.request,
        log() {},
        billing: async () => {
          count++;
          return {
            mode: "free_beta",
            subscriptions: [{ user_id: "1", subscription_code: "SUB_owned" }],
            has_more: true,
          };
        },
      }),
    /Invalid pagination/,
  );
  assert.equal(count, 2);
});
