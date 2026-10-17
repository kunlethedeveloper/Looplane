import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { stopRenewal } from "../server/renewals.mjs";
import {
  database,
  emailMigration,
  transferMigration,
  freeBetaMigration,
} from "./database-fixture.mjs";

const require = createRequire(import.meta.url);
const compiled = {};
for (const file of ["paystack", "payment-validation"]) {
  compiled[file] = ts.transpileModule(
    await readFile(new URL(`../server/${file}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
}
let db, legacy, legacyBefore;
const readinessSql = await readFile(
  new URL("../supabase/checks/bank-transfer-readiness.sql", import.meta.url),
  "utf8",
);
let readinessBefore;
let sequence = 0;
async function user() {
  const id = randomUUID();
  const name = `payer${++sequence}`;
  await db.query(
    "INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES($1,$2,now(),$3)",
    [id, `${name}@example.test`, { name, username: name }],
  );
  await db.query(
    "UPDATE private.trials SET started_at=now()-interval '8 days',ends_at=now()-interval '1 day' WHERE user_id=$1",
    [id],
  );
  return id;
}
async function bill(action, payload = {}) {
  return db.transaction(async (tx) => {
    await tx.exec("SET LOCAL ROLE service_role");
    return (
      await tx.query("SELECT public.billing_service($1,$2) AS v", [
        action,
        payload,
      ])
    ).rows[0].v;
  });
}
async function access(id, at) {
  return (
    await db.query(
      "SELECT private.access_for($1,coalesce($2::timestamptz,clock_timestamp())) AS v",
      [id, at || null],
    )
  ).rows[0].v;
}
async function payments(id) {
  return (
    await db.query(
      "SELECT * FROM private.payments WHERE user_id=$1 ORDER BY paid_at,transaction_id",
      [id],
    )
  ).rows;
}
async function snapshot(id) {
  const sid = randomUUID();
  await db.query("INSERT INTO auth.sessions VALUES($1,$2)", [sid, id]);
  return db.transaction(async (tx) => {
    await tx.query(
      "SELECT set_config('request.jwt.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [id, JSON.stringify({ session_id: sid })],
    );
    await tx.exec("SET LOCAL ROLE authenticated");
    return (await tx.query("SELECT public.app_snapshot() AS v")).rows[0].v;
  });
}

// Real adapter + raw-body webhook handler + real PostgreSQL billing functions.
// This file replays the historical paid release to regression-test its ledger.
// Explicitly injecting the old policy keeps those tests useful; production's
// actual policy is checked separately below and in the route/database suites.
function provider(mode = "test", historicalPaidPolicy = true) {
  const calls = [],
    charges = new Map();
  const controls = { failDisable: false };
  const customerCode = `CUS_fixture${++sequence}`;
  const subscriptionCode = `SUB_fixture${sequence}`;
  const env = {
    PAYSTACK_SECRET_KEY: `sk_${mode}_test_fixture_only`,
    PAYSTACK_CREATOR_PLAN_CODE: "PLN_fixture",
    APP_URL: "https://looplane.test",
  };
  const sub = {
    subscription_code: subscriptionCode,
    status: "active",
    amount: 100000,
    email_token: "private-token",
    next_payment_date: new Date(Date.now() + 30 * 86400000).toISOString(),
    customer: { customer_code: customerCode },
    plan: { id: 17, plan_code: "PLN_fixture" },
    authorization: { authorization_code: "AUTH_fixture" },
  };
  const cache = {};
  class AppError extends Error {
    constructor(message, status = 400) {
      super(message);
      this.status = status;
    }
  }
  function load(file) {
    if (cache[file]) return cache[file];
    const exports = {};
    cache[file] = exports;
    vm.runInNewContext(
      compiled[file],
      {
        exports,
        process: { env },
        Buffer,
        Request,
        Response,
        URL,
        AbortSignal,
        require: (name) =>
          name === "./core"
            ? { AppError, billing: bill }
            : name === "./payment-validation"
              ? load("payment-validation")
              : name === "../lib/product"
                ? {
                    BILLING_ENABLED: historicalPaidPolicy,
                    FREE_BETA_MESSAGE:
                      "Looplane is free during beta. No payment was started.",
                  }
                : name === "./renewals.mjs"
                  ? { stopRenewal }
                  : require(name),
        fetch: async (url, options) => {
          const path = new URL(url).pathname;
          const body = options.body && JSON.parse(options.body);
          calls.push({ path, body, url });
          let data;
          if (path === "/plan/PLN_fixture")
            data = {
              id: 17,
              plan_code: "PLN_fixture",
              amount: 100000,
              currency: "NGN",
              interval: "monthly",
            };
          else if (path === "/transaction/initialize")
            data = {
              authorization_url: `https://checkout.paystack.com/${body.reference}`,
            };
          else if (path.startsWith("/transaction/verify/"))
            data = charges.get(decodeURIComponent(path.split("/").at(-1)));
          else if (path === "/subscription") data = [sub];
          else if (path === `/subscription/${subscriptionCode}`) data = sub;
          else if (path === "/subscription/disable") {
            if (controls.failDisable)
              throw new Error("Fixture provider outage");
            sub.status = "non-renewing";
            data = {};
          } else throw new Error(`Unexpected provider call: ${path}`);
          return new Response(JSON.stringify({ status: !!data, data }), {
            status: data ? 200 : 404,
          });
        },
      },
      { filename: file },
    );
    return exports;
  }
  const api = load("paystack");
  function setCharge(ref, overrides = {}) {
    const c = {
      id: `900719925474099${++sequence}`,
      reference: ref,
      status: "success",
      amount: 100000,
      currency: "NGN",
      domain: mode,
      paid_at: new Date().toISOString(),
      channel: "bank_transfer",
      customer: { id: 101, customer_code: customerCode },
      ...overrides,
    };
    charges.set(ref, c);
    return c;
  }
  async function open(id, kind = "transfer") {
    await api.checkout(id, "payer@example.test", kind);
    return calls.filter((c) => c.path === "/transaction/initialize").at(-1).body
      .reference;
  }
  function webhook(event, signature) {
    const raw = JSON.stringify(event);
    return api.webhook(
      new Request("https://looplane.test/api/webhooks/paystack", {
        method: "POST",
        body: raw,
        headers: {
          "x-paystack-signature":
            signature ??
            createHmac("sha512", env.PAYSTACK_SECRET_KEY)
              .update(raw)
              .digest("hex"),
        },
      }),
    );
  }
  return { api, env, calls, charges, setCharge, open, webhook, sub, controls };
}

before(async () => {
  db = await database();
  await db.exec(emailMigration);
  legacy = await user();
  await bill("complete", {
    user_id: legacy,
    transaction_id: "legacy-charge",
    reference: "legacy-ref",
    amount: 100000,
    currency: "NGN",
    paid_at: new Date().toISOString(),
    period_end: new Date(Date.now() + 30 * 86400000).toISOString(),
    customer_code: "CUS_legacy",
    subscription_code: "SUB_legacy",
    status: "active",
    email_token: "old-token",
  });
  legacyBefore = await payments(legacy);
  readinessBefore = (await db.query(readinessSql)).rows;
  await db.exec(transferMigration);
});
after(() => db.close());

test("transfer upgrade is repeatable and preserves legacy card access, payment dates and trial claims", async () => {
  const trialBefore = (
    await db.query("SELECT * FROM private.trials ORDER BY id")
  ).rows;
  const billingBefore = (
    await db.query("SELECT * FROM private.billing WHERE user_id=$1", [legacy])
  ).rows;
  await db.exec(transferMigration);
  const afterPayment = (await payments(legacy))[0];
  for (const key of Object.keys(legacyBefore[0]))
    assert.deepEqual(afterPayment[key], legacyBefore[0][key]);
  assert.deepEqual(
    (await db.query("SELECT * FROM private.trials ORDER BY id")).rows,
    trialBefore,
  );
  assert.deepEqual(
    (await db.query("SELECT * FROM private.billing WHERE user_id=$1", [legacy]))
      .rows,
    billingBefore,
  );
  assert.equal((await access(legacy)).state, "paid");
});

test("readiness SQL detects the old schema and all transfer checks pass in a read-only transaction after migration", async () => {
  assert.equal(readinessBefore.length, 6);
  assert.ok(readinessBefore.every((r) => r.status === "ACTION NEEDED"));
  await db.exec("BEGIN READ ONLY");
  try {
    const rows = (await db.query(readinessSql)).rows;
    assert.equal(rows.length, 6);
    assert.ok(
      rows.every((r) => r.status === "PASS"),
      JSON.stringify(rows),
    );
  } finally {
    await db.exec("ROLLBACK");
  }
});

test("transfer checkout omits the subscription plan, restricts the channel and reuses only matching intents", async () => {
  const id = await user(),
    f = provider();
  const first = await f.open(id);
  await f.api.checkout(id, "payer@example.test", "transfer");
  assert.equal(
    f.calls.filter((c) => c.path === "/transaction/initialize").length,
    1,
  );
  const data = f.calls.find((c) => c.path === "/transaction/initialize").body;
  assert.deepEqual(data.channels, ["bank_transfer"]);
  assert.equal(data.amount, 100000);
  assert.equal(data.currency, "NGN");
  assert.equal(data.plan, undefined);
  assert.equal(data.callback_url, "https://looplane.test/app/subscription");
  assert.equal(
    f.calls.some((c) => c.path.startsWith("/plan/")),
    false,
  );
  const other = await bill("prepare", {
    user_id: id,
    payment_kind: "subscription",
    provider_mode: "test",
  });
  const live = await bill("prepare", {
    user_id: id,
    payment_kind: "transfer",
    provider_mode: "live",
  });
  assert.notEqual(other.reference, first);
  assert.notEqual(live.reference, first);
  assert.equal((await access(id)).allowed, false);
});

test("a transfer completed within the temporary-account window is accepted", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id);
  await db.query(
    "UPDATE private.checkouts SET created_at=clock_timestamp()-interval '20 minutes' WHERE reference=$1",
    [ref],
  );
  f.setCharge(ref, {
    paid_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
  });
  await f.api.verifyPayment(ref, id);
  assert.equal((await payments(id)).length, 1);
  assert.equal((await access(id)).state, "paid");
});

test("verified transfer grants access, remains manual and rejects duplicate callback/webhook extensions", async () => {
  const id = await user(),
    f = provider();
  const ref = await f.open(id),
    c = f.setCharge(ref);
  assert.equal((await snapshot(id)).billing.pending_transfer_reference, ref);
  await f.api.verifyPayment(ref, id);
  const before = await payments(id);
  assert.equal(before.length, 1);
  assert.equal(before[0].subscription_code, null);
  assert.equal(before[0].payment_kind, "transfer");
  assert.equal(before[0].provider_mode, "test");
  assert.equal((await access(id)).state, "paid");
  const view = await snapshot(id);
  assert.equal(view.billing.auto_renews, false);
  assert.equal(view.billing.manual_access, true);
  assert.equal(view.billing.has_card_subscription, false);
  assert.equal(view.billing.pending_transfer_reference, null);
  const event = {
    event: "charge.success",
    data: { reference: ref, amount: 1, user_id: "forged", id: c.id },
  };
  await f.webhook(event);
  await f.webhook(event);
  await f.api.verifyPayment(ref, id);
  assert.deepEqual(await payments(id), before);
  assert.equal(
    f.calls.some(
      (c) => c.path.startsWith("/subscription") || c.path.startsWith("/plan/"),
    ),
    false,
  );
  await assert.rejects(
    () => f.api.checkout(id, "payer@example.test", "subscription"),
    /MANUAL_ACCESS_ACTIVE/,
  );
  assert.equal(
    (await access(id, before[0].period_end.toISOString())).allowed,
    false,
  );
});

test("transfer verification denies wrong amount, currency, environment, channel, plan, reference and owner", async () => {
  const id = await user(),
    other = await user(),
    f = provider("live"),
    ref = await f.open(id);
  for (const changes of [
    { amount: 99999 },
    { currency: "USD" },
    { domain: "test" },
    { channel: "card" },
    { plan: "PLN_unexpected" },
    { status: "failed" },
    { reference: "foreign-ref" },
    { id: Number.MAX_SAFE_INTEGER + 10 },
  ]) {
    f.setCharge(ref, changes);
    await assert.rejects(() => f.api.verifyPayment(ref, id));
    assert.equal((await payments(id)).length, 0);
  }
  f.setCharge(ref);
  await assert.rejects(
    () => f.api.verifyPayment(ref, other),
    /does not belong/,
  );
  await db.query(
    "UPDATE private.checkouts SET provider_mode='test' WHERE reference=$1",
    [ref],
  );
  await assert.rejects(
    () => f.api.verifyPayment(ref, id),
    /different payment environment/,
  );
  assert.equal((await access(id)).allowed, false);
});

test("unknown references and forged signatures cannot grant access; pending webhooks retry once confirmed", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id);
  f.setCharge("unrelated-provider-payment");
  await assert.rejects(
    () => f.api.verifyPayment("unrelated-provider-payment", id),
    /does not belong/,
  );
  f.setCharge(ref, { status: "pending" });
  const event = { event: "charge.success", data: { reference: ref } };
  await assert.rejects(() => f.webhook(event, "0".repeat(128)), /signature/);
  await assert.rejects(() => f.webhook(event), /not confirmed yet/);
  assert.equal((await payments(id)).length, 0);
  f.setCharge(ref);
  await f.webhook(event);
  await f.webhook(event);
  assert.equal((await payments(id)).length, 1);
});

test("early renewals stack calendar months; reversing an earlier transfer removes its time without reviving it", async () => {
  const id = await user(),
    f = provider();
  const r1 = await f.open(id);
  f.setCharge(r1);
  await f.api.verifyPayment(r1, id);
  const r2 = await f.open(id);
  f.setCharge(r2);
  await f.api.verifyPayment(r2, id);
  let rows = await payments(id);
  assert.equal(rows.length, 2);
  assert.equal(
    rows[1].period_start.toISOString(),
    rows[0].period_end.toISOString(),
  );
  assert.ok(rows[1].period_end > rows[0].period_end);
  const originalEnd = rows[1].period_end;
  await f.webhook({
    event: "refund.processed",
    data: { transaction: { reference: r1 } },
  });
  rows = await payments(id);
  assert.equal(rows[0].status, "reversed");
  assert.equal(
    rows[1].period_start.toISOString(),
    rows[1].paid_at.toISOString(),
  );
  assert.ok(rows[1].period_end < originalEnd);
  await f.api.verifyPayment(r1, id);
  assert.deepEqual(await payments(id), rows);
  await f.webhook({
    event: "charge.dispute.create",
    data: { transaction: { reference: r2 } },
  });
  assert.equal((await access(id)).allowed, false);
});

test("calendar months clamp month ends in UTC; reordered delivery produces the same paid periods", async () => {
  const id = await user(),
    f = provider();
  const refs = [];
  for (const date of ["2024-01-31T23:30:00Z", "2024-02-01T00:00:00Z"]) {
    const r = await bill("prepare", {
      user_id: id,
      payment_kind: "transfer",
      provider_mode: "test",
    });
    await db.query(
      "UPDATE private.checkouts SET created_at=$2::timestamptz-interval '1 minute' WHERE reference=$1",
      [r.reference, date],
    );
    f.setCharge(r.reference, { paid_at: date });
    refs.push(r.reference);
  }
  await db.exec("SET TIME ZONE 'America/Los_Angeles'");
  try {
    await f.api.verifyPayment(refs[1], id);
    await f.api.verifyPayment(refs[0], id);
    const rows = await payments(id);
    assert.equal(rows[0].period_end.toISOString(), "2024-02-29T23:30:00.000Z");
    assert.equal(
      rows[1].period_start.toISOString(),
      "2024-02-29T23:30:00.000Z",
    );
    assert.equal(rows[1].period_end.toISOString(), "2024-03-29T23:30:00.000Z");
  } finally {
    await db.exec("SET TIME ZONE 'UTC'");
  }
});

test("a refund received before a successful transfer webhook prevents access on later delivery", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id);
  f.setCharge(ref);
  await f.webhook({
    event: "refund.processed",
    data: { transaction: { reference: ref } },
  });
  await f.webhook({ event: "charge.success", data: { reference: ref } });
  await f.api.verifyPayment(ref, id);
  assert.equal((await payments(id))[0].status, "reversed");
  assert.equal((await access(id)).allowed, false);
  assert.equal((await snapshot(id)).billing.manual_access, false);
});

test("card checkout still recurs, switching to transfer requires cancellation and preserves paid time", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id, "subscription");
  const init = f.calls.find((c) => c.path === "/transaction/initialize").body;
  assert.deepEqual(init.channels, ["card"]);
  assert.equal(init.plan, "PLN_fixture");
  f.setCharge(ref, {
    channel: "card",
    plan: "PLN_fixture",
    authorization: { authorization_code: "AUTH_fixture" },
  });
  await f.api.verifyPayment(ref, id);
  assert.equal((await snapshot(id)).billing.auto_renews, true);
  f.setCharge("unrelated-transfer", { channel: "bank_transfer" });
  await assert.rejects(
    () => f.api.verifyPayment("unrelated-transfer", id),
    /no matching Looplane transfer checkout/,
  );
  await assert.rejects(
    () => f.api.checkout(id, "payer@example.test", "transfer"),
    /CANCEL_CARD_RENEWAL/,
  );
  await f.api.cancel(id);
  const before = (await payments(id))[0].period_end;
  const transfer = await f.open(id);
  f.setCharge(transfer);
  await f.api.verifyPayment(transfer, id);
  const view = await snapshot(id);
  assert.equal(view.billing.auto_renews, false);
  assert.equal(view.billing.manual_access, true);
  assert.ok(new Date(view.access.ends_at) > before);
  assert.equal(
    (await payments(id))
      .find((p) => p.payment_kind === "transfer")
      .period_start.toISOString(),
    before.toISOString(),
  );
});

test("a delayed card payment cannot swallow transfer credit and duplicate completion cannot reactivate a cancelled card", async () => {
  const id = await user(),
    f = provider();
  const cardRef = await f.open(id, "subscription"),
    transferRef = await f.open(id);
  f.setCharge(transferRef);
  await f.api.verifyPayment(transferRef, id);
  f.setCharge(cardRef, {
    channel: "card",
    plan: "PLN_fixture",
    authorization: { authorization_code: "AUTH_fixture" },
  });
  await f.api.verifyPayment(cardRef, id);
  const rows = await payments(id);
  assert.ok(
    rows.find((r) => r.payment_kind === "transfer").period_end >
      new Date(f.sub.next_payment_date),
  );
  await f.api.cancel(id);
  const card = rows.find((r) => r.payment_kind === "subscription");
  await bill("complete", {
    user_id: id,
    reference: card.reference,
    transaction_id: card.transaction_id,
    status: "active",
  });
  assert.equal((await snapshot(id)).billing.auto_renews, false);
});

test("later card subscriptions never regrant manual months that have already been consumed", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id);
  await db.query(
    "UPDATE private.checkouts SET created_at='2024-01-31T12:00:00Z' WHERE reference=$1",
    [ref],
  );
  f.setCharge(ref, { paid_at: "2024-01-31T12:00:00Z" });
  await f.api.verifyPayment(ref, id);
  const before = (await payments(id))[0];
  assert.equal(before.period_end.toISOString(), "2024-02-29T12:00:00.000Z");
  const cardRef = await f.open(id, "subscription");
  f.setCharge(cardRef, {
    channel: "card",
    plan: "PLN_fixture",
    authorization: { authorization_code: "AUTH_fixture" },
  });
  await f.api.verifyPayment(cardRef, id);
  const after = (await payments(id)).find((r) => r.payment_kind === "transfer");
  assert.equal(after.period_end.toISOString(), before.period_end.toISOString());
  assert.equal(
    Date.parse((await access(id)).ends_at),
    Date.parse(f.sub.next_payment_date),
  );
});

test("transfer service checks identity and verified account; deleted owners and ordinary roles cannot claim funds", async () => {
  const id = await user(),
    f = provider(),
    ref = await f.open(id);
  await db.query("UPDATE auth.users SET email_confirmed_at=null WHERE id=$1", [
    id,
  ]);
  await assert.rejects(
    () => f.api.checkout(id, "payer@example.test", "transfer"),
    /VERIFY_ACCOUNT/,
  );
  await db.query("UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1", [
    id,
  ]);
  await db.query("UPDATE private.profiles SET status='suspended' WHERE id=$1", [
    id,
  ]);
  f.setCharge(ref);
  await assert.rejects(
    () => f.api.verifyPayment(ref, id),
    /ACCOUNT_RESTRICTED/,
  );
  await db.query("DELETE FROM auth.users WHERE id=$1", [id]);
  await assert.rejects(() => f.api.verifyPayment(ref), /does not belong/);
  for (const sql of [
    "SELECT public.billing_service('complete_transfer','{}')",
    "SELECT private.recalculate_transfer_access(gen_random_uuid())",
    "SELECT private.legacy_card_billing('complete','{}')",
    "SELECT * FROM private.payments",
    "SELECT * FROM private.payment_reversals",
  ]) {
    await assert.rejects(
      () =>
        db.transaction(async (tx) => {
          await tx.exec("SET LOCAL ROLE authenticated");
          await tx.exec(sql);
        }),
      /permission denied/,
    );
  }
});

// Real adapter, free-beta policy, both payment methods and no provider I/O.
test("free-beta adapter blocks new charges and management before reading keys or contacting Paystack", async () => {
  const id = await user();
  const f = provider("live", false);
  for (const kind of ["subscription", "transfer"])
    await assert.rejects(
      () => f.api.checkout(id, "payer@example.test", kind),
      (error) => error.status === 410,
    );
  await assert.rejects(
    () => f.api.manage(id),
    (error) => error.status === 410,
  );
  assert.equal(f.calls.length, 0);
});

test("free beta reconciles payments already in flight and retries stopping old card renewals", async (t) => {
  const cardOwner = await user(),
    transferOwner = await user();
  const card = provider("test", false),
    transfer = provider("test", false);
  // Intents were created by the previous release, before checkout was closed.
  const cardIntent = await bill("prepare", {
    user_id: cardOwner,
    payment_kind: "subscription",
    provider_mode: "test",
  });
  const transferIntent = await bill("prepare", {
    user_id: transferOwner,
    payment_kind: "transfer",
    provider_mode: "test",
  });
  card.setCharge(cardIntent.reference, {
    channel: "card",
    plan: "PLN_fixture",
    authorization: { authorization_code: "AUTH_fixture" },
  });
  transfer.setCharge(transferIntent.reference);
  await db.exec(freeBetaMigration);
  await t.test(
    "provider outage records a retry, then duplicate fulfilment still stops the renewal",
    async () => {
      const event = {
        event: "charge.success",
        data: { reference: cardIntent.reference },
      };
      card.controls.failDisable = true;
      await assert.rejects(() => card.webhook(event), /couldn’t confirm/);
      assert.equal((await payments(cardOwner)).length, 1);
      assert.equal((await snapshot(cardOwner)).billing.auto_renews, true);
      assert.equal((await access(cardOwner)).state, "free_beta");
      const pending = (
        await db.query(
          "SELECT processed_at,last_error FROM private.webhook_events ORDER BY received_at DESC LIMIT 1",
        )
      ).rows[0];
      assert.equal(pending.processed_at, null);
      assert.ok(pending.last_error);
      card.controls.failDisable = false;
      await card.webhook(event);
      assert.equal(card.sub.status, "non-renewing");
      assert.equal((await snapshot(cardOwner)).billing.auto_renews, false);
      assert.equal((await payments(cardOwner)).length, 1);
      const calls = card.calls.length;
      await card.webhook(event);
      assert.equal(card.calls.length, calls);
    },
  );
  await t.test(
    "a previously issued bank transfer is reconciled without a new checkout or access deadline",
    async () => {
      await transfer.webhook({
        event: "charge.success",
        data: { reference: transferIntent.reference },
      });
      await transfer.api.verifyPayment(transferIntent.reference, transferOwner);
      assert.equal((await payments(transferOwner)).length, 1);
      assert.deepEqual(await access(transferOwner), {
        policy: "free_beta",
        state: "free_beta",
        allowed: true,
        ends_at: null,
      });
      assert.ok(
        transfer.calls.every((call) =>
          call.path.startsWith("/transaction/verify/"),
        ),
      );
      await assert.rejects(
        () =>
          bill("prepare", {
            user_id: transferOwner,
            payment_kind: "transfer",
            provider_mode: "test",
          }),
        /BILLING_DISABLED/,
      );
    },
  );
  await t.test(
    "a signed subscription event stops a known renewal but never cancels an unlinked provider subscription",
    async () => {
      card.sub.status = "active";
      await card.webhook({
        event: "subscription.create",
        data: { subscription_code: card.sub.subscription_code },
      });
      assert.equal(card.sub.status, "non-renewing");
      assert.equal((await snapshot(cardOwner)).billing.auto_renews, false);
      const unrelated = provider("test", false);
      await unrelated.webhook({
        event: "subscription.create",
        data: { subscription_code: unrelated.sub.subscription_code },
      });
      assert.equal(
        unrelated.calls.some((call) => call.path === "/subscription/disable"),
        false,
      );
    },
  );
});
