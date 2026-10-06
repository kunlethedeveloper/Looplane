import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { database, emailMigration } from "./database-fixture.mjs";

let db;
const users = {};
let beforeTrials, beforePayments;
async function user(name, confirmed = true, phone = true) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO auth.users VALUES($1,$2,$3,CASE WHEN $4 THEN now() END,CASE WHEN $5 THEN now() END,$6)`,
    [
      id,
      `${name}@example.test`,
      phone ? `234${name.length}123456789` : null,
      confirmed,
      phone,
      JSON.stringify({ name, username: name, role: "admin", trial: true }),
    ],
  );
  return id;
}
async function access(id) {
  return (
    await db.query("SELECT private.access_for($1,clock_timestamp()) AS a", [id])
  ).rows[0].a;
}
before(async () => {
  db = await database();
  for (const name of ["active", "expired", "paid", "pastpaid", "suspended"])
    users[name] = await user(name);
  users.blocked = await user("phoneblocked", true, false);
  users.unverified = await user("unverified", false, false);
  for (const [name, days] of [
    ["active", 2],
    ["expired", 9],
    ["paid", 9],
  ]) {
    await db.query(
      "INSERT INTO private.trials(user_id,started_at,ends_at) VALUES($1,now()-make_interval(days=>$2),now()-make_interval(days=>$2)+interval '7 days')",
      [users[name], days],
    );
  }
  for (const name of ["paid", "pastpaid"]) {
    await db.query(
      `INSERT INTO private.payments(transaction_id,reference,user_id,subscription_code,amount_minor,currency,paid_at,period_end) VALUES($1,$1,$2,'SUB_LEGACY',100000,'NGN',now()-interval '10 days',now()+make_interval(days=>$3))`,
      [name, users[name], name === "paid" ? 20 : -1],
    );
  }
  await db.query("UPDATE private.profiles SET status='suspended' WHERE id=$1", [
    users.suspended,
  ]);
  beforeTrials = (await db.query("SELECT * FROM private.trials ORDER BY id"))
    .rows;
  beforePayments = (
    await db.query("SELECT * FROM private.payments ORDER BY transaction_id")
  ).rows;
  await db.exec(emailMigration);
});
after(() => db.close());

test("upgrade preserves every existing trial/payment date and previous paid access", async () => {
  const afterTrials = (
    await db.query(
      "SELECT * FROM private.trials WHERE user_id<>$1 ORDER BY id",
      [users.blocked],
    )
  ).rows;
  assert.deepEqual(afterTrials, beforeTrials);
  assert.deepEqual(
    (await db.query("SELECT * FROM private.payments ORDER BY transaction_id"))
      .rows,
    beforePayments,
  );
  assert.equal((await access(users.active)).state, "trialing");
  assert.equal((await access(users.expired)).state, "expired");
  assert.equal((await access(users.paid)).state, "paid");
  assert.equal((await access(users.pastpaid)).state, "expired");
  assert.equal((await access(users.suspended)).allowed, false);
  assert.equal((await access(users.unverified)).state, "unverified");
});

test("upgrade unlocks an existing email-verified user without a phone for seven days", async () => {
  assert.equal((await access(users.blocked)).state, "trialing");
  const trial = (
    await db.query(
      "SELECT ends_at-started_at=interval '7 days' AS seven, started_at > now()-interval '1 minute' AS recent FROM private.trials WHERE user_id=$1",
      [users.blocked],
    )
  ).rows[0];
  assert.deepEqual(trial, { seven: true, recent: true });
  assert.equal(
    (
      await db.query("SELECT onboarded FROM private.profiles WHERE id=$1", [
        users.blocked,
      ])
    ).rows[0].onboarded,
    false,
  );
});

test("reapplying the migration is safe and cannot extend a trial or paid period", async () => {
  const trials = (await db.query("SELECT * FROM private.trials ORDER BY id"))
    .rows;
  const claims = (
    await db.query(
      "SELECT * FROM private.trial_email_claims ORDER BY email_hmac",
    )
  ).rows;
  await db.exec(emailMigration);
  assert.deepEqual(
    (await db.query("SELECT * FROM private.trials ORDER BY id")).rows,
    trials,
  );
  assert.deepEqual(
    (
      await db.query(
        "SELECT * FROM private.trial_email_claims ORDER BY email_hmac",
      )
    ).rows,
    claims,
  );
  assert.deepEqual(
    (await db.query("SELECT * FROM private.payments ORDER BY transaction_id"))
      .rows,
    beforePayments,
  );
  assert.deepEqual(
    (
      await db.query(
        "SELECT mutual_limit,post_limit,amount_minor::int,currency,trial_days FROM private.plans WHERE code='creator'",
      )
    ).rows[0],
    {
      mutual_limit: null,
      post_limit: null,
      amount_minor: 100000,
      currency: "NGN",
      trial_days: 7,
    },
  );
});

test("an expired legacy account cannot delete and re-register its email to restart the trial", async () => {
  await db.query("DELETE FROM auth.users WHERE id=$1", [users.expired]);
  const replacement = await user("expired", true, false);
  assert.equal((await access(replacement)).state, "trial_used");
  assert.equal((await access(replacement)).allowed, false);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.trials WHERE user_id=$1",
        [replacement],
      )
    ).rows[0].n,
    0,
  );
});

test("confirming an existing unverified email starts access; re-confirming or onboarding cannot reset it", async () => {
  await db.query(
    "UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",
    [users.unverified],
  );
  const initial = await access(users.unverified);
  assert.equal(initial.state, "trialing");
  await db.query(
    "UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",
    [users.unverified],
  );
  await db.query("UPDATE private.profiles SET onboarded=true WHERE id=$1", [
    users.unverified,
  ]);
  assert.equal((await access(users.unverified)).ends_at, initial.ends_at);
});

test("no phone data or untrusted metadata is needed to create a new verified account", async () => {
  const id = await user("emailonly", true, false);
  assert.equal((await access(id)).state, "trialing");
  assert.equal(
    (await db.query("SELECT role FROM private.profiles WHERE id=$1", [id]))
      .rows[0].role,
    "member",
  );
  const neverVerified = await user("metadataonly", false, false);
  assert.equal((await access(neverVerified)).state, "unverified");
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.trials WHERE user_id=$1",
        [neverVerified],
      )
    ).rows[0].n,
    0,
  );
});

test("restoring a previously suspended account grants only its first eligible trial", async () => {
  assert.equal((await access(users.suspended)).state, "suspended");
  await db.query("UPDATE private.profiles SET status='active' WHERE id=$1", [
    users.suspended,
  ]);
  const original = await access(users.suspended);
  assert.equal(original.state, "trialing");
  await db.query("UPDATE private.profiles SET status='suspended' WHERE id=$1", [
    users.suspended,
  ]);
  await db.query("UPDATE private.profiles SET status='active' WHERE id=$1", [
    users.suspended,
  ]);
  assert.equal((await access(users.suspended)).ends_at, original.ends_at);
});
