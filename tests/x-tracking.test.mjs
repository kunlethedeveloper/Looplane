import { before, beforeEach, after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  database,
  emailMigration,
  transferMigration,
  freeBetaMigration,
} from "./database-fixture.mjs";
import {
  runTrackingSync,
  normalizeProfile,
  normalizePage,
  searchQuery,
  requestProvider,
} from "../server/x-importer.mjs";

const migration = await readFile(
  new URL(
    "../supabase/migrations/202610170002_x_tracking_beta.sql",
    import.meta.url,
  ),
  "utf8",
);
const readiness = await readFile(
  new URL("../supabase/checks/x-tracking-readiness.sql", import.meta.url),
  "utf8",
);
let db, owner, alice, bob, outsider;
async function user(name, verified = true, admin = false) {
  const id = randomUUID(),
    session = randomUUID();
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values($1,$2,case when $3 then clock_timestamp() end,$4)",
    [
      id,
      `${name}@example.test`,
      verified,
      { name, username: name, role: "admin", tracking: true },
    ],
  );
  await db.query("insert into auth.sessions values($1,$2)", [session, id]);
  if (admin)
    await db.query("update private.profiles set role='admin' where id=$1", [
      id,
    ]);
  return { id, session };
}
async function act(role, account, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(
      "select set_config('request.jwt.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [account?.id || "", JSON.stringify({ session_id: account?.session })],
    );
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows[0]?.v;
  });
}
const app = (account, action, payload = {}) =>
  act("authenticated", account, "select public.app_tracking($1,$2) as v", [
    action,
    payload,
  ]);
const admin = (action = "report", payload = {}, account = owner) =>
  act(
    "authenticated",
    account,
    "select public.app_tracking_admin($1,$2) as v",
    [action, payload],
  );
const service = (action, payload = {}) =>
  act("service_role", null, "select public.tracking_service($1,$2) as v", [
    action,
    payload,
  ]);
const uid = (handle) =>
  BigInt(
    `0x${createHash("sha256").update(handle).digest("hex").slice(0, 15)}`,
  ).toString();
const asJson = (value, status = 200) => Response.json(value, { status });
function tweet(
  handle = "joshdev",
  id = "18446744073709551614",
  overrides = {},
) {
  return {
    id,
    text: "Shipping something useful today.",
    createdAt: new Date(Date.now() - 1800000).toUTCString(),
    author: {
      id: uid(handle),
      userName: handle,
      name: "Josh",
      unavailable: false,
    },
    isReply: false,
    ...overrides,
  };
}
function provider(posts = [tweet()]) {
  const calls = [];
  return {
    calls,
    fetcher: async (input, options) => {
      const url = new URL(input);
      calls.push({ url, options });
      if (url.pathname === "/twitter/user/info") {
        const handle = url.searchParams.get("userName");
        return asJson({
          status: "success",
          data: {
            id: uid(handle),
            userName: handle,
            name: handle,
            unavailable: false,
          },
        });
      }
      return asJson({ tweets: posts, has_next_page: false, next_cursor: "" });
    },
  };
}
async function ready(shared = true) {
  await admin("toggle", { enabled: true });
  for (const username of ["alice", "bob"]) await admin("enroll", { username });
  await app(alice, "add", { handle: "@JoshDev" });
  if (shared) await app(bob, "add", { handle: "joshdev" });
}
async function imported() {
  await ready();
  const p = provider();
  const result = await runTrackingSync({
    service,
    apiKey: "fixture-server-key",
    fetcher: p.fetcher,
  });
  assert.equal(result.status, "ok");
  return p;
}
before(async () => {
  db = await database();
  await db.exec(emailMigration);
  await db.exec(transferMigration);
  await db.exec(freeBetaMigration);
  await db.exec(migration);
});
after(() => db.close());
beforeEach(async () => {
  await db.exec(
    "truncate private.tracking_settings,private.tracking_members,private.tracking_accounts,private.tracking_links,private.tracked_posts,private.tracking_progress,private.tracking_usage,private.tracking_batches,private.tracking_requests cascade; truncate auth.users cascade; delete from private.rate_limits; insert into private.tracking_settings(singleton) values(true)",
  );
  owner = await user("owner", true, true);
  alice = await user("alice");
  bob = await user("bob");
  outsider = await user("outsider");
});

test("tracking readiness passes ten checks; reapplying preserves the switch, seats and spending", async () => {
  await imported();
  const before = await admin();
  await db.exec(migration);
  assert.deepEqual(await admin(), before);
  const rows = (await db.query(readiness)).rows;
  assert.equal(rows.length, 10);
  assert.ok(
    rows.every((r) => r.status === "PASS"),
    JSON.stringify(rows),
  );
  assert.equal((await app(alice, "queue")).posts.length, 1);
});
test("only ten approved verified accounts get API access; signup metadata cannot enroll or promote", async () => {
  assert.equal((await app(alice, "status")).enrolled, false);
  assert.equal(
    (
      await db.query("select role from private.profiles where id=$1", [
        alice.id,
      ])
    ).rows[0].role,
    "member",
  );
  await assert.rejects(
    () => admin("enroll", { username: "alice" }, alice),
    /ADMIN_REQUIRED/,
  );
  await assert.rejects(() => app(alice, "queue"), /TRACKING_INVITE_REQUIRED/);
  const unverified = await user("unverified", false);
  await assert.rejects(
    () => admin("enroll", { username: "unverified" }),
    /TRACKING_USER_NOT_READY/,
  );
  await assert.rejects(() => app(unverified, "status"), /ACCESS_EXPIRED/);
  for (let i = 0; i < 10; i++) {
    await user(`tester${i}`);
    await admin("enroll", { username: `tester${i}` });
  }
  await assert.rejects(
    () => admin("enroll", { username: "alice" }),
    /TRACKING_SEATS_FULL/,
  );
  const first = (await admin()).members[0];
  await admin("revoke", { id: first.id });
  await admin("enroll", { username: "alice" });
  assert.equal((await admin()).members.filter((m) => m.active).length, 10);
});
test("the database enforces 100 accounts, case-insensitive duplicates and valid handles", async () => {
  await ready(false);
  await assert.rejects(
    () => app(alice, "add", { handle: "JOSHDEV" }),
    /TRACKING_DUPLICATE/,
  );
  for (const handle of [
    "bad-handle",
    "test OR from:other",
    "",
    "https://x.com/a",
  ])
    await assert.rejects(() => app(alice, "add", { handle }), /INVALID_HANDLE/);
  for (let i = 1; i < 100; i++) {
    await db.exec("delete from private.rate_limits");
    await app(alice, "add", { handle: `creator${i}`, limit: 999999 });
  }
  await assert.rejects(
    () => app(alice, "add", { handle: "one_more" }),
    /TRACKING_LIMIT/,
  );
  assert.equal((await app(alice, "accounts")).accounts.length, 100);
  const first = (await app(alice, "accounts")).accounts[0];
  await app(alice, "remove", { id: first.id });
  await app(alice, "add", { handle: "one_more" });
  assert.equal((await app(alice, "status")).count, 100);
});
test("shared accounts require one profile lookup and one search; text and large IDs survive intact", async () => {
  const p = await imported();
  assert.equal(p.calls.length, 2);
  assert.equal(
    p.calls.filter((c) => c.url.pathname === "/twitter/user/info").length,
    1,
  );
  const a = (await app(alice, "queue")).posts[0],
    b = (await app(bob, "queue")).posts[0];
  assert.equal(a.id, "18446744073709551614");
  assert.equal(a.id, b.id);
  assert.equal(Date.parse(a.expires_at) - Date.parse(a.created_at), 86400000);
  assert.equal(a.url, "https://x.com/joshdev/status/18446744073709551614");
  assert.ok(
    !p.calls.some((c) =>
      /stream|monitor|login|like|retweet/.test(c.url.pathname),
    ),
  );
  assert.ok(
    p.calls.every(
      (c) =>
        c.options.method === "GET" &&
        c.options.headers["X-API-Key"] === "fixture-server-key" &&
        c.options.redirect === "error",
    ),
  );
});
test("completion is private, idempotent and recipient-only; removal immediately revokes active access", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await app(alice, "complete", { id });
  const completed = (await app(alice, "history")).posts[0].completed_at;
  await app(alice, "complete", { id });
  assert.equal((await app(alice, "history")).posts[0].completed_at, completed);
  assert.equal((await app(bob, "history")).posts.length, 0);
  assert.equal((await app(bob, "queue")).stats.remaining, 1);
  await assert.rejects(
    () => app(outsider, "complete", { id, user_id: alice.id }),
    /TRACKING_INVITE_REQUIRED/,
  );
  await admin("enroll", { username: "outsider" });
  await assert.rejects(
    () => app(outsider, "complete", { id }),
    /POST_UNAVAILABLE/,
  );
  await app(alice, "remove", {
    id: (await app(alice, "accounts")).accounts[0].id,
  });
  assert.equal((await app(alice, "queue")).posts.length, 0);
  await assert.rejects(() => app(alice, "open", { id }), /POST_UNAVAILABLE/);
  assert.equal((await app(alice, "history")).posts.length, 1);
});
test("expiry is database-controlled, stale IDs cannot complete, and cached text is erased", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await db.query(
    "update private.tracked_posts set published_at=now()-interval '25 hours',expires_at=now()-interval '1 hour' where id=$1",
    [id],
  );
  assert.equal(
    (await app(alice, "queue", { now: "2000-01-01" })).posts.length,
    0,
  );
  await assert.rejects(
    () => app(alice, "complete", { id, now: "2000-01-01" }),
    /POST_UNAVAILABLE/,
  );
  const lease = await service("lease");
  assert.equal(
    (await db.query("select body from private.tracked_posts where id=$1", [id]))
      .rows[0].body,
    "",
  );
  await service("release", { lease: lease.lease });
});
test("suspension, revoked sessions and revoked beta places block queue access", async () => {
  await imported();
  await assert.rejects(
    () => app({ ...alice, session: randomUUID() }, "queue"),
    /AUTH_REQUIRED/,
  );
  await db.query("update private.profiles set status='suspended' where id=$1", [
    alice.id,
  ]);
  await assert.rejects(() => app(alice, "queue"), /ACCESS_EXPIRED/);
  await admin("revoke", { id: bob.id });
  await assert.rejects(() => app(bob, "queue"), /TRACKING_INVITE_REQUIRED/);
});
test("the lease prevents overlapping imports and the usage ledger reserves before network I/O", async () => {
  await ready();
  const p = provider();
  const results = await Promise.all([
    runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }),
    runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }),
  ]);
  assert.ok(results.some((r) => r.status === "busy"));
  assert.equal(p.calls.length, 2);
  const usage = (await db.query("select * from private.tracking_usage"))
    .rows[0];
  assert.equal(Number(usage.used_micro_usd), 330);
  assert.equal(usage.requests, 2);
  assert.equal(usage.posts_returned, 1);
});
test("budget exhaustion and a paused switch prevent any paid requests", async () => {
  await ready();
  const p = provider();
  await db.exec(
    "update private.tracking_settings set monthly_cap_micro_usd=15000; insert into private.tracking_usage(month,used_micro_usd) values(date_trunc('month',clock_timestamp() at time zone 'UTC')::date,15000)",
  );
  assert.equal(
    (await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }))
      .status,
    "budget",
  );
  assert.equal(p.calls.length, 0);
  await admin("toggle", { enabled: false });
  assert.equal(
    (await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }))
      .status,
    "paused",
  );
  assert.equal(p.calls.length, 0);
});
test("an unavailable provider keeps its reservation, backs off, and never advances the cursor", async () => {
  await ready();
  const p = provider();
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: p.fetcher,
    maxRequests: 1,
  });
  const failed = await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: async () => asJson({ error: "private raw error" }, 429),
  });
  assert.equal(failed.status, "provider_error");
  const batch = (await db.query("select * from private.tracking_batches"))
    .rows[0];
  assert.equal(batch.cursor, "");
  assert.equal(batch.status, "pending");
  assert.equal(
    (await db.query("select checked_through from private.tracking_accounts"))
      .rows[0].checked_through,
    null,
  );
  assert.equal(
    Number(
      (await db.query("select used_micro_usd from private.tracking_usage"))
        .rows[0].used_micro_usd,
    ),
    15180,
  );
  const calls = [];
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: async (...args) => {
      calls.push(args);
      throw new Error();
    },
  });
  assert.equal(calls.length, 0);
});
test("pagination resumes the same frozen search window across runs, without losing posts", async () => {
  await ready();
  const p = provider();
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: p.fetcher,
    maxRequests: 1,
  });
  let page = 0;
  const fetcher = async () =>
    asJson({
      tweets: [tweet("joshdev", String(100 + page++))],
      has_next_page: page === 1,
      next_cursor: page === 1 ? "second-page" : "",
    });
  await runTrackingSync({ service, apiKey: "key", fetcher, maxRequests: 1 });
  const frozen = (await db.query("select * from private.tracking_batches"))
    .rows[0];
  assert.equal(frozen.cursor, "second-page");
  assert.equal(
    (await db.query("select checked_through from private.tracking_accounts"))
      .rows[0].checked_through,
    null,
  );
  await runTrackingSync({ service, apiKey: "key", fetcher, maxRequests: 1 });
  const done = (await db.query("select * from private.tracking_batches"))
    .rows[0];
  assert.equal(done.until_at.toISOString(), frozen.until_at.toISOString());
  assert.equal(done.status, "done");
  assert.equal((await app(alice, "queue")).stats.remaining, 2);
});
test("queue and history pagination count all posts and preserve private progress", async () => {
  await imported();
  const account = (await app(alice, "accounts")).accounts[0].id;
  for (let i = 1; i < 31; i++)
    await db.query(
      "insert into private.tracked_posts(id,account_id,body,published_at,expires_at) values($1,$2,'Post',now()-interval '1 hour',now()+interval '23 hours')",
      [String(500 + i), account],
    );
  const page = await app(alice, "queue");
  assert.equal(page.posts.length, 25);
  assert.equal(page.stats.remaining, 31);
  assert.equal(page.has_more, true);
  assert.equal((await app(alice, "queue", { offset: 25 })).posts.length, 6);
  for (const p of [
    ...page.posts,
    ...(await app(alice, "queue", { offset: 25 })).posts,
  ]) {
    await db.exec("delete from private.rate_limits");
    await app(alice, "complete", { id: p.id });
  }
  assert.equal((await app(alice, "history")).posts.length, 25);
  assert.equal((await app(alice, "history", { offset: 25 })).posts.length, 6);
  assert.equal((await app(bob, "history")).posts.length, 0);
});
test("unknown authors, replies, reposts, future and expired posts are excluded but billed results are counted", async () => {
  await ready();
  const posts = [
    tweet(),
    tweet("intruder", "2"),
    tweet("joshdev", "3", { isReply: true }),
    tweet("joshdev", "4", { retweeted_tweet: {} }),
    tweet("joshdev", "5", {
      createdAt: new Date(Date.now() + 86400000).toISOString(),
    }),
    tweet("joshdev", "6", {
      createdAt: new Date(Date.now() - 90000000).toISOString(),
    }),
  ];
  const p = provider(posts);
  await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher });
  assert.equal((await app(alice, "queue")).posts.length, 1);
  assert.equal(
    Number(
      (await db.query("select used_micro_usd from private.tracking_usage"))
        .rows[0].used_micro_usd,
    ),
    1080,
  );
});
test("unavailable accounts and a protected author erase cached text and leave the active queue", async () => {
  await imported();
  await db.exec(
    "update private.tracking_accounts set due_at=clock_timestamp()",
  );
  const p = provider([
    tweet("joshdev", "7", {
      author: { id: uid("joshdev"), userName: "joshdev", protected: true },
    }),
  ]);
  await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher });
  assert.equal((await app(alice, "queue")).posts.length, 0);
  assert.ok(
    (await db.query("select body from private.tracked_posts")).rows.every(
      (r) => r.body === "",
    ),
  );
});
test("reassigned handles cannot import a different identity and admin deletion cannot be undone by a retry", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await admin("remove_post", { id });
  await db.exec(
    "update private.tracking_accounts set due_at=clock_timestamp()",
  );
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: provider().fetcher,
  });
  assert.equal((await app(alice, "queue")).posts.length, 0);
  await db.exec(
    "update private.tracking_accounts set profile_due_at=clock_timestamp()",
  );
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: async () =>
      asJson({
        status: "success",
        data: { id: "999999", userName: "joshdev", name: "Different owner" },
      }),
  });
  assert.equal(
    (await app(alice, "accounts")).accounts[0].status,
    "unavailable",
  );
});
test("direct table reads, importer calls and private helpers are denied to ordinary roles", async () => {
  await ready();
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      () =>
        act(role, alice, "select public.tracking_service('lease','{}') as v"),
      /permission denied/,
    );
    await assert.rejects(
      () =>
        act(role, alice, "select count(*) as v from private.tracking_progress"),
      /permission denied/,
    );
    await assert.rejects(
      () =>
        act(role, alice, "select private.tracking_eligible($1) as v", [
          alice.id,
        ]),
      /permission denied/,
    );
  }
  await assert.rejects(
    () => act("anon", alice, "select public.app_tracking('status','{}') as v"),
    /permission denied/,
  );
  assert.equal(
    (await act("authenticated", alice, "select public.app_snapshot() as v"))
      .access.policy,
    "free_beta",
  );
});
test("profile/search parsing rejects unsafe identities, payloads, and query injection", async () => {
  assert.deepEqual(
    normalizeProfile(
      { status: "error", msg: "user not found" },
      { handle: "missing" },
    ),
    { available: false },
  );
  assert.throws(() =>
    normalizeProfile(
      {
        status: "success",
        data: { id: 9007199254740993, userName: "alice", name: "Alice" },
      },
      { handle: "alice" },
    ),
  );
  assert.throws(() =>
    searchQuery({ accounts: [{ handle: "x OR from:other", x_id: "1" }] }),
  );
  const batch = {
    accounts: [{ id: randomUUID(), x_id: uid("joshdev"), handle: "joshdev" }],
    since_at: new Date(Date.now() - 86400000).toISOString(),
    until_at: new Date().toISOString(),
  };
  assert.match(searchQuery(batch), /since_time:\d+ until_time:\d+/);
  assert.throws(() =>
    normalizePage(
      { tweets: [], has_next_page: true, next_cursor: "" },
      batch,
      Date.now(),
    ),
  );
  let called = false;
  await assert.rejects(() =>
    requestProvider(
      "/twitter/like_tweet",
      {},
      {
        apiKey: "key",
        fetcher: async () => {
          called = true;
        },
      },
    ),
  );
  assert.equal(called, false);
  await assert.rejects(() =>
    requestProvider(
      "/twitter/user/info",
      {},
      { apiKey: "key", fetcher: async () => new Response("x".repeat(1048577)) },
    ),
  );
});

test("UTC month rollover opens a new allowance without resetting the old ledger", async () => {
  await ready();
  await db.exec(
    "insert into private.tracking_usage(month,used_micro_usd) values((date_trunc('month',clock_timestamp() at time zone 'UTC')-interval '1 month')::date,12000000)",
  );
  const p = provider();
  assert.equal(
    (await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }))
      .status,
    "ok",
  );
  const rows = (
    await db.query(
      "select used_micro_usd from private.tracking_usage order by month",
    )
  ).rows;
  assert.deepEqual(
    rows.map((r) => Number(r.used_micro_usd)),
    [12000000, 330],
  );
  await assert.rejects(
    () =>
      db.exec(
        "update private.tracking_settings set monthly_cap_micro_usd=12000001",
      ),
    /check constraint/,
  );
});
test("settling the same reservation twice cannot refund twice or duplicate content", async () => {
  await imported();
  const request = (
    await db.query(
      "select * from private.tracking_requests where kind='search'",
    )
  ).rows[0];
  const before = (await admin()).used_usd;
  const lease = await service("lease");
  await service("page_result", {
    lease: lease.lease,
    request_id: request.id,
    returned_count: 0,
    posts: [],
    has_more: false,
  });
  await service("release", { lease: lease.lease });
  assert.equal((await admin()).used_usd, before);
  assert.equal((await app(alice, "queue")).stats.remaining, 1);
});
test("a repeated provider cursor blocks that window visibly until an audited admin retry", async () => {
  await ready();
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: provider().fetcher,
    maxRequests: 1,
  });
  const fetcher = async () =>
    asJson({
      tweets: [tweet()],
      has_next_page: true,
      next_cursor: "same-cursor",
    });
  await runTrackingSync({ service, apiKey: "key", fetcher, maxRequests: 2 });
  assert.equal((await app(alice, "status")).paused_reason, "volume_limit");
  assert.equal((await admin()).last_error, "volume_limit");
  assert.equal(
    (await db.query("select checked_through from private.tracking_accounts"))
      .rows[0].checked_through,
    null,
  );
  await admin("retry_imports");
  assert.equal(
    (await db.query("select status from private.tracking_batches")).rows[0]
      .status,
    "pending",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from private.audit_logs where action='tracking_retry_imports'",
      )
    ).rows[0].n,
    1,
  );
});
test("removing an account between pages restarts the query safely instead of reusing its cursor", async () => {
  await ready(false);
  await app(alice, "add", { handle: "amaka" });
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: provider().fetcher,
    maxRequests: 2,
  });
  await runTrackingSync({
    service,
    apiKey: "key",
    fetcher: async () =>
      asJson({
        tweets: [tweet()],
        has_next_page: true,
        next_cursor: "old-query-cursor",
      }),
    maxRequests: 1,
  });
  const account = (await app(alice, "accounts")).accounts.find(
    (a) => a.handle === "amaka",
  );
  await app(alice, "remove", { id: account.id });
  const p = provider();
  await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher });
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].url.searchParams.has("cursor"), false);
  assert.doesNotMatch(p.calls[0].url.searchParams.get("query"), /from:amaka/);
  assert.equal((await app(alice, "queue")).stats.remaining, 1);
});
test("renamed handles are joined by stable X identity and keep private completion history", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await app(alice, "complete", { id });
  await app(alice, "add", { handle: "newjosh" });
  await runTrackingSync({
    service,
    apiKey: "key",
    maxRequests: 1,
    fetcher: async () =>
      asJson({
        status: "success",
        data: { id: uid("joshdev"), userName: "newjosh", name: "Josh renamed" },
      }),
  });
  const accounts = (await app(alice, "accounts")).accounts;
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].handle, "newjosh");
  assert.equal(accounts[0].status, "active");
  assert.equal((await app(alice, "history")).posts[0].id, id);
});
test("deleting a tester cascades their seat, watchlist, sessions and private progress", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await app(alice, "complete", { id });
  await db.query("delete from auth.users where id=$1", [alice.id]);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from private.tracking_progress where user_id=$1",
        [alice.id],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from private.tracking_links where user_id=$1",
        [alice.id],
      )
    ).rows[0].n,
    0,
  );
  await assert.rejects(() => app(alice, "queue"), /AUTH_REQUIRED/);
  assert.equal((await app(bob, "queue")).stats.remaining, 1);
});

test("opening, skipping and restoring update only the tester's private queue", async () => {
  await imported();
  const id = (await app(alice, "queue")).posts[0].id;
  await app(alice, "open", { id });
  await app(alice, "skip", { id });
  assert.equal((await app(alice, "queue")).stats.remaining, 0);
  assert.equal((await app(alice, "queue", { filter: "skipped" })).posts.length, 1);
  assert.equal((await app(bob, "queue")).stats.remaining, 1);
  await app(alice, "restore", { id });
  assert.equal((await app(alice, "queue")).stats.remaining, 1);
  await app(alice, "complete", { id });
  await app(alice, "skip", { id });
  assert.equal((await app(alice, "queue", { filter: "skipped" })).posts.length, 0);
  assert.ok((await db.query("select opened_at from private.tracking_progress where user_id=$1 and post_id=$2", [alice.id, id])).rows[0].opened_at);
});
