import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

// Execute the unmodified production migration in PostgreSQL WASM, including pgcrypto.
// Only the managed Supabase auth schema/session claims are represented by a fixture.
const db = new PGlite({ extensions: { pgcrypto } });
const users = {};
before(async () => {
  await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid primary key,email text,phone text,email_confirmed_at timestamptz,phone_confirmed_at timestamptz,raw_user_meta_data jsonb);
 CREATE TABLE auth.sessions(id uuid primary key,user_id uuid references auth.users on delete cascade);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.sub',true),'')::uuid $$;
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 `);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/202609180001_looplane.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  for (const name of ["alice", "bob", "outsider", "unverified"])
    users[name] = await createUser(name, name === "unverified" ? false : true);
});
after(() => db.close());
async function createUser(name, verified = true, phone) {
  const id = randomUUID(),
    session = randomUUID();
  await db.query(
    `INSERT INTO auth.users VALUES($1,$2,$3,CASE WHEN $4 THEN now() END,CASE WHEN $4 THEN now() END,$5)`,
    [
      id,
      `${name}@example.test`,
      phone || `2348${String(Object.keys(users).length).padStart(9, "0")}`,
      verified,
      JSON.stringify({ name, username: name }),
    ],
  );
  await db.query("INSERT INTO auth.sessions VALUES($1,$2)", [session, id]);
  await db.query("UPDATE private.profiles SET x_handle=$2 WHERE id=$1", [
    id,
    name,
  ]);
  return { id, session };
}
async function acting(user, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query(
      "SELECT set_config('request.jwt.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [user?.id || "", JSON.stringify({ session_id: user?.session })],
    );
    await db.exec("SET LOCAL ROLE authenticated");
    const result = await db.query(sql, params);
    await db.exec("COMMIT");
    return result.rows[0]?.v;
  } catch (e) {
    await db.exec("ROLLBACK");
    throw e;
  }
}
const command = (u, op, p = {}) =>
  acting(u, "SELECT public.app_command($1,$2) AS v", [op, p]);
const snapshot = (u) => acting(u, "SELECT public.app_snapshot() AS v");
const bill = (action, payload) =>
  db.query("SELECT public.billing_service($1,$2) AS v", [action, payload]);
const post = (handle, id) => ({
  handle,
  x_id: id,
  url: `https://x.com/${handle}/status/${id}`,
  note: "Test creator note",
});
let mutual, postId;

test("an anonymous or revoked session cannot read private workspace", async () => {
  await assert.rejects(() => snapshot(null), /AUTH_REQUIRED/);
  await assert.rejects(
    () => snapshot({ ...users.alice, session: randomUUID() }),
    /AUTH_REQUIRED/,
  );
});
test("unverified accounts cannot activate a trial", async () => {
  await assert.rejects(
    () => command(users.unverified, "trial"),
    /VERIFY_ACCOUNT/,
  );
});
test("verified trial starts once and lasts exactly seven days", async () => {
  await command(users.alice, "trial");
  await command(users.bob, "trial");
  await command(users.outsider, "trial");
  const initial = (await snapshot(users.alice)).access;
  assert.equal(initial.state, "trialing");
  assert.equal(initial.allowed, true);
  await command(users.alice, "trial");
  assert.equal((await snapshot(users.alice)).access.ends_at, initial.ends_at);
  const row = (
    await db.query(
      "SELECT ends_at-started_at=interval '7 days' AS exact FROM private.trials WHERE user_id=$1",
      [users.alice.id],
    )
  ).rows[0];
  assert.equal(row.exact, true);
});
test("trial expiration is decided by database time and blocks writes", async () => {
  await db.query(
    "UPDATE private.trials SET started_at=now()-interval '8 days',ends_at=now()-interval '1 day' WHERE user_id=$1",
    [users.outsider.id],
  );
  assert.equal((await snapshot(users.outsider)).access.allowed, false);
  await assert.rejects(
    () => command(users.outsider, "add_post", post("outsider", "100")),
    /ACCESS_EXPIRED/,
  );
});
test("a retained HMAC claim prevents another trial after account deletion", async () => {
  const first = await createUser("firstphone", true, "+2348123456789");
  await command(first, "trial");
  await db.query("DELETE FROM auth.users WHERE id=$1", [first.id]);
  const replacement = await createUser("secondphone", true, "2348123456789");
  await assert.rejects(() => command(replacement, "trial"), /TRIAL_USED/);
  assert.equal((await snapshot(replacement)).access.state, "eligible");
});
test("mutual requests require consent, reject self/duplicate, and use X handle", async () => {
  await assert.rejects(
    () => command(users.alice, "add_mutual", { handle: "alice" }),
    /SELF_MUTUAL/,
  );
  await command(users.alice, "add_mutual", { handle: "bob" });
  mutual = (await snapshot(users.alice)).mutuals[0].id;
  await assert.rejects(
    () => command(users.alice, "add_mutual", { handle: "bob" }),
    /duplicate key/,
  );
  await assert.rejects(
    () => command(users.alice, "accept_mutual", { id: mutual }),
    /INVALID_REQUEST/,
  );
  await command(users.bob, "accept_mutual", { id: mutual });
  assert.equal((await snapshot(users.bob)).mutuals[0].status, "accepted");
});
test("posting distributes to accepted recipients and rejects forged URL ownership", async () => {
  await assert.rejects(
    () => command(users.alice, "add_post", post("bob", "101")),
    /INVALID_POST/,
  );
  await command(users.alice, "add_post", post("alice", "101"));
  postId = (await snapshot(users.alice)).posts[0].id;
  assert.equal((await snapshot(users.bob)).queue[0].id, postId);
  assert.equal((await snapshot(users.alice)).queue.length, 0);
  assert.equal((await snapshot(users.outsider)).queue.length, 0);
});
test("rolling quota includes removed posts and duplicate IDs cannot be reused", async () => {
  await assert.rejects(
    () => command(users.alice, "add_post", post("alice", "101")),
    /duplicate key/,
  );
  await command(users.alice, "add_post", post("alice", "102"));
  const second = (await snapshot(users.alice)).posts.find(
    (p) => p.id !== postId,
  ).id;
  await command(users.alice, "remove_post", { id: second });
  await assert.rejects(
    () => command(users.alice, "add_post", post("alice", "103")),
    /POST_LIMIT/,
  );
  await db.query(
    "UPDATE private.posts SET created_at=now()-interval '24 hours',expires_at=now() WHERE id=$1",
    [second],
  );
  await command(users.alice, "add_post", post("alice", "103"));
});
test("completion is recipient-only, idempotent, and private from the creator", async () => {
  await assert.rejects(
    () => command(users.alice, "complete", { id: postId }),
    /NOT_FOUND/,
  );
  await command(users.bob, "complete", { id: postId });
  await command(users.bob, "complete", { id: postId });
  assert.equal(
    (await snapshot(users.bob)).history.filter((x) => x.id === postId).length,
    1,
  );
  assert.equal((await snapshot(users.alice)).history.length, 0);
  assert.equal(
    "engagement_count" in (await snapshot(users.alice)).posts[0],
    false,
  );
});
test("expired posts leave the queue and cannot be completed even with a stale ID", async () => {
  const latest = (await snapshot(users.alice)).posts.find(
    (p) => p.id !== postId && !p.removed_at,
  ).id;
  await db.query(
    "UPDATE private.posts SET created_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' WHERE id=$1",
    [latest],
  );
  await assert.rejects(
    () => command(users.bob, "complete", { id: latest }),
    /POST_UNAVAILABLE/,
  );
  assert.equal(
    (await snapshot(users.bob)).queue.some((p) => p.id === latest),
    false,
  );
});
test("removing a mutual revokes visibility of still-active posts", async () => {
  await command(users.bob, "remove_mutual", { id: mutual });
  assert.equal((await snapshot(users.bob)).queue.length, 0);
  await assert.rejects(
    () => command(users.bob, "open", { id: postId }),
    /POST_UNAVAILABLE/,
  );
});
test("ordinary accounts cannot promote themselves, read tables, administer, or forge billing", async () => {
  await command(users.alice, "profile", { role: "admin" });
  assert.equal((await snapshot(users.alice)).profile.role, "member");
  await assert.rejects(
    () => acting(users.alice, "SELECT public.app_admin() AS v"),
    /ADMIN_REQUIRED/,
  );
  await assert.rejects(
    () =>
      acting(
        users.alice,
        "SELECT public.billing_service('complete','{}') AS v",
      ),
    /permission denied/,
  );
  await assert.rejects(
    () => acting(users.alice, "SELECT * FROM private.trial_identities"),
    /permission denied/,
  );
});
test("verified payments are idempotent; cancellation retains access; reversal revokes it", async () => {
  const payload = {
    user_id: users.outsider.id,
    transaction_id: "900719925474099300",
    reference: "ll-test",
    amount: 100000,
    currency: "NGN",
    paid_at: new Date().toISOString(),
    period_end: new Date(Date.now() + 30 * 86400000).toISOString(),
    customer_code: "CUS_TEST",
    subscription_code: "SUB_TEST",
    email_token: "test",
    status: "active",
  };
  await assert.rejects(
    () => bill("complete", { ...payload, amount: 1000 }),
    /PAYMENT_MISMATCH/,
  );
  await bill("complete", payload);
  await bill("complete", payload);
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM private.payments")).rows[0]
      .n,
    1,
  );
  assert.equal((await snapshot(users.outsider)).access.state, "paid");
  await bill("sync", {
    subscription_code: "SUB_TEST",
    status: "non-renewing",
    cancelled: true,
  });
  assert.equal((await snapshot(users.outsider)).access.allowed, true);
  await bill("reverse", { reference: "ll-test" });
  assert.equal((await snapshot(users.outsider)).access.allowed, false);
});
test("webhook ledger recognizes only successfully processed duplicates", async () => {
  const payload = { key: "signed-event-hash", type: "charge.success" };
  assert.equal((await bill("event", payload)).rows[0].v.processed, false);
  await bill("event_failed", payload);
  assert.equal((await bill("event", payload)).rows[0].v.processed, false);
  await bill("event_done", payload);
  assert.equal((await bill("event", payload)).rows[0].v.processed, true);
});
test("100-mutual limit is enforced inside the database", async () => {
  const bulk = await createUser("bulkowner");
  await command(bulk, "trial");
  for (let i = 0; i < 100; i++) {
    const peer = await createUser(`peer${i}`);
    await db.query(
      "INSERT INTO private.mutuals(low_id,high_id,requester_id,status) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid),$1,'accepted')",
      [bulk.id, peer.id],
    );
  }
  await assert.rejects(
    () => command(bulk, "add_mutual", { handle: "alice" }),
    /MUTUAL_LIMIT/,
  );
});
test("account suspension blocks writes and admin actions are audited", async () => {
  await db.query("UPDATE private.profiles SET role='admin' WHERE id=$1", [
    users.alice.id,
  ]);
  await acting(users.alice, "SELECT public.app_admin($1,$2) AS v", [
    users.bob.id,
    "suspended",
  ]);
  assert.equal((await snapshot(users.bob)).access.allowed, false);
  await assert.rejects(
    () => command(users.bob, "profile", { name: "New name" }),
    /ACCOUNT_RESTRICTED/,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.audit_logs WHERE action='account_suspended'",
      )
    ).rows[0].n,
    1,
  );
});
test("rate limits atomically deny requests above their allowance", async () => {
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await db.query("SELECT public.service_rate('unit-test',3,60) AS ok"))
        .rows[0].ok,
      true,
    );
  assert.equal(
    (await db.query("SELECT public.service_rate('unit-test',3,60) AS ok"))
      .rows[0].ok,
    false,
  );
});
test('history pagination and filters stay scoped to the requesting user',async()=>{
 const history=await acting(users.bob,'SELECT public.app_history($1,$2,$3) AS v',['today','alice',0]);
 assert.equal(history.posts.length,1);assert.equal(history.has_more,false);
 assert.equal((await acting(users.alice,'SELECT public.app_history() AS v')).posts.length,0);
 assert.equal((await acting(users.bob,'SELECT public.app_history($1,$2,$3) AS v',['yesterday','',0])).posts.length,0);
 await assert.rejects(()=>acting(users.bob,'SELECT public.app_history($1,$2,$3) AS v',['all','',0]),/INVALID_REQUEST/);
});
