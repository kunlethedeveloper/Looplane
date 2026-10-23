// Read-only TwitterAPI.io adapter. Kept independent of Next for deterministic
// tests: fetch and the service-role database boundary are explicit dependencies.
// No X credentials, posting, likes, follows, replies, or paid stream endpoints.
const API = "https://api.twitterapi.io";
const HANDLE = /^[a-z0-9_]{1,15}$/;
const ID = /^[1-9][0-9]{0,19}$/;
const DAY = 86400000;

export class TrackingProviderError extends Error {
  constructor(code = "provider_error") {
    super(code);
    this.code = code;
  }
}
function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function unavailable(value) {
  return (
    value.unavailable === true ||
    value.isProtected === true ||
    value.protected === true ||
    value.isPrivate === true ||
    /protected|private|suspended|deleted/i.test(
      String(value.unavailableReason || ""),
    ) ||
    (Array.isArray(value.withheldInCountries) &&
      value.withheldInCountries.length > 0)
  );
}
export async function requestProvider(
  path,
  params,
  { apiKey, fetcher = fetch },
) {
  if (
    !["/twitter/user/info", "/twitter/tweet/advanced_search"].includes(path) ||
    !apiKey
  )
    throw new TrackingProviderError();
  const url = new URL(path, API);
  for (const [key, value] of Object.entries(params))
    if (value !== undefined) url.searchParams.set(key, String(value));
  let response;
  try {
    response = await fetcher(url, {
      method: "GET",
      headers: { "X-API-Key": apiKey, Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new TrackingProviderError();
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new TrackingProviderError();
  }
  // Bound provider payloads before parsing; never log raw responses or API keys.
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
        throw new TrackingProviderError("provider_schema");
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
  } catch (error) {
    if (error instanceof TrackingProviderError) throw error;
    throw new TrackingProviderError("provider_schema");
  } finally {
    reader.releaseLock();
  }
}
export function normalizeProfile(value, expected) {
  if (
    value.status === "error" &&
    /not found|does not exist|suspended|protected|unavailable/i.test(
      String(value.msg),
    )
  )
    return { available: false };
  if (value.status !== "success" || !object(value.data))
    throw new TrackingProviderError("provider_schema");
  const a = value.data;
  if (unavailable(a)) return { available: false };
  const handle = typeof a.userName === "string" ? a.userName.toLowerCase() : "";
  if (
    typeof a.id !== "string" ||
    !ID.test(a.id) ||
    !HANDLE.test(handle) ||
    handle !== expected.handle ||
    typeof a.name !== "string"
  )
    throw new TrackingProviderError("provider_schema");
  return {
    available: true,
    x_id: a.id,
    handle,
    name: a.name.slice(0, 100) || handle,
  };
}
export function searchQuery(batch) {
  if (
    !Array.isArray(batch.accounts) ||
    batch.accounts.length < 1 ||
    batch.accounts.length > 10 ||
    batch.accounts.some((a) => !HANDLE.test(a.handle) || !ID.test(a.x_id))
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
    !Array.isArray(value.tweets) ||
    value.tweets.length > 100 ||
    typeof value.has_next_page !== "boolean" ||
    (value.has_next_page &&
      (typeof value.next_cursor !== "string" ||
        !value.next_cursor ||
        value.next_cursor.length > 4000))
  )
    throw new TrackingProviderError("provider_schema");
  const posts = [];
  const unavailableAccounts = new Set();
  const identities = new Map(batch.accounts.map((a) => [a.x_id, a]));
  for (const tweet of value.tweets) {
    // Count every raw result for billing, including unsupported/duplicate posts.
    if (!object(tweet) || !object(tweet.author))
      throw new TrackingProviderError("provider_schema");
    const a = tweet.author,
      account = identities.get(a.id);
    if (!account) continue;
    if (unavailable(a)) {
      unavailableAccounts.add(account.id);
      continue;
    }
    if (
      tweet.isReply === true ||
      tweet.retweeted_tweet ||
      tweet.isRetweet === true
    )
      continue;
    if (
      typeof tweet.id !== "string" ||
      !ID.test(tweet.id) ||
      typeof tweet.text !== "string" ||
      typeof tweet.createdAt !== "string"
    )
      throw new TrackingProviderError("provider_schema");
    const handle =
      typeof a.userName === "string" ? a.userName.toLowerCase() : "";
    if (handle !== account.handle) continue; // A renamed or reassigned handle is not the same identity.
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
      author_id: a.id,
      text: Array.from(tweet.text).slice(0, 10000).join(""),
      published_at: new Date(posted).toISOString(),
    });
  }
  return {
    returned_count: value.tweets.length,
    posts,
    unavailable_accounts: [...unavailableAccounts],
    has_more: value.has_next_page,
    next_cursor: value.has_next_page ? value.next_cursor : "",
  };
}

export async function runTrackingSync({
  service,
  apiKey,
  fetcher = fetch,
  clock = Date.now,
  maxRequests = 100,
  maxMillis = 180000,
}) {
  if (!apiKey) return { status: "not_configured", requests: 0, imported: 0 };
  const lease = await service("lease", {});
  if (lease?.status !== "ready")
    return { status: lease?.status || "paused", requests: 0, imported: 0 };
  const started = clock(),
    result = { status: "ok", requests: 0, imported: 0 };
  let failure = "",
    profileCount = 0;
  const call = (action, payload = {}) =>
    service(action, { ...payload, lease: lease.lease });
  async function request(kind, context, path, params, normalize) {
    const reservation = await call("reserve", {
      kind,
      context_id: context.id,
      cursor: context.cursor || "",
    });
    if (reservation.status !== "reserved") {
      result.status = reservation.status;
      if (reservation.status === "budget") failure = "budget";
      return false;
    }
    result.requests++;
    try {
      const response = await requestProvider(path, params, { apiKey, fetcher });
      const payload = normalize(response);
      await call(kind === "profile" ? "profile_result" : "page_result", {
        request_id: reservation.id,
        ...payload,
      });
      if (kind === "search") result.imported += payload.posts.length;
      return true;
    } catch (error) {
      // An interrupted request might have been billed. Keep the reservation,
      // back off, and retry only on a later run. Never blindly refund it.
      await call("request_failed", { request_id: reservation.id });
      throw error;
    }
  }
  try {
    while (result.requests < maxRequests && clock() - started < maxMillis) {
      // Resolve at most 25 profiles per run so new additions cannot starve polling.
      const profile = profileCount < 25 ? await call("next_profile") : null;
      if (profile) {
        profileCount++;
        if (
          !(await request(
            "profile",
            profile,
            "/twitter/user/info",
            { userName: profile.handle },
            (v) => normalizeProfile(v, profile),
          ))
        )
          break;
        continue;
      }
      const batch = await call("next_batch");
      if (!batch) break;
      if (batch.retry) continue;
      if (!batch.accounts?.length) break;
      const query = searchQuery(batch);
      if (
        !(await request(
          "search",
          batch,
          "/twitter/tweet/advanced_search",
          {
            query,
            queryType: "Latest",
            ...(batch.cursor ? { cursor: batch.cursor } : {}),
          },
          (v) => normalizePage(v, batch, Date.parse(batch.until_at) + 90000),
        ))
      )
        break;
    }
  } catch (error) {
    failure =
      error instanceof TrackingProviderError ? error.code : "sync_error";
    result.status = failure;
  } finally {
    await call("release", { error: failure });
  }
  return result;
}
