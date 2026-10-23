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
} from "../server/twittrapi.mjs";
const legacy = await readFile(
  new URL(
    "../supabase/migrations/202610170002_x_tracking_beta.sql",
    import.meta.url,
  ),
  "utf8",
);
const migration = await readFile(
  new URL(
    "../supabase/migrations/202610190001_tracking_on_demand.sql",
    import.meta.url,
  ),
  "utf8",
);
const readiness = await readFile(
  new URL(
    "../supabase/checks/automatic-tracking-readiness.sql",
    import.meta.url,
  ),
  "utf8",
);
let db, owner, alice, bob, outsider;
const xid = (handle) =>
  BigInt(
    "0x" + createHash("sha256").update(handle).digest("hex").slice(0, 15),
  ).toString();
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
const app = (u, op, p = {}) =>
  act("authenticated", u, "select public.app_tracking($1,$2) as v", [op, p]);
const admin = (op = "report", p = {}, u = owner) =>
  act("authenticated", u, "select public.app_tracking_admin($1,$2) as v", [
    op,
    p,
  ]);
const refresh = (u = alice, id) =>
  act("authenticated", u, "select public.app_tracking_refresh($1,$2) as v", [
    id ? "resume" : "begin",
    id ? { id } : {},
  ]);
const service = (op, p = {}) =>
  act("service_role", null, "select public.tracking_service($1,$2) as v", [
    op,
    p,
  ]);
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const usage = async () =>
  Number(
    (
      await rows(
        "select coalesce(sum(used_micro_usd),0) as n from private.tracking_usage",
      )
    )[0].n,
  );
function tweet(handle = "joshdev", id = "18446744073709551614", extra = {}) {
  return {
    id,
    text: "A useful post from a creator.",
    createdAt: new Date(Date.now() - 1800000).toISOString(),
    author: {
      id: xid(handle),
      username: handle,
      name: handle,
      protected: false,
    },
    replyTo: null,
    retweetOf: null,
    ...extra,
  };
}
function provider(posts = [tweet()]) {
  const calls = [];
  return {
    calls,
    fetcher: async (input, options) => {
      const url = new URL(input);
      calls.push({ url, options });
      if (url.pathname.startsWith("/user/by/username/")) {
        const handle = url.pathname.split("/").at(-1);
        return Response.json({
          data: {
            id: xid(handle),
            username: handle,
            name: handle,
            protected: false,
          },
        });
      }
      return Response.json({
        data: posts,
        nextCursor: null,
        hasNextPage: false,
      });
    },
  };
}
async function ready(shared = false) {
  await admin("toggle", { enabled: true });
  for (const username of ["alice", "bob"]) await admin("enroll", { username });
  await app(alice, "add", { handle: "JoshDev" });
  if (shared) await app(bob, "add", { handle: "joshdev" });
}
const run = (job, p, extra = {}) =>
  runTrackingSync({
    service,
    apiKey: "fixture-key",
    refreshId: job.id,
    fetcher: p.fetcher,
    ...extra,
  });
async function imported(shared = false) {
  await ready(shared);
  const p = provider(),
    job = await refresh();
  assert.equal((await run(job, p)).status, "done");
  return { p, job };
}
before(async () => {
  db = await database();
  for (const m of [
    emailMigration,
    transferMigration,
    freeBetaMigration,
    legacy,
    migration,
  ])
    await db.exec(m);
});
after(() => db?.close());
beforeEach(async () => {
  await db.exec(
    "truncate private.tracking_settings,private.tracking_members,private.tracking_accounts,private.tracking_links,private.tracked_posts,private.tracking_progress,private.tracking_usage,private.tracking_batches,private.tracking_requests,private.tracking_refreshes cascade; truncate auth.users cascade;delete from private.rate_limits;insert into private.tracking_settings(singleton,sync_mode)values(true,'on_demand')",
  );
  owner = await user("owner", true, true);
  alice = await user("alice");
  bob = await user("bob");
  outsider = await user("outsider");
});
test("automatic tracking migration compiles; readiness passes; reapplying preserves switch, content, spending and refresh counters", async () => {
  await imported();
  await app(alice, "complete", { id: tweet().id });
  const before = await admin(),
    status = await app(alice, "status"),
    spending = await usage();
  await db.exec(migration);
  assert.deepEqual(await admin(), before);
  assert.equal(
    (await app(alice, "status")).refreshes_used,
    status.refreshes_used,
  );
  assert.equal(await usage(), spending);
  const checks = await rows(readiness);
  assert.equal(checks.length, 12);
  assert.ok(
    checks.every((x) => x.status === "PASS"),
    JSON.stringify(checks),
  );
  assert.equal((await app(alice, "history")).posts.length, 1);
});
test("verified approval, real sessions and ten beta seats remain mandatory; forged metadata cannot enroll", async () => {
  await assert.rejects(() => refresh(), /TRACKING_INVITE_REQUIRED/);
  await assert.rejects(
    () => admin("enroll", { username: "alice" }, alice),
    /ADMIN_REQUIRED/,
  );
  await ready();
  await assert.rejects(
    () => refresh({ ...alice, session: randomUUID() }),
    /AUTH_REQUIRED/,
  );
  const unverified = await user("unverified", false);
  await assert.rejects(
    () => admin("enroll", { username: "unverified" }),
    /TRACKING_USER_NOT_READY/,
  );
  await assert.rejects(
    () => refresh(unverified),
    /AUTH_REQUIRED|TRACKING_INVITE_REQUIRED/,
  );
  for (let i = 0; i < 8; i++) {
    await user(`tester${i}`);
    await admin("enroll", { username: `tester${i}` });
  }
  await assert.rejects(
    () => admin("enroll", { username: "outsider" }),
    /TRACKING_SEATS_FULL/,
  );
});
test("a refresh uses only the requested tester scope, fixed public endpoints, and no provider calls before an approved refresh", async () => {
  await ready();
  const p = provider();
  assert.equal(
    (await runTrackingSync({ service, apiKey: "key", fetcher: p.fetcher }))
      .status,
    "cancelled",
  );
  assert.equal(p.calls.length, 0);
  const job = await refresh();
  assert.equal((await run(job, p)).status, "done");
  assert.equal(p.calls.length, 2);
  assert.ok(
    p.calls.every(
      (c) =>
        c.url.hostname === "api.twittrapi.com" &&
        c.options.method === "GET" &&
        c.options.redirect === "error" &&
        c.options.headers["X-API-KEY"] === "fixture-key" &&
        c.url.searchParams.get("format") === "simple",
    ),
  );
  assert.equal(p.calls[1].url.searchParams.get("category"), "Latest");
  assert.match(p.calls[1].url.searchParams.get("searchItem"), /from:joshdev/);
  assert.equal(await usage(), 200);
  assert.equal((await app(alice, "queue")).posts[0].id, tweet().id);
});
test("shared accounts are fetched once; a second tester gets the fresh cache without a refresh charge; progress stays private", async () => {
  const { p } = await imported(true);
  assert.equal((await refresh(bob)).status, "fresh");
  assert.equal(p.calls.length, 2);
  assert.equal((await app(bob, "status")).refreshes_used, 0);
  await app(alice, "complete", { id: tweet().id });
  assert.equal((await app(bob, "queue")).stats.remaining, 1);
  assert.equal((await app(bob, "history")).posts.length, 0);
});
test("duplicate begin requests share one persisted cycle, and worker leases prevent double spending", async () => {
  await ready();
  const [a, b] = await Promise.all([refresh(), refresh()]);
  assert.equal(a.id, b.id);
  assert.equal((await app(alice, "status")).refreshes_used, 1);
  const p = provider(),
    results = await Promise.all([run(a, p), run(b, p)]);
  assert.ok(results.some((x) => x.status === "busy"));
  assert.equal(p.calls.length, 2);
  assert.equal(await usage(), 200);
});
test("five cycles per UTC day are enforced; cache reads and pagination continuations do not spend a cycle", async () => {
  await ready();
  const p = provider();
  for (let i = 0; i < 5; i++) {
    const job = await refresh();
    assert.equal(job.status, "pending");
    await run(job, p);
    assert.equal((await refresh()).status, "fresh");
    await db.exec(
      "update private.tracking_accounts set due_at=clock_timestamp()-interval '1 second',checked_through=clock_timestamp()-interval '2 hours'",
    );
  }
  const blocked = await refresh();
  assert.equal(blocked.status, "daily_limit");
  assert.equal((await app(alice, "status")).refreshes_used, 5);
  assert.equal(
    (await rows("select count(*) as n from private.tracking_refreshes"))[0].n,
    5,
  );
  assert.ok(Date.parse(blocked.resets_at) > Date.now());
});
test("a missing or foreign refresh cannot use the service boundary or another tester allowance", async () => {
  await ready();
  const job = await refresh();
  await assert.rejects(() => refresh(bob, job.id), /NOT_FOUND/);
  assert.equal((await service("lease")).status, "cancelled");
  assert.equal(
    (await service("lease", { refresh_id: randomUUID() })).status,
    "cancelled",
  );
  await assert.rejects(
    () => service("reserve", { lease: randomUUID(), kind: "search", cost: 0 }),
    /TRACKING_LEASE_REQUIRED/,
  );
  assert.equal(await usage(), 0);
});
test("the USD 5 cap reserves the last fixed charge atomically and stops before another network call", async () => {
  await ready();
  await db.exec(
    "insert into private.tracking_usage(month,used_micro_usd)values(date_trunc('month',clock_timestamp() at time zone 'UTC')::date,4999900)",
  );
  const job = await refresh(),
    p = provider();
  assert.equal((await run(job, p)).status, "budget");
  assert.equal(p.calls.length, 1);
  assert.equal(await usage(), 5000000);
  assert.equal((await run(job, p)).status, "budget");
  assert.equal(p.calls.length, 1);
  await assert.rejects(
    () =>
      db.exec(
        "update private.tracking_settings set monthly_cap_micro_usd=5000001",
      ),
    /check constraint/,
  );
});
test("empty results and multiple returned posts have the same request charge, with no blind refunds", async () => {
  await ready();
  let job = await refresh();
  const p = provider([]);
  assert.equal((await run(job, p)).status, "done");
  assert.equal(await usage(), 200);
  await db.exec(
    "update private.tracking_accounts set due_at=clock_timestamp()-interval '1 second',checked_through=clock_timestamp()-interval '2 hours'",
  );
  job = await refresh();
  await run(
    job,
    provider(
      Array.from({ length: 20 }, (_, i) => tweet("joshdev", String(500 + i))),
    ),
  );
  assert.equal(await usage(), 300);
  assert.equal((await app(alice, "queue")).posts.length, 20);
});
test("provider outages retain the fixed reservation, back off across tabs, and never leak raw responses", async () => {
  await ready();
  const job = await refresh(),
    p = provider();
  await run(job, p, { maxRequests: 1 });
  let calls = 0;
  const failed = await run(job, {
    fetcher: async () => {
      calls++;
      return Response.json({ error: "secret raw response" }, { status: 429 });
    },
  });
  assert.equal(failed.status, "provider_error");
  assert.equal(await usage(), 200);
  assert.equal((await refresh()).status, "retry_later");
  await run(job, {
    fetcher: async () => {
      calls++;
      throw Error();
    },
  });
  assert.equal(calls, 1);
  assert.equal(
    (await rows("select checked_through from private.tracking_accounts"))[0]
      .checked_through,
    null,
  );
});
test("pagination resumes its frozen query without charging a new daily cycle or advancing past unread posts", async () => {
  await ready();
  const job = await refresh(),
    p = provider();
  await run(job, p, { maxRequests: 1 });
  let n = 0;
  const pages = {
    fetcher: async () =>
      Response.json({
        data: [tweet("joshdev", String(700 + n++))],
        hasNextPage: n < 2,
        nextCursor: n < 2 ? "second-page" : null,
      }),
  };
  await run(job, pages, { maxRequests: 1 });
  const frozen = (
    await rows("select * from private.tracking_batches where status='pending'")
  )[0];
  assert.equal(frozen.cursor, "second-page");
  assert.equal(
    (await rows("select checked_through from private.tracking_accounts"))[0]
      .checked_through,
    null,
  );
  assert.equal((await run(job, pages)).status, "done");
  assert.equal((await app(alice, "queue")).posts.length, 2);
  assert.equal((await app(alice, "status")).refreshes_used, 1);
  assert.equal(
    (
      await rows("select checked_through from private.tracking_accounts")
    )[0].checked_through.toISOString(),
    frozen.until_at.toISOString(),
  );
});
test("repeated cursors block costly loops until an audited administrator retry", async () => {
  await ready();
  const job = await refresh();
  await run(job, provider(), { maxRequests: 1 });
  const loop = {
    fetcher: async () =>
      Response.json({ data: [], hasNextPage: true, nextCursor: "same" }),
  };
  await run(job, loop);
  assert.equal((await refresh()).status, "volume_limit");
  const spending = await usage();
  await run(job, loop);
  assert.equal(await usage(), spending);
  await assert.rejects(
    () => admin("retry_imports", {}, alice),
    /ADMIN_REQUIRED/,
  );
  await admin("retry_imports");
  assert.equal((await refresh()).status, "pending");
});
test("suspension, revoked beta seats and revoked sessions stop an in-flight refresh before more spending", async () => {
  await ready();
  const job = await refresh(),
    p = provider();
  await run(job, p, { maxRequests: 1 });
  await admin("revoke", { id: alice.id });
  assert.equal((await run(job, p)).status, "cancelled");
  assert.equal(p.calls.length, 1);
  await admin("enroll", { username: "alice" });
  await db.query("delete from auth.sessions where id=$1", [alice.session]);
  assert.equal((await run(job, p)).status, "cancelled");
  assert.equal(p.calls.length, 1);
  const newSession = randomUUID();
  await db.query("insert into auth.sessions values($1,$2)", [
    newSession,
    alice.id,
  ]);
  alice.session = newSession;
  assert.equal((await refresh()).id, job.id);
  assert.equal((await app(alice, "status")).refreshes_used, 1);
  await db.query("update private.profiles set status='suspended' where id=$1", [
    alice.id,
  ]);
  assert.equal((await run(job, p)).status, "cancelled");
  assert.equal(await usage(), 100);
});
test("admin pause prevents further provider calls while cached posts and private completion remain usable", async () => {
  const { p } = await imported();
  await admin("toggle", { enabled: false });
  assert.equal((await refresh()).status, "paused");
  await app(alice, "complete", { id: tweet().id });
  assert.equal((await app(alice, "history")).posts.length, 1);
  assert.equal(p.calls.length, 2);
});
test("an expired post cannot be completed and its body is hidden from history even before another sync", async () => {
  await imported();
  await app(alice, "complete", { id: tweet().id });
  await db.exec(
    "update private.tracked_posts set published_at=clock_timestamp()-interval '25 hours',expires_at=clock_timestamp()-interval '1 hour'",
  );
  assert.equal((await app(alice, "queue")).posts.length, 0);
  assert.equal((await app(alice, "history")).posts[0].note, "");
  await assert.rejects(
    () => app(alice, "complete", { id: tweet().id }),
    /POST_UNAVAILABLE/,
  );
});
test("a removed account or admin-removed post cannot be revived by a retry", async () => {
  await imported();
  await admin("remove_post", { id: tweet().id });
  await db.exec(
    "update private.tracking_accounts set due_at=clock_timestamp()-interval '1 second',checked_through=clock_timestamp()-interval '2 hours'",
  );
  await run(await refresh(), provider());
  assert.equal((await app(alice, "queue")).posts.length, 0);
  assert.equal(
    (await rows("select body from private.tracked_posts"))[0].body,
    "",
  );
  await app(alice, "remove", {
    id: (await app(alice, "accounts")).accounts[0].id,
  });
  assert.equal((await refresh()).status, "fresh");
});
test("one-character handles and ordinary direct RPC/table access cannot bypass provider rules or billing controls", async () => {
  await ready();
  await assert.rejects(
    () => app(alice, "add", { handle: "x" }),
    /TRACKING_HANDLE_UNSUPPORTED/,
  );
  for (const sql of [
    "select public.tracking_service('lease','{}') as v",
    "select private.tracking_app_v1('status','{}') as v",
    "select * from private.tracking_refreshes",
  ])
    await assert.rejects(
      () => act("authenticated", alice, sql),
      /permission denied/,
    );
  await assert.rejects(
    () =>
      act(
        "anon",
        null,
        "select public.app_tracking_refresh('begin','{}') as v",
      ),
    /permission denied/,
  );
});
test("normalizers require explicit public identity, keep 64-bit IDs as strings and reject raw/error schemas", () => {
  assert.throws(() =>
    normalizeProfile(
      { data: { id: 1, username: "joshdev", name: "Josh", protected: false } },
      { handle: "joshdev" },
    ),
  );
  assert.throws(() =>
    normalizeProfile(
      { data: { id: "1", username: "joshdev", name: "Josh" } },
      { handle: "joshdev" },
    ),
  );
  assert.deepEqual(normalizeProfile({ data: null }, { handle: "joshdev" }), {
    available: false,
  });
  assert.deepEqual(
    normalizeProfile({ data: { protected: true } }, { handle: "joshdev" }),
    { available: false },
  );
  const batch = {
    accounts: [{ id: randomUUID(), handle: "joshdev", x_id: xid("joshdev") }],
    since_at: new Date(Date.now() - 86400000).toISOString(),
    until_at: new Date(Date.now() - 90000).toISOString(),
  };
  const page = normalizePage(
    {
      data: [
        tweet(),
        tweet("joshdev", "2", { replyTo: { tweetId: "1" } }),
        tweet("joshdev", "3", { retweetOf: { id: "1" } }),
      ],
      hasNextPage: false,
      nextCursor: null,
    },
    batch,
    Date.now(),
  );
  assert.equal(page.posts.length, 1);
  assert.equal(page.posts[0].id, "18446744073709551614");
  assert.equal(page.returned_count, 3);
  assert.throws(() =>
    normalizePage(
      { data: [tweet("joshdev", 123)], hasNextPage: false },
      batch,
      Date.now(),
    ),
  );
  assert.throws(() =>
    normalizePage(
      { data: [], hasNextPage: true, nextCursor: "" },
      batch,
      Date.now(),
    ),
  );
  assert.throws(() =>
    searchQuery({
      ...batch,
      accounts: [{ ...batch.accounts[0], handle: "x OR from:anyone" }],
    }),
  );
});
test("fixed-host provider transport rejects unsupported actions, malformed and oversized JSON without credentials in errors", async () => {
  for (const path of [
    "https://evil.test/search",
    "/like",
    "/search/../../account",
  ])
    await assert.rejects(() =>
      requestProvider(
        path,
        {},
        {
          apiKey: "secret-key",
          fetcher: () => {
            throw Error("must not fetch");
          },
        },
      ),
    );
  for (const response of [
    () => new Response("bad json"),
    () => new Response("x".repeat(1048577)),
    () => Response.json({ secret: "detail" }, { status: 500 }),
  ]) {
    await assert.rejects(
      () =>
        requestProvider(
          "/search",
          {},
          { apiKey: "secret-key", fetcher: async () => response() },
        ),
      (error) => !error.message.includes("secret"),
    );
  }
});
test("a 100-account queue accepts 500 posts across resumed pages without a per-user daily post cap", async () => {
  await ready();
  await app(alice, "remove", {
    id: (await app(alice, "accounts")).accounts[0].id,
  });
  for (let i = 0; i < 100; i++) {
    await db.exec("delete from private.rate_limits");
    await app(alice, "add", { handle: `creator${i}` });
  }
  await assert.rejects(
    () => app(alice, "add", { handle: "creator0" }),
    /TRACKING_DUPLICATE/,
  );
  await assert.rejects(
    () => app(alice, "add", { handle: "creator101", limit: 999999 }),
    /TRACKING_LIMIT/,
  );
  const job = await refresh(),
    calls = [];
  const p = {
    fetcher: async (input, options) => {
      const url = new URL(input);
      calls.push(url);
      assert.equal(options.headers["X-API-KEY"], "fixture-key");
      if (url.pathname.startsWith("/user/")) {
        const h = url.pathname.split("/").at(-1);
        return Response.json({
          data: { id: xid(h), username: h, name: h, protected: false },
        });
      }
      const handles = [
        ...url.searchParams.get("searchItem").matchAll(/from:([a-z0-9_]+)/g),
      ].map((m) => m[1]);
      const offset = Number(url.searchParams.get("cursor") || 0),
        all = handles.flatMap((h) =>
          Array.from({ length: 5 }, (_, i) =>
            tweet(h, String(100000 + Number(h.slice(7)) * 5 + i)),
          ),
        );
      const more = offset + 20 < all.length;
      return Response.json({
        data: all.slice(offset, offset + 20),
        hasNextPage: more,
        nextCursor: more ? String(offset + 20) : null,
      });
    },
  };
  let result;
  for (let i = 0; i < 20; i++) {
    result = await run(job, p);
    if (result.status !== "pending") break;
  }
  assert.equal(result.status, "done");
  assert.equal((await app(alice, "queue")).stats.remaining, 500);
  assert.equal((await app(alice, "status")).refreshes_used, 1);
  assert.equal(calls.length, 130);
  assert.equal(await usage(), 13000);
  assert.equal((await app(alice, "queue")).posts.length, 25);
});
test("upgrading a populated legacy importer preserves content, progress and usage, lowers the cap and pauses once", async () => {
  await imported();
  await app(alice, "complete", { id: tweet().id });
  const savedPost = (await rows("select * from private.tracked_posts"))[0],
    savedProgress = (await rows("select * from private.tracking_progress"))[0];
  await db.exec(
    "alter table private.tracking_settings drop constraint tracking_budget_v2_check;update private.tracking_settings set sync_mode='scheduled',monthly_cap_micro_usd=12000000;update private.tracking_usage set used_micro_usd=12345",
  );
  await db.exec(migration);
  assert.deepEqual(
    (await rows("select * from private.tracked_posts"))[0],
    savedPost,
  );
  assert.deepEqual(
    (await rows("select * from private.tracking_progress"))[0],
    savedProgress,
  );
  assert.equal(await usage(), 12345);
  assert.equal((await admin()).enabled, false);
  assert.equal(Number((await admin()).monthly_cap_usd), 5);
  await admin("toggle", { enabled: true });
  await db.exec(migration);
  assert.equal((await admin()).enabled, true);
});
test("monthly accounting rolls over in UTC without erasing the historical ledger", async () => {
  await ready();
  await db.exec(
    "insert into private.tracking_usage(month,used_micro_usd)values((date_trunc('month',clock_timestamp() at time zone 'UTC')-interval '1 month')::date,5000000)",
  );
  await run(await refresh(), provider());
  const u = await rows("select * from private.tracking_usage order by month");
  assert.equal(u.length, 2);
  assert.equal(Number(u[0].used_micro_usd), 5000000);
  assert.equal(Number(u[1].used_micro_usd), 200);
});
test("reported deleted or protected posts are removed and cannot expose stale cached text", async () => {
  await imported();
  await db.exec(
    "update private.tracking_accounts set due_at=clock_timestamp()-interval '1 second',checked_through=clock_timestamp()-interval '2 hours'",
  );
  await run(await refresh(), provider([{ id: tweet().id, unavailable: true }]));
  assert.equal((await app(alice, "queue")).posts.length, 0);
  assert.equal(
    (await rows("select body from private.tracked_posts"))[0].body,
    "",
  );
});
test("expired text is cleaned on status reads even when the provider budget is exhausted", async () => {
  await imported();
  await db.exec(
    "update private.tracked_posts set published_at=clock_timestamp()-interval '25 hours',expires_at=clock_timestamp()-interval '1 hour';update private.tracking_usage set used_micro_usd=5000000",
  );
  assert.equal((await app(alice, "status")).paused_reason, "budget");
  assert.equal(
    (await rows("select body from private.tracked_posts"))[0].body,
    "",
  );
  assert.equal(await usage(), 5000000);
});
