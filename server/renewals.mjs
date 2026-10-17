// Shared by the webhook, account cancellation and the owner's rollout script.
// Provider success must precede any local cancellation flag.
export const STOPPED_RENEWAL_STATUSES = new Set([
  "non-renewing",
  "cancelled",
  "complete",
]);

/**
 * @typedef {{subscription_code: string, status: string, email_token?: string}} Renewal
 * @typedef {(path: string, body?: unknown) => Promise<Renewal>} ProviderRequest
 */

/** @param {string} code @param {ProviderRequest} request */
export async function inspectRenewal(code, request) {
  if (!/^SUB_[A-Za-z0-9]+$/.test(code))
    throw new Error(
      "Invalid subscription code. Review this record in Paystack.",
    );
  const subscription = await request(
    `/subscription/${encodeURIComponent(code)}`,
  );
  if (subscription.subscription_code !== code || !subscription.status)
    throw new Error(
      "The provider subscription did not match. No change was made.",
    );
  return subscription;
}

/**
 * @param {string} code
 * @param {{request: ProviderRequest, sync: (value: {subscription_code: string, status: string, cancelled: boolean}) => Promise<unknown>}} options
 */
export async function stopRenewal(code, { request, sync }) {
  let subscription = await inspectRenewal(code, request);
  if (!STOPPED_RENEWAL_STATUSES.has(subscription.status)) {
    if (!["active", "attention"].includes(subscription.status))
      throw new Error(
        "Unknown renewal status. Review this subscription in Paystack.",
      );
    if (!subscription.email_token)
      throw new Error(
        "The provider email token is missing. No cancellation was recorded.",
      );
    await request("/subscription/disable", {
      code,
      token: subscription.email_token,
    });
    subscription = await inspectRenewal(code, request);
    if (!STOPPED_RENEWAL_STATUSES.has(subscription.status))
      throw new Error(
        "Cancellation is not confirmed yet. Retry before finishing the rollout.",
      );
  }
  await sync({
    subscription_code: code,
    status: subscription.status,
    cancelled: true,
  });
  return { status: subscription.status };
}
