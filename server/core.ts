import {
  createClient,
  type Session,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { DomainError } from "../lib/domain";
import { PaymentValidationError } from "./payment-validation";
import { cookies } from "next/headers";
import { createHmac, timingSafeEqual } from "node:crypto";
export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function config() {
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new AppError(
      "Live accounts are not available yet. You can explore the sample workspace.",
      503,
    );
  return { url, key };
}
export function authClient() {
  const { url, key } = config();
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
export function adminClient() {
  const { url } = config();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key)
    throw new AppError(
      "Account services are being configured. Please try again later.",
      503,
    );
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
export async function saveSession(s: Session) {
  const c = await cookies(),
    secure = process.env.NODE_ENV === "production";
  const opts = {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
  c.set("ll_access", s.access_token, opts);
  c.set("ll_refresh", s.refresh_token, opts);
}
export async function clearSession() {
  const c = await cookies();
  for (const name of ["ll_access", "ll_refresh", "ll_recovery"])
    c.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
}
export async function session(): Promise<{
  client: SupabaseClient;
  user: User;
  session: Session;
}> {
  const c = await cookies(),
    access = c.get("ll_access")?.value,
    refresh = c.get("ll_refresh")?.value;
  if (!access || !refresh)
    throw new AppError("Your session has expired. Please log in again.", 401);
  const client = authClient();
  const result = await client.auth.setSession({
    access_token: access,
    refresh_token: refresh,
  });
  if (result.error || !result.data.session || !result.data.user)
    throw new AppError("Your session has expired. Please log in again.", 401);
  if (result.data.session.access_token !== access)
    await saveSession(result.data.session);
  return { client, user: result.data.user, session: result.data.session };
}
const errors: Record<string, string> = {
  TRACKING_INVITE_REQUIRED:
    "Automatic X tracking is limited to ten approved beta testers. Ask the Looplane team for access.",
  TRACKING_LIMIT:
    "You can track up to 100 X accounts in this beta. Remove one to add another.",
  TRACKING_DUPLICATE: "You are already tracking this X account.",
  TRACKING_PAUSED: "Automatic tracking is paused. Your saved progress is safe.",
  TRACKING_SEATS_FULL:
    "All ten API beta places are taken. Remove a tester before adding another.",
  TRACKING_USER_NOT_READY:
    "Use the Looplane username of an active account with a verified email address.",
  TRACKING_LEASE_REQUIRED:
    "This refresh has ended. Return to your queue to continue checking for posts.",
  TRACKING_HANDLE_UNSUPPORTED:
    "Automatic tracking currently supports X usernames with 2–15 letters, numbers or underscores.",
  RATE_LIMIT: "Too many requests. Please wait before trying again.",
  AUTH_REQUIRED: "Your session has expired. Please log in again.",
  ACCESS_EXPIRED:
    "Your account cannot access the workspace. Please refresh or contact support.",
  VERIFY_ACCOUNT: "Verify your email address first.",
  BILLING_DISABLED: "Looplane is free during beta. No payment was started.",
  TRIAL_RETIRED:
    "Free trials have ended. Verified accounts now have free beta access.",
  POST_LIMIT:
    "Your account's post allowance has been reached. Please check your plan.",
  MUTUAL_LIMIT:
    "Your account's mutual allowance has been reached. Please check your plan.",
  MEMBER_NOT_FOUND:
    "This creator is not on Looplane yet. Ask them to create an account, then add their X handle.",
  SELF_MUTUAL: "You cannot add yourself as a mutual.",
  INVALID_REQUEST: "This request is no longer available.",
  OTHER_ACCESS_EXPIRED:
    "This creator must verify their email and have an active account before connecting.",
  ACCOUNT_RESTRICTED: "This account is currently restricted.",
  POST_UNAVAILABLE:
    "This post has expired or is no longer available. Move to the next post.",
  INVALID_POST: "Use a valid post link from the X handle on your profile.",
  INVALID_HANDLE:
    "Use 1–15 letters, numbers, or underscores for your X handle.",
  NOT_FOUND: "That item is no longer available.",
  ADMIN_REQUIRED: "Only authorized administrators can access this page.",
  SUBSCRIPTION_EXISTS:
    "You already have a subscription. Use Manage subscription instead.",
  PAYMENT_MISMATCH: "Your previous payment could not be verified.",
  CANCEL_CARD_RENEWAL:
    "Cancel your automatic card renewal before paying by bank transfer. Your paid time will be kept.",
  MANUAL_ACCESS_ACTIVE:
    "You already have prepaid access. Renew by transfer, or start a card subscription after your paid period ends.",
};
export function dbError(e: { message?: string; code?: string } | null) {
  if (!e) return;
  const message = e.message || "";
  const key = Object.keys(errors).find((k) => message.includes(k));
  if (key)
    throw new AppError(
      errors[key],
      ["BILLING_DISABLED", "TRIAL_RETIRED"].includes(key)
        ? 410
        : key === "RATE_LIMIT"
          ? 429
          : key === "AUTH_REQUIRED"
            ? 401
            : [
                  "ADMIN_REQUIRED",
                  "ACCESS_EXPIRED",
                  "ACCOUNT_RESTRICTED",
                  "TRACKING_INVITE_REQUIRED",
                ].includes(key)
              ? 403
              : 409,
    );
  if (e.code === "23505")
    throw new AppError(
      "This username, connection or post is already registered.",
      409,
    );
  if (e.code === "23514" || e.code === "23502" || e.code === "22P02")
    throw new AppError(
      "Some details are invalid. Please check your entries.",
      422,
    );
  console.error("Database request failed", { code: e.code });
  throw new AppError("We couldn’t save that change. Please try again.", 500);
}
export async function rpc(
  client: SupabaseClient,
  name: string,
  args: Record<string, unknown> = {},
) {
  const { data, error } = await client.rpc(name, args);
  dbError(error);
  return data;
}
export async function billing(
  action: string,
  payload: Record<string, unknown> = {},
) {
  return rpc(adminClient(), "billing_service", { action, payload });
}
export function guardOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const allowed = process.env.APP_URL || new URL(req.url).origin;
  if (!origin || origin !== new URL(allowed).origin)
    throw new AppError(
      "This request could not be verified. Refresh the page and try again.",
      403,
    );
}
export async function body(req: Request) {
  if (Number(req.headers.get("content-length") || 0) > 16384)
    throw new AppError("This request is too large.", 413);
  if (!req.headers.get("content-type")?.includes("application/json"))
    throw new AppError("Expected a JSON request.", 415);
  const text = await req.text();
  if (text.length > 16384)
    throw new AppError("This request is too large.", 413);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new AppError("This request is invalid.", 422);
  }
}
function secret() {
  const key = process.env.SECURITY_HMAC_KEY;
  if (!key || key.length < 32)
    throw new AppError(
      "Account protection is being configured. Please try again later.",
      503,
    );
  return key;
}
export async function limit(
  req: Request,
  action: string,
  identity = "",
  max = 30,
  seconds = 60,
) {
  const fingerprint = createHmac("sha256", secret())
    .update(
      `${action}:${identity || req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown"}`,
    )
    .digest("hex");
  const allowed = await rpc(adminClient(), "service_rate", {
    bucket: fingerprint,
    limit_count: max,
    window_seconds: seconds,
  });
  if (!allowed)
    throw new AppError(
      "Too many attempts. Please wait before trying again.",
      429,
    );
}
export async function reauthenticate(
  user: User,
  password: string,
  captchaToken?: string,
) {
  if (!password) throw new AppError("Enter your current password first.");
  const client = authClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email!,
    password,
    options: { captchaToken },
  });
  if (error || !data.session || data.user.id !== user.id)
    throw new AppError("Your current password was not recognized.", 401);
  await saveSession(data.session);
  return { client, session: data.session };
}
export async function recoveryGrant(id: string) {
  const value = `${id}.${Date.now() + 600000}`,
    signature = createHmac("sha256", secret())
      .update(`recovery:${value}`)
      .digest("hex");
  (await cookies()).set("ll_recovery", `${value}.${signature}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
}
export async function assertRecovery(id: string) {
  const value = (await cookies()).get("ll_recovery")?.value || "";
  const [uid, end, sig] = value.split(".");
  if (uid !== id || Number(end) <= Date.now() || !sig)
    throw new AppError("Open a valid password reset link first.", 403);
  const expected = createHmac("sha256", secret())
    .update(`recovery:${uid}.${end}`)
    .digest("hex");
  if (
    sig.length !== expected.length ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  )
    throw new AppError("Your password reset link is invalid.", 403);
}
export function respondError(e: unknown) {
  if (
    e instanceof AppError ||
    e instanceof PaymentValidationError ||
    e instanceof DomainError
  )
    return Response.json(
      { error: e.message },
      {
        status: e.status,
        headers: {
          "Cache-Control": "no-store",
          ...(e.status === 429 ? { "Retry-After": "60" } : {}),
        },
      },
    );
  console.error("Request failed", { name: (e as Error)?.name });
  return Response.json(
    { error: "Something went wrong. Please try again." },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}
