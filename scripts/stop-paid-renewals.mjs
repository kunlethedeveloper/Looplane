import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  inspectRenewal,
  stopRenewal,
  STOPPED_RENEWAL_STATUSES,
} from "../server/renewals.mjs";

/**
 * All rows come from the service-only, cursor-paginated free-beta RPC.
 * Dry runs never call disable or sync. Never print provider responses or keys.
 */
export async function stopPaidRenewals({
  billing,
  provider,
  apply = false,
  log = console.log,
}) {
  let after = "",
    checked = 0,
    stopped = 0,
    needsCancellation = 0,
    failed = 0;
  for (;;) {
    const page = await billing("free_beta_subscriptions", { after });
    if (page?.mode !== "free_beta" || !Array.isArray(page.subscriptions))
      throw new Error(
        "Install the free-beta database migration before running this script.",
      );
    for (const row of page.subscriptions) {
      checked++;
      try {
        if (apply) {
          await stopRenewal(row.subscription_code, {
            request: provider,
            sync: (value) => billing("sync", value),
          });
          stopped++;
          log(`${row.subscription_code}: renewal stopped and verified.`);
        } else {
          const subscription = await inspectRenewal(
            row.subscription_code,
            provider,
          );
          const alreadyStopped = STOPPED_RENEWAL_STATUSES.has(
            subscription.status,
          );
          if (!alreadyStopped) needsCancellation++;
          log(
            `${row.subscription_code}: ${alreadyStopped ? "already stopped" : "needs cancellation"} (read-only check).`,
          );
        }
      } catch {
        failed++;
        log(
          `${row.subscription_code}: could not confirm cancellation. Check the matching Paystack mode and retry.`,
        );
      }
    }
    if (!page.has_more) break;
    const next = page.subscriptions.at(-1)?.user_id;
    if (!next || next <= after)
      throw new Error(
        "Invalid pagination cursor. No further changes were made.",
      );
    after = next;
  }
  const result = { checked, stopped, needsCancellation, failed };
  log(
    `${apply ? "Apply" : "Dry run"}: checked ${checked}; confirmed stopped ${stopped}; needing cancellation ${needsCancellation}; failed ${failed}.`,
  );
  if (!checked)
    log(
      "No linked subscriptions found. Also review the Looplane plan in the Paystack dashboard for any unlinked subscriptions.",
    );
  return result;
}

async function main() {
  if (process.argv.slice(2).some((arg) => arg !== "--apply"))
    throw new Error(
      "Usage: node --env-file=.env.local scripts/stop-paid-renewals.mjs [--apply]",
    );
  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret)
    throw new Error(
      "Set SUPABASE_URL and SUPABASE_SECRET_KEY in your local .env.local file.",
    );
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(parsed.hostname)
  )
    throw new Error("Use an HTTPS Supabase project URL.");
  const client = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = await stopPaidRenewals({
    apply: process.argv.includes("--apply"),
    billing: async (action, payload) => {
      const { data, error } = await client.rpc("billing_service", {
        action,
        payload,
      });
      if (error)
        throw new Error(
          "Database request failed. Check the project credentials and free-beta migration.",
        );
      return data;
    },
    provider: async (path, body) => {
      const key = process.env.PAYSTACK_SECRET_KEY || "";
      if (!/^sk_(test|live)_[A-Za-z0-9_]+$/.test(key))
        throw new Error("Configure the matching Paystack secret key locally.");
      const response = await fetch(`https://api.paystack.co${path}`, {
        method: body ? "POST" : "GET",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(12000),
      });
      const value = await response.json();
      if (!response.ok || value.status !== true)
        throw new Error("Paystack could not confirm this subscription.");
      return value.data;
    },
  });
  if (result.failed) process.exitCode = 1;
  else if (!process.argv.includes("--apply") && result.needsCancellation)
    process.exitCode = 2;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
