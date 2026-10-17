import { createHash } from "node:crypto";
import { AppError, billing } from "./core";
import { BILLING_ENABLED, FREE_BETA_MESSAGE } from "../lib/product";
import { stopRenewal } from "./renewals.mjs";
import {
  validateCharge,
  validateTransfer,
  validSignature,
  type VerifiedCharge,
} from "./payment-validation";
type PlanRecord = {
  id: number;
  plan_code: string;
  amount: number;
  currency: string;
  interval: string;
};
type SubscriptionRecord = {
  subscription_code: string;
  status: string;
  amount: number;
  email_token: string;
  next_payment_date: string;
  customer: { customer_code: string };
  plan: PlanRecord;
  authorization?: { authorization_code?: string };
  most_recent_invoice?: {
    transaction: number | string | { id: number | string };
    paid: boolean | number;
    period_end: string;
  };
};
function key() {
  const value = process.env.PAYSTACK_SECRET_KEY;
  if (!value)
    throw new AppError(
      "Previous payment services are unavailable. Please contact support; do not pay again.",
      503,
    );
  return value;
}
function planCode() {
  const code = process.env.PAYSTACK_CREATOR_PLAN_CODE;
  if (!code) throw new AppError("The Creator plan is not configured yet.", 503);
  return code;
}
function providerMode() {
  const value = key();
  if (value.startsWith("sk_live_")) return "live";
  if (value.startsWith("sk_test_")) return "test";
  throw new AppError(
    "Payment configuration is incomplete. No payment was started.",
    503,
  );
}
export async function paystack<T = Record<string, string>>(
  path: string,
  data?: unknown,
): Promise<T> {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method: data ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/json",
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const result = (await res.json()) as { status: boolean; data: T };
  if (!res.ok || !result.status)
    throw new AppError(
      "The payment provider is temporarily unavailable. Please try again.",
      502,
    );
  return result.data;
}
export async function checkout(
  userId: string,
  email: string,
  paymentKind: "subscription" | "transfer" = "subscription",
) {
  if (!BILLING_ENABLED) throw new AppError(FREE_BETA_MESSAGE, 410);
  const mode = providerMode();
  if (paymentKind === "subscription") {
    const plan = await paystack<PlanRecord>(
      `/plan/${encodeURIComponent(planCode())}`,
    );
    if (
      plan.amount !== 100000 ||
      plan.currency !== "NGN" ||
      plan.interval !== "monthly"
    )
      throw new AppError(
        "The configured payment plan is incorrect. No payment was started.",
        503,
      );
  }
  const intent = await billing("prepare", {
    user_id: userId,
    payment_kind: paymentKind,
    provider_mode: mode,
  });
  if (intent.payment_kind !== paymentKind || intent.provider_mode !== mode)
    throw new AppError(
      "The payment update is not installed yet. No payment was started.",
      503,
    );
  if (intent.url) return { url: intent.url };
  const origin = process.env.APP_URL;
  if (!origin) throw new AppError("Checkout is not configured yet.", 503);
  const p = await paystack("/transaction/initialize", {
    email,
    amount: 100000,
    currency: "NGN",
    ...(paymentKind === "subscription" ? { plan: planCode() } : {}),
    reference: intent.reference,
    channels: [paymentKind === "transfer" ? "bank_transfer" : "card"],
    callback_url: `${origin}/app/subscription`,
  });
  if (!p.authorization_url?.startsWith("https://checkout.paystack.com/"))
    throw new AppError("Checkout returned an unexpected address.", 502);
  await billing("checkout_url", {
    reference: intent.reference,
    url: p.authorization_url,
  });
  return { url: p.authorization_url };
}
export async function verifyPayment(
  reference: string,
  expectedUserId?: string,
  subscriptionHint?: string,
  invoice?: {
    subscriptionCode: string;
    transactionId: string;
    periodEnd: string;
  },
) {
  if (!/^[A-Za-z0-9._=-]{1,150}$/.test(reference))
    throw new AppError("Invalid payment reference.", 422);
  const charge = await paystack<VerifiedCharge>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  if (["pending", "ongoing", "processing", "queued"].includes(charge.status))
    throw new AppError(
      "Payment is not confirmed yet. If you have already paid, wait a moment and check again. Do not pay again.",
      409,
    );
  const mode = providerMode();
  validateCharge(charge, reference, mode === "live");
  const mapping = await billing("lookup", {
    reference,
    customer_code: charge.customer.customer_code,
  });
  if (
    !mapping?.user_id ||
    (expectedUserId && mapping.user_id !== expectedUserId)
  )
    throw new AppError("This payment does not belong to your account.", 403);
  if (
    mapping.checkout?.provider_mode &&
    mapping.checkout.provider_mode !== mode
  )
    throw new AppError(
      "This payment belongs to a different payment environment.",
      409,
    );
  if (mapping.checkout?.payment_kind === "transfer") {
    validateTransfer(charge);
    if (mapping.already_processed) return { ok: true };
    await billing("complete_transfer", {
      user_id: mapping.user_id,
      transaction_id: String(charge.id),
      reference,
      amount: charge.amount,
      currency: charge.currency,
      paid_at: charge.paid_at,
      channel: charge.channel,
      provider_mode: mode,
    });
    return { ok: true };
  }
  if (charge.channel === "bank_transfer")
    throw new AppError(
      "This transfer has no matching Looplane transfer checkout. Please contact support if you were charged.",
      409,
    );
  if (mapping.already_processed) {
    if (!BILLING_ENABLED && mapping.billing?.subscription_code)
      await stopLegacyRenewal(mapping.billing.subscription_code);
    return { ok: true };
  }
  if (
    mapping.billing?.customer_code &&
    mapping.billing.customer_code !== charge.customer.customer_code
  )
    throw new AppError("The payment customer did not match.", 409);
  let subscriptionCode =
    subscriptionHint ||
    (!mapping.checkout ? mapping.billing?.subscription_code : undefined);
  if (!subscriptionCode) {
    const plan = await paystack<PlanRecord>(
      `/plan/${encodeURIComponent(planCode())}`,
    );
    const list = await paystack<SubscriptionRecord[]>(
      `/subscription?customer=${charge.customer.id}&plan=${plan.id}&perPage=50`,
    );
    const matches = (Array.isArray(list) ? list : []).filter(
      (s: SubscriptionRecord) =>
        s.authorization?.authorization_code ===
          charge.authorization?.authorization_code &&
        s.plan?.plan_code === planCode() &&
        s.customer?.customer_code === charge.customer.customer_code &&
        ["active", "non-renewing"].includes(s.status),
    );
    if (matches.length !== 1)
      throw new AppError(
        "Payment received; subscription confirmation is still pending. Please check again shortly.",
        409,
      );
    subscriptionCode = matches[0].subscription_code;
  }
  const sub = await paystack<SubscriptionRecord>(
    `/subscription/${encodeURIComponent(subscriptionCode)}`,
  );
  if (
    sub.customer?.customer_code !== charge.customer.customer_code ||
    sub.plan?.plan_code !== planCode() ||
    sub.amount !== 100000
  )
    throw new AppError(
      "The subscription details did not match your payment.",
      409,
    );
  const chargePlan =
    charge.plan_object?.plan_code ||
    (typeof charge.plan === "object" ? charge.plan?.plan_code : charge.plan);
  if (chargePlan && chargePlan !== planCode())
    throw new AppError("This payment is for a different plan.", 409);
  const correlatedInvoice =
    invoice &&
    invoice.subscriptionCode === sub.subscription_code &&
    invoice.transactionId === String(charge.id)
      ? invoice
      : null;
  const recent = sub.most_recent_invoice;
  const verifiedInvoice =
    recent &&
    String(
      typeof recent.transaction === "object"
        ? recent.transaction.id
        : recent.transaction,
    ) === String(charge.id) &&
    recent.paid
      ? recent
      : null;
  if (!mapping.checkout && !correlatedInvoice && !verifiedInvoice)
    throw new AppError(
      "The renewal invoice is still being confirmed. Please check again shortly.",
      409,
    );
  const end = Date.parse(
      correlatedInvoice?.periodEnd ||
        verifiedInvoice?.period_end ||
        sub.next_payment_date,
    ),
    start = Date.parse(charge.paid_at);
  if (!Number.isFinite(end) || end <= start || end > start + 32 * 86400000)
    throw new AppError(
      "Your billing period is still being confirmed. Please check again shortly.",
      409,
    );
  await billing("complete", {
    provider_mode: mode,
    user_id: mapping.user_id,
    transaction_id: String(charge.id),
    reference,
    amount: charge.amount,
    currency: charge.currency,
    paid_at: charge.paid_at,
    period_end: new Date(end).toISOString(),
    customer_code: charge.customer.customer_code,
    subscription_code: sub.subscription_code,
    email_token: sub.email_token,
    status: sub.status,
    cancelled: ["non-renewing", "cancelled", "complete"].includes(sub.status),
  });
  if (!BILLING_ENABLED) await stopLegacyRenewal(sub.subscription_code);
  return { ok: true };
}
export async function manage(userId: string) {
  if (!BILLING_ENABLED) throw new AppError(FREE_BETA_MESSAGE, 410);
  const b = await billing("own", { user_id: userId });
  if (!b?.subscription_code)
    throw new AppError("No subscription was found.", 404);
  const result = await paystack(
    `/subscription/${encodeURIComponent(b.subscription_code)}/manage/link`,
  );
  if (!result.link?.startsWith("https://"))
    throw new AppError("The management link is unavailable.", 502);
  return { url: result.link };
}
export async function cancel(userId: string) {
  const b = await billing("own", { user_id: userId });
  if (!b?.subscription_code) return { ok: true };
  await stopLegacyRenewal(b.subscription_code);
  return { ok: true };
}
async function stopLegacyRenewal(code: string) {
  try {
    return await stopRenewal(code, {
      request: (path, data) => paystack<SubscriptionRecord>(path, data),
      sync: (value) => billing("sync", value),
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "We couldn’t confirm that the previous renewal has stopped. Please try again or contact support.",
      502,
    );
  }
}
export async function webhook(req: Request) {
  const raw = await req.text();
  if (raw.length > 262144) throw new AppError("Payload too large.", 413);
  if (
    !validSignature(raw, req.headers.get("x-paystack-signature") || "", key())
  )
    throw new AppError("Invalid webhook signature.", 401);
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    throw new AppError("Invalid JSON.", 400);
  }
  const eventKey = createHash("sha256").update(raw).digest("hex");
  const previous = await billing("event", {
    key: eventKey,
    type: String(event.event),
  });
  if (previous.processed) return { ok: true };
  try {
    const d = event.data || {};
    if (event.event === "charge.success")
      await verifyPayment(
        String(d.reference),
        undefined,
        d.subscription?.subscription_code,
      );
    else if (event.event === "invoice.update" && d.paid && d.transaction) {
      const txn =
        typeof d.transaction === "object"
          ? d.transaction
          : await paystack(`/transaction/${encodeURIComponent(d.transaction)}`);
      if (!txn.reference || !d.subscription?.subscription_code)
        throw new AppError("Invoice correlation is pending.", 409);
      await verifyPayment(
        txn.reference,
        undefined,
        d.subscription.subscription_code,
        {
          subscriptionCode: d.subscription.subscription_code,
          transactionId: String(txn.id),
          periodEnd: d.period_end,
        },
      );
    } else if (
      [
        "subscription.create",
        "subscription.not_renew",
        "subscription.disable",
      ].includes(event.event)
    ) {
      const sub = await paystack<SubscriptionRecord>(
        `/subscription/${encodeURIComponent(d.subscription_code)}`,
      );
      await billing("sync", {
        subscription_code: sub.subscription_code,
        status: sub.status,
        cancelled: ["non-renewing", "cancelled", "complete"].includes(
          sub.status,
        ),
      });
      if (!BILLING_ENABLED) {
        const owner = await billing("free_beta_subscription_owner", {
          subscription_code: sub.subscription_code,
        });
        if (owner?.user_id) await stopLegacyRenewal(sub.subscription_code);
      }
    } else if (event.event === "invoice.payment_failed") {
      /* No verified paid period is extended on failure. */
    } else if (
      ["refund.processed", "charge.dispute.create"].includes(event.event)
    ) {
      const ref = d.transaction?.reference || d.transaction_reference;
      if (ref) await billing("reverse", { reference: ref });
      else
        throw new AppError(
          "Transaction correlation required for reversal.",
          409,
        );
    }
    await billing("event_done", { key: eventKey });
    return { ok: true };
  } catch (e) {
    await billing("event_failed", { key: eventKey });
    throw e;
  }
}
