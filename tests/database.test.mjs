import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  database,
  emailMigration,
  transferMigration,
  freeBetaMigration,
} from "./database-fixture.mjs";

let db;
const users = {};
before(async () => {
  db = await database();
  await db.exec(emailMigration);
  await db.exec(transferMigration);
  await db.exec(freeBetaMigration);
  for (const name of ["alice", "bob", "outsider", "unverified"])
    users[name] = await createUser(name, name === "unverified" ? false : true);
});
after(() => db.close());
async function createUser(name, verified = true, email) {
  const id = randomUUID(),
    session = randomUUID();
  await db.query(
    `INSERT INTO auth.users VALUES($1,$2,$3,CASE WHEN $4 THEN now() END,NULL,$5)`,
    [
      id,
      email || `${name}@example.test`,
      null,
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
test("unverified accounts cannot use the free-beta queue", async () => {
  assert.equal((await snapshot(users.unverified)).access.allowed, false);
  await assert.rejects(
    () => command(users.unverified, "add_post", post("unverified", "99")),
    /ACCESS_EXPIRED/,
  );
});
test("verified email grants free access without creating any trial or identity claim", async () => {
  const access = (await snapshot(users.alice)).access;
  assert.deepEqual(access, {
    state: "free_beta",
    policy: "free_beta",
    allowed: true,
    ends_at: null,
  });
  assert.equal(
    (await db.query("SELECT count(*)::int AS n FROM private.trials")).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.trial_email_claims",
      )
    ).rows[0].n,
    0,
  );
  await assert.rejects(() => command(users.alice, "trial"), /TRIAL_RETIRED/);
  await assert.rejects(
    () => command(users.alice, "billing_check"),
    /BILLING_DISABLED/,
  );
});
test("free-beta access has no seven-day deadline and needs no payment", async () => {
  const future = (
    await db.query(
      "SELECT private.access_for($1,now()+interval '10 years') AS v",
      [users.outsider.id],
    )
  ).rows[0].v;
  assert.equal(future.allowed, true);
  assert.equal(future.ends_at, null);
  await command(users.outsider, "add_post", post("outsider", "100"));
});
test("a verified returning email is not locked behind an old trial claim", async () => {
  const first = await createUser("firstemail", true, " Returner@Example.test ");
  await db.query("DELETE FROM auth.users WHERE id=$1", [first.id]);
  const replacement = await createUser(
    "secondemail",
    true,
    "returner@example.test",
  );
  assert.equal((await snapshot(replacement)).access.state, "free_beta");
  assert.equal((await snapshot(replacement)).access.allowed, true);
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
test("a third daily post is allowed, but duplicate IDs cannot be reused after removal", async () => {
  await assert.rejects(
    () => command(users.alice, "add_post", post("alice", "101")),
    /duplicate key/,
  );
  await command(users.alice, "add_post", post("alice", "102"));
  const second = (await snapshot(users.alice)).posts.find(
    (p) => p.id !== postId,
  ).id;
  await command(users.alice, "remove_post", { id: second });
  await command(users.alice, "add_post", post("alice", "103"));
  assert.equal((await snapshot(users.alice)).posts.length, 3);
  await assert.rejects(
    () => command(users.alice, "add_post", post("alice", "102")),
    /duplicate key/,
  );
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
test("historical payment verification and reversal remain idempotent without changing free access", async () => {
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
  assert.equal((await snapshot(users.outsider)).access.state, "free_beta");
  await bill("sync", {
    subscription_code: "SUB_TEST",
    status: "non-renewing",
    cancelled: true,
  });
  assert.equal((await snapshot(users.outsider)).access.allowed, true);
  await bill("reverse", { reference: "ll-test" });
  assert.equal((await snapshot(users.outsider)).access.allowed, true);
  assert.equal(
    (
      await db.query(
        "SELECT status FROM private.payments WHERE reference='ll-test'",
      )
    ).rows[0].status,
    "reversed",
  );
});
test("webhook ledger recognizes only successfully processed duplicates", async () => {
  const payload = { key: "signed-event-hash", type: "charge.success" };
  assert.equal((await bill("event", payload)).rows[0].v.processed, false);
  await bill("event_failed", payload);
  assert.equal((await bill("event", payload)).rows[0].v.processed, false);
  await bill("event_done", payload);
  assert.equal((await bill("event", payload)).rows[0].v.processed, true);
});
test("a creator can request and accept more than 100 mutuals", async () => {
  const bulk = await createUser("bulkowner");
  for (let i = 0; i < 100; i++) {
    const peer = await createUser(`peer${i}`);
    await db.query(
      "INSERT INTO private.mutuals(low_id,high_id,requester_id,status) VALUES(least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid),$1,'accepted')",
      [bulk.id, peer.id],
    );
  }
  await command(bulk, "add_mutual", { handle: "alice" });
  const request = (await snapshot(bulk)).mutuals.find(
    (m) => m.handle === "alice",
  );
  await command(users.alice, "accept_mutual", { id: request.id });
  assert.equal(
    (await snapshot(bulk)).mutuals.filter((m) => m.status === "accepted")
      .length,
    101,
  );
  // Also exercise acceptance by an account that already has over 100 mutuals.
  await command(users.bob, "add_mutual", { handle: "bulkowner" });
  const incoming = (await snapshot(bulk)).mutuals.find(
    (m) => m.handle === "bob",
  );
  await command(bulk, "accept_mutual", { id: incoming.id });
  assert.equal(
    (await snapshot(bulk)).mutuals.filter((m) => m.status === "accepted")
      .length,
    102,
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
test("history pagination and filters stay scoped to the requesting user", async () => {
  const history = await acting(
    users.bob,
    "SELECT public.app_history($1,$2,$3) AS v",
    ["today", "alice", 0],
  );
  assert.equal(history.posts.length, 1);
  assert.equal(history.has_more, false);
  assert.equal(
    (await acting(users.alice, "SELECT public.app_history() AS v")).posts
      .length,
    0,
  );
  assert.equal(
    (
      await acting(users.bob, "SELECT public.app_history($1,$2,$3) AS v", [
        "yesterday",
        "",
        0,
      ])
    ).posts.length,
    0,
  );
  await assert.rejects(
    () =>
      acting(users.bob, "SELECT public.app_history($1,$2,$3) AS v", [
        "all",
        "",
        0,
      ]),
    /INVALID_REQUEST/,
  );
});

test("email confirmation activates free access; metadata and onboarding never create a trial", async () => {
  const pending = await createUser("pendingemail", false);
  await command(pending, "profile", { onboarded: true, trial: true });
  assert.equal((await snapshot(pending)).access.state, "unverified");
  await db.query(
    "UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",
    [pending.id],
  );
  const original = (await snapshot(pending)).access;
  assert.equal(original.state, "free_beta");
  await db.query(
    "UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",
    [pending.id],
  );
  await command(pending, "profile", { onboarded: true });
  assert.equal((await snapshot(pending)).access.ends_at, original.ends_at);
  assert.equal(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM private.product_events WHERE user_id=$1 AND event_name='trial'",
        [pending.id],
      )
    ).rows[0].n,
    0,
  );
  await assert.rejects(
    () => command(pending, "billing_check"),
    /BILLING_DISABLED/,
  );
});

test("rapid posting is rate-limited without imposing a daily post cap", async () => {
  const author = await createUser("rapidposter");
  for (let i = 0; i < 10; i++)
    await command(author, "add_post", post("rapidposter", String(5000 + i)));
  await assert.rejects(
    () => command(author, "add_post", post("rapidposter", "5010")),
    /RATE_LIMIT/,
  );
  await db.query(
    "UPDATE private.rate_limits SET window_start=now()-interval '61 seconds' WHERE key=$1",
    [`post_submit:${author.id}`],
  );
  await command(author, "add_post", post("rapidposter", "5010"));
  assert.equal((await snapshot(author)).posts.length, 11);
});

test("connection request rate limits remain, but there is no 20-pending or daily request cap", async () => {
  const owner = await createUser("requestsender");
  for (let i = 0; i < 26; i++) {
    if (i > 0 && i % 10 === 0) {
      await assert.rejects(
        () => command(owner, "add_mutual", { handle: `peer${i}` }),
        /RATE_LIMIT/,
      );
      await db.query(
        "UPDATE private.rate_limits SET window_start=now()-interval '61 seconds' WHERE key=$1",
        [`mutual_request:${owner.id}`],
      );
    }
    await command(owner, "add_mutual", { handle: `peer${i}` });
  }
  assert.equal((await snapshot(owner)).mutuals.length, 26);
});

test("email trial claims and the grant helper are inaccessible to ordinary accounts", async () => {
  await assert.rejects(
    () => acting(users.alice, "SELECT * FROM private.trial_email_claims"),
    /permission denied/,
  );
  await assert.rejects(
    () =>
      acting(users.alice, "SELECT private.ensure_email_trial($1) AS v", [
        users.bob.id,
      ]),
    /permission denied/,
  );
  await assert.rejects(
    () =>
      acting(
        users.alice,
        "SELECT private.email_trial_key('x@example.test') AS v",
      ),
    /permission denied/,
  );
  const claims = (
    await db.query("SELECT email_hmac FROM private.trial_email_claims")
  ).rows;
  assert.equal(claims.length, 0);
  assert.ok(claims.every((c) => /^[a-f0-9]{64}$/.test(c.email_hmac)));
});

test("own post pagination reaches older submissions beyond the snapshot and stays private", async () => {
  const author = await createUser("pageauthor");
  // Seed a realistic archive, then exercise the same authenticated RPC used by My Posts.
  for (let i = 0; i < 205; i++) {
    await db.query(
      "INSERT INTO private.posts(creator_id,x_id,url,created_at,expires_at) VALUES($1,$2,$3,now()-interval '2 days'+make_interval(secs=>$4),now()-interval '1 day'+make_interval(secs=>$4))",
      [
        author.id,
        String(10000 + i),
        `https://x.com/pageauthor/status/${10000 + i}`,
        i,
      ],
    );
  }
  const page = (who, filter, offset) =>
    acting(who, "SELECT public.app_posts($1,$2) AS v", [filter, offset]);
  const first = await page(author, "all", 0),
    second = await page(author, "archived", 100),
    last = await page(author, "all", 200);
  assert.equal(first.posts.length, 100);
  assert.equal(first.has_more, true);
  assert.equal(second.posts.length, 100);
  assert.equal(second.has_more, true);
  assert.equal(last.posts.length, 5);
  assert.equal(last.has_more, false);
  assert.equal(
    new Set([...first.posts, ...second.posts, ...last.posts].map((p) => p.id))
      .size,
    205,
  );
  assert.equal((await page(author, "active", 0)).posts.length, 0);
  assert.ok(
    (await page(users.alice, "all", 0)).posts.every(
      (p) => p.creator_id === users.alice.id,
    ),
  );
  await assert.rejects(() => page(null, "all", 0), /AUTH_REQUIRED/);
  await assert.rejects(() => page(author, "forged", 0), /INVALID_REQUEST/);
  await assert.rejects(() => page(author, "all", -1), /INVALID_REQUEST/);
});
