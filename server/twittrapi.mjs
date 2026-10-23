// Read-only TwittrAPI integration. Each HTTP request costs at most the reserved
// standard tariff ($0.0001). Fetch and the database boundary are injectable.
// Only these two public-data endpoints are allowed; no X cookies or actions.
const API = "https://api.twittrapi.com";
const HANDLE = /^[a-z0-9_]{2,15}$/;
const ID = /^[1-9][0-9]{0,19}$/;
const DAY = 86400000;

export class TrackingProviderError extends Error {
  constructor(code = "provider_error") {
    super(code);
    this.code = code;
  }
}
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export async function requestProvider(
  path,
  params,
  { apiKey, fetcher = fetch },
) {
  if (
    !apiKey ||
    !(
      path === "/search" || /^\/user\/by\/username\/[a-z0-9_]{2,15}$/.test(path)
    )
  )
    throw new TrackingProviderError();
  const url = new URL(path, API);
  url.searchParams.set("format", "simple");
  for (const [key, value] of Object.entries(params))
    if (value !== undefined) url.searchParams.set(key, String(value));
  let response;
  try {
    response = await fetcher(url, {
      method: "GET",
      headers: { "X-API-KEY": apiKey, Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new TrackingProviderError();
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new TrackingProviderError();
  }
  const reader = response.body?.getReader();
  if (!reader) throw new TrackingProviderError("provider_schema");
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 1048576) {
        await reader.cancel();
        throw new Error();
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (!object(value)) throw new Error();
    return value;
  } catch {
    throw new TrackingProviderError("provider_schema");
  } finally {
    reader.releaseLock();
  }
}
export function normalizeProfile(value, expected) {
  if (value.data === null) return { available: false };
  const a = value.data;
  if (!object(a)) throw new TrackingProviderError("provider_schema");
  if (a.unavailable === true || a.protected === true)
    return { available: false };
  if (
    typeof a.id !== "string" ||
    !ID.test(a.id) ||
    typeof a.username !== "string" ||
    !HANDLE.test(a.username.toLowerCase()) ||
    a.username.toLowerCase() !== expected.handle ||
    typeof a.name !== "string" ||
    a.protected !== false
  )
    throw new TrackingProviderError("provider_schema");
  return {
    available: true,
    x_id: a.id,
    handle: a.username.toLowerCase(),
    name: Array.from(a.name).slice(0, 100).join("") || expected.handle,
  };
}
export function searchQuery(batch) {
  if (
    !Array.isArray(batch.accounts) ||
    !batch.accounts.length ||
    batch.accounts.length > 10 ||
    batch.accounts.some(
      (a) =>
        !HANDLE.test(a.handle) ||
        typeof a.x_id !== "string" ||
        !ID.test(a.x_id),
    )
  )
    throw new TrackingProviderError("provider_schema");
  const since = Math.floor(Date.parse(batch.since_at) / 1000),
    until = Math.floor(Date.parse(batch.until_at) / 1000);
  if (
    !Number.isSafeInteger(since) ||
    !Number.isSafeInteger(until) ||
    since >= until
  )
    throw new TrackingProviderError("provider_schema");
  return `(${batch.accounts.map((a) => `from:${a.handle}`).join(" OR ")}) since_time:${since} until_time:${until} -filter:replies -filter:retweets`;
}
export function normalizePage(value, batch, now) {
  if (
    !Array.isArray(value.data) ||
    value.data.length > 100 ||
    typeof value.hasNextPage !== "boolean" ||
    (value.hasNextPage &&
      (typeof value.nextCursor !== "string" ||
        !value.nextCursor ||
        value.nextCursor.length > 4000))
  )
    throw new TrackingProviderError("provider_schema");
  const identities = new Map(batch.accounts.map((a) => [a.x_id, a]));
  const posts = [],
    unavailable = new Set(),
    removed = new Set();
  for (const tweet of value.data) {
    if (!object(tweet)) throw new TrackingProviderError("provider_schema");
    if (
      tweet.unavailable === true &&
      typeof tweet.id === "string" &&
      ID.test(tweet.id)
    ) {
      removed.add(tweet.id);
      continue;
    }
    if (!object(tweet.author) || typeof tweet.author.id !== "string")
      throw new TrackingProviderError("provider_schema");
    const author = tweet.author,
      account = identities.get(author.id);
    if (!account) continue;
    if (author.protected === true || author.unavailable === true) {
      unavailable.add(account.id);
      continue;
    }
    if (author.protected !== false)
      throw new TrackingProviderError("provider_schema");
    if (tweet.replyTo || tweet.retweetOf) continue;
    if (
      typeof tweet.id !== "string" ||
      !ID.test(tweet.id) ||
      typeof tweet.text !== "string" ||
      typeof tweet.createdAt !== "string"
    )
      throw new TrackingProviderError("provider_schema");
    if (
      typeof author.username !== "string" ||
      author.username.toLowerCase() !== account.handle
    )
      continue;
    const posted = Date.parse(tweet.createdAt);
    if (
      !Number.isFinite(posted) ||
      posted <= now - DAY ||
      posted > now + 60000 ||
      posted < Date.parse(batch.since_at) ||
      posted > Date.parse(batch.until_at)
    )
      continue;
    posts.push({
      id: tweet.id,
      account_id: account.id,
      author_id: author.id,
      text: Array.from(tweet.text).slice(0, 10000).join(""),
      published_at: new Date(posted).toISOString(),
    });
  }
  return {
    returned_count: value.data.length,
    posts,
    unavailable_accounts: [...unavailable],
    removed_posts: [...removed],
    has_more: value.hasNextPage,
    next_cursor: value.hasNextPage ? value.nextCursor : "",
  };
}

export async function runTrackingSync({
  service,
  apiKey,
  refreshId,
  fetcher = fetch,
  clock = Date.now,
  maxRequests = 15,
  maxMillis = 18000,
}) {
  if (!apiKey) return { status: "not_configured", requests: 0, imported: 0 };
  if (!refreshId) return { status: "cancelled", requests: 0, imported: 0 };
  const lease = await service("lease", { refresh_id: refreshId });
  if (lease?.status !== "ready")
    return { status: lease?.status || "paused", requests: 0, imported: 0 };
  const started = clock(),
    result = { status: "pending", requests: 0, imported: 0 };
  const call = (action, payload = {}) =>
    service(action, { ...payload, lease: lease.lease });
  let failure = "",
    profileCount = 0;
  async function request(kind, context, path, params, normalize) {
    const reservation = await call("reserve", {
      kind,
      context_id: context.id,
      cursor: context.cursor || "",
    });
    if (reservation?.status !== "reserved") {
      result.status = reservation?.status || "paused";
      return false;
    }
    result.requests++;
    try {
      const value = normalize(
        await requestProvider(path, params, { apiKey, fetcher }),
      );
      const saved = await call(
        kind === "profile" ? "profile_result" : "page_result",
        { request_id: reservation.id, ...value },
      );
      if (saved?.status === "cancelled") {
        result.status = "cancelled";
        return false;
      }
      if (kind === "search") result.imported += value.posts.length;
      return true;
    } catch (error) {
      // Never retry/refund an uncertain request automatically. Keep its fixed
      // reservation and persist backoff, including failures after settlement.
      await call("request_failed", { request_id: reservation.id });
      throw error;
    }
  }
  try {
    while (result.requests < maxRequests && clock() - started < maxMillis) {
      const profile = profileCount < 10 ? await call("next_profile") : null;
      if (profile?.status) {
        result.status = profile.status;
        break;
      }
      if (profile?.id) {
        profileCount++;
        if (
          !(await request(
            "profile",
            profile,
            `/user/by/username/${profile.handle}`,
            {},
            (v) => normalizeProfile(v, profile),
          ))
        )
          break;
        continue;
      }
      const batch = await call("next_batch");
      if (batch?.status) {
        result.status = batch.status;
        break;
      }
      if (!batch) break;
      if (batch.retry) continue;
      if (!batch.accounts?.length) break;
      if (
        !(await request(
          "search",
          batch,
          "/search",
          {
            searchItem: searchQuery(batch),
            category: "Latest",
            count: 20,
            ...(batch.cursor ? { cursor: batch.cursor } : {}),
          },
          (v) => normalizePage(v, batch, Date.parse(batch.until_at) + 90000),
        ))
      )
        break;
    }
    if (result.status === "pending") {
      const state = await call("finish");
      result.status = state?.status || "pending";
    }
  } catch (error) {
    failure =
      error instanceof TrackingProviderError ? error.code : "sync_error";
    result.status = failure;
  } finally {
    await call("release", {
      error: failure || (result.status === "budget" ? "budget" : ""),
    });
  }
  return result;
}
