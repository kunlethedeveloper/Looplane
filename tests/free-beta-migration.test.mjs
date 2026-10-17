import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  database,
  emailMigration,
  transferMigration,
  freeBetaMigration,
} from "./database-fixture.mjs";

let db, beforeRows;
const users = {};
const readiness = await readFile(
  new URL("../supabase/checks/free-beta-readiness.sql", import.meta.url),
  "utf8",
);
async function user(name, verified = true, email = `${name}@example.test`) {
  const id = randomUUID(),
    session = randomUUID();
  await db.query(
    "INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data) VALUES($1,$2,CASE WHEN $3 THEN now() END,$4)",
    [id, email, verified, { name, username: name }],
  );
  await db.query("INSERT INTO auth.sessions VALUES($1,$2)", [session, id]);
  await db.query("UPDATE private.profiles SET x_handle=$2 WHERE id=$1", [
    id,
    name,
  ]);
  return { id, session };
}
async function act(role, account, sql, args = []) {
  return db.transaction(async (tx) => {
    await tx.query(
      "SELECT set_config('request.jwt.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [account?.id || "", JSON.stringify({ session_id: account?.session })],
    );
    await tx.exec(`SET LOCAL ROLE ${role}`);
    return (await tx.query(sql, args)).rows[0]?.v;
  });
}
const snapshot = (account) =>
  act("authenticated", account, "SELECT public.app_snapshot() AS v");
const bill = (action, payload = {}) =>
  act("service_role", null, "SELECT public.billing_service($1,$2) AS v", [
    action,
    payload,
  ]);
const command = (account, operation, payload = {}) =>
  act("authenticated", account, "SELECT public.app_command($1,$2) AS v", [
    operation,
    payload,
  ]);
async function records() {
  const result = {};
  for (const table of [
    "trials",
    "trial_email_claims",
    "payments",
    "billing",
    "checkouts",
    "posts",
    "mutuals",
    "recipients",
    "engagements",
  ])
    result[table] = (
      await db.query(
        `SELECT to_jsonb(t) AS row FROM private.${table} t ORDER BY to_jsonb(t)::text`,
      )
    ).rows;
  return result;
}
before(async () => {
  db = await database();
  await db.exec(emailMigration);
  await db.exec(transferMigration);
  for (const name of ["active", "expired", "paid", "unverified", "suspended"])
    users[name] = await user(name, name !== "unverified");
  await db.query(
    "UPDATE private.trials SET started_at=now()-interval '8 days',ends_at=now()-interval '1 day' WHERE user_id=$1",
    [users.expired.id],
  );
  await db.query("UPDATE private.profiles SET status='suspended' WHERE id=$1", [
    users.suspended.id,
  ]);
  await bill("complete", {
    user_id: users.paid.id,
    reference: "ll-old-card",
    transaction_id: "9223372036854775000",
    amount: 100000,
    currency: "NGN",
    paid_at: new Date().toISOString(),
    period_end: new Date(Date.now() + 30 * 86400000).toISOString(),
    customer_code: "CUS_old",
    subscription_code: "SUB_old",
    email_token: "must-stay-private",
    status: "active",
  });
  const deleted = await user("deleted", true, "claimed@example.test");
  await db.query("DELETE FROM auth.users WHERE id=$1", [deleted.id]);
  users.claimed = await user("claimed", true, "claimed@example.test");
  const mutual = randomUUID(),
    post = randomUUID();
  await db.query(
    "INSERT INTO private.mutuals(id,low_id,high_id,requester_id,status) VALUES($1,least($2::uuid,$3::uuid),greatest($2::uuid,$3::uuid),$2,'accepted')",
    [mutual, users.active.id, users.paid.id],
  );
  await db.query(
    "INSERT INTO private.posts(id,creator_id,x_id,url,created_at,expires_at) VALUES($1,$2,'123','https://x.com/active/status/123',now(),now()+interval '24 hours')",
    [post, users.active.id],
  );
  await db.query(
    "INSERT INTO private.recipients(post_id,user_id,mutual_id) VALUES($1,$2,$3)",
    [post, users.paid.id, mutual],
  );
  await db.query(
    "INSERT INTO private.engagements(post_id,user_id) VALUES($1,$2)",
    [post, users.paid.id],
  );
  assert.equal((await snapshot(users.expired)).access.allowed, false);
  assert.equal((await snapshot(users.claimed)).access.state, "trial_used");
  beforeRows = await records();
  await db.exec(freeBetaMigration);
});
after(() => db.close());

test("free-beta upgrade preserves content, trial dates, claims and financial records exactly", async () => {
  assert.deepEqual(await records(), beforeRows);
  for (const name of ["active", "expired", "paid", "claimed"]) {
    const access = (await snapshot(users[name])).access;
    assert.deepEqual(access, {
      policy: "free_beta",
      state: "free_beta",
      allowed: true,
      ends_at: null,
    });
  }
});
test("reapplying free beta preserves all historical rows and does not reset any period", async () => {
  await db.exec(freeBetaMigration);
  assert.deepEqual(await records(), beforeRows);
  const checks = (await db.query(readiness)).rows;
  assert.equal(checks.length, 8);
  assert.ok(
    checks.every((row) => row.status === "PASS"),
    JSON.stringify(checks),
  );
});
test("unverified and suspended accounts stay blocked, even when previously paid", async () => {
  assert.equal((await snapshot(users.unverified)).access.state, "unverified");
  assert.equal((await snapshot(users.suspended)).access.state, "suspended");
  await assert.rejects(
    () => command(users.unverified, "add_mutual", { handle: "paid" }),
    /ACCESS_EXPIRED/,
  );
  await assert.rejects(
    () => command(users.suspended, "add_mutual", { handle: "paid" }),
    /ACCOUNT_RESTRICTED/,
  );
  await assert.rejects(
    () => snapshot({ ...users.paid, session: randomUUID() }),
    /AUTH_REQUIRED/,
  );
});
test("verification and reinstatement grant free access without creating new trials", async () => {
  const before = (
    await db.query("SELECT count(*)::int AS n FROM private.trials")
  ).rows[0].n;
  const fresh = await user("freshbeta", false);
  await db.query(
    "UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",
    [fresh.id],
  );
  await db.query("UPDATE private.profiles SET status='active' WHERE id=$1", [
    users.suspended.id,
  ]);
  assert.equal((await snapshot(fresh)).access.state, "free_beta");
  assert.equal((await snapshot(users.suspended)).access.state, "free_beta");
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM private.trials")).rows[0].n,
    before,
  );
  await assert.rejects(() => command(fresh, "trial"), /TRIAL_RETIRED/);
});
test("expired legacy users can submit and receive new posts without purchasing", async () => {
  await command(users.expired, "add_mutual", { handle: "paid" });
  const request = (await snapshot(users.paid)).mutuals.find(
    (row) => row.handle === "expired",
  );
  await command(users.paid, "accept_mutual", { id: request.id });
  await command(users.expired, "add_post", {
    handle: "expired",
    x_id: "456",
    url: "https://x.com/expired/status/456",
  });
  const post = (await snapshot(users.paid)).queue.find(
    (row) => row.handle === "expired",
  );
  assert.ok(post);
  await command(users.paid, "complete", { id: post.id });
  assert.ok(
    (await snapshot(users.paid)).history.some((row) => row.id === post.id),
  );
});
test("the database blocks stale card/transfer checkout and prevents calling around its wrapper", async () => {
  for (const kind of ["subscription", "transfer"])
    await assert.rejects(
      () =>
        bill("prepare", {
          user_id: users.paid.id,
          payment_kind: kind,
          provider_mode: "live",
        }),
      /BILLING_DISABLED/,
    );
  await assert.rejects(
    () =>
      bill("checkout_url", {
        reference: "ll-old",
        url: "https://checkout.paystack.com/old",
      }),
    /BILLING_DISABLED/,
  );
  await assert.rejects(
    () => command(users.paid, "billing_check"),
    /BILLING_DISABLED/,
  );
  for (const role of ["anon", "authenticated", "service_role"])
    await assert.rejects(
      () =>
        act(
          role,
          users.paid,
          "SELECT private.paid_billing_service('prepare','{}') AS v",
        ),
      /permission denied/,
    );
  for (const role of ["anon", "authenticated"])
    await assert.rejects(
      () =>
        act(
          role,
          users.paid,
          "SELECT public.billing_service('free_beta_subscriptions','{}') AS v",
        ),
      /permission denied/,
    );
});
test("safe billing display has no renewal date, tokens, pending checkout or paid access claim", async () => {
  const view = await snapshot(users.paid);
  assert.equal(view.billing.status, "free_beta");
  assert.equal(view.billing.payments_enabled, false);
  assert.equal(view.billing.auto_renews, true); // The migration must not pretend the provider is cancelled.
  assert.equal(view.billing.next_billing_at, null);
  assert.equal(view.billing.pending_transfer_reference, null);
  assert.doesNotMatch(
    JSON.stringify(view),
    /must-stay-private|email_token|CUS_old|SUB_old/,
  );
  await bill("sync", {
    subscription_code: "SUB_old",
    status: "non-renewing",
    cancelled: true,
  });
  assert.equal((await snapshot(users.paid)).billing.auto_renews, false);
  await bill("reverse", { reference: "ll-old-card" });
  assert.equal((await snapshot(users.paid)).access.allowed, true);
});
test("free beta admin metrics and suspension remain role-protected and audited", async () => {
  await assert.rejects(
    () => act("authenticated", users.active, "SELECT public.app_admin() AS v"),
    /ADMIN_REQUIRED/,
  );
  await db.query("UPDATE private.profiles SET role='admin' WHERE id=$1", [
    users.active.id,
  ]);
  const report = await act(
    "authenticated",
    users.active,
    "SELECT public.app_admin() AS v",
  );
  assert.ok(report.metrics.free_beta_users > 0);
  assert.equal("trial_users" in report.metrics, false);
  assert.equal("paid_subscribers" in report.metrics, false);
  await act(
    "authenticated",
    users.active,
    "SELECT public.app_admin($1,$2) AS v",
    [users.expired.id, "suspended"],
  );
  assert.equal((await snapshot(users.expired)).access.allowed, false);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.audit_logs WHERE action='account_suspended'",
      )
    ).rows[0].n,
    1,
  );
});
test("service-only renewal inventory reaches more than 100 accounts without exposing tokens", async () => {
  for (let i = 0; i < 103; i++) {
    const account = await user(`legacy${i}`);
    await db.query(
      "INSERT INTO private.billing(user_id,subscription_code,email_token,status) VALUES($1,$2,'private','active')",
      [account.id, `SUB_page${i}`],
    );
  }
  const first = await bill("free_beta_subscriptions");
  assert.equal(first.subscriptions.length, 100);
  assert.equal(first.has_more, true);
  const second = await bill("free_beta_subscriptions", {
    after: first.subscriptions.at(-1).user_id,
  });
  assert.equal(second.subscriptions.length, 4);
  assert.equal(second.has_more, false);
  assert.equal(
    new Set(
      [...first.subscriptions, ...second.subscriptions].map(
        (row) => row.user_id,
      ),
    ).size,
    104,
  );
  assert.doesNotMatch(JSON.stringify(first), /email_token|"private"/);
});
