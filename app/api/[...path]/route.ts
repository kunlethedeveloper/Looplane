import { z } from "zod";
import {
  AppError,
  authClient,
  adminClient,
  session,
  saveSession,
  clearSession,
  rpc,
  billing,
  guardOrigin,
  body,
  limit,
  reauthenticate,
  recoveryGrant,
  assertRecovery,
  respondError,
} from "@/server/core";
import { verifyPayment, cancel, webhook } from "@/server/paystack";
import { parsePostUrl, normalizeHandle } from "@/lib/domain";
import { ACCESS_MODE, BILLING_ENABLED, FREE_BETA_MESSAGE } from "@/lib/product";
export const dynamic = "force-dynamic";
const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128);
const signupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  username: z
    .string()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,25}$/, "Use 3–25 letters, numbers, or underscores."),
  email: z.string().trim().email().max(254).toLowerCase(),
  password: passwordSchema,
});
async function handle(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path.join("/");
    if (path === "webhooks/paystack" && req.method === "POST")
      return Response.json(await webhook(req));
    if (req.method !== "GET") guardOrigin(req);
    const input = req.method === "GET" ? {} : await body(req);
    if (path === "auth/phone/send" || path === "auth/phone/verify")
      throw new AppError(
        "Phone verification has been removed. Refresh the page and continue with your email address.",
        410,
      );
    if (path.startsWith("auth/")) {
      if (req.method !== "POST")
        throw new AppError("Use POST for account actions.", 405);
      await limit(req, `auth:${path}`, "", 20, 600);
      const client = authClient();
      const origin = process.env.APP_URL || new URL(req.url).origin;
      if (path === "auth/signup") {
        if (
          process.env.ALLOW_SIGNUPS !== "true" ||
          (process.env.NODE_ENV === "production" &&
            !process.env.CAPTCHA_SITE_KEY)
        )
          throw new AppError(
            "New accounts are not open yet. Please check back soon.",
            503,
          );
        const p = signupSchema.parse(input);
        if (
          process.env.CAPTCHA_SITE_KEY &&
          (typeof input.captchaToken !== "string" || !input.captchaToken.trim())
        )
          throw new AppError(
            "Complete the security check before creating your account.",
            422,
          );
        await limit(req, "signup:email", p.email.toLowerCase(), 3, 3600);
        const { error } = await client.auth.signUp({
          email: p.email,
          password: p.password,
          options: {
            data: {
              name: p.name,
              username: p.username,
            },
            emailRedirectTo: `${origin}/verify-email`,
            captchaToken:
              typeof input.captchaToken === "string"
                ? input.captchaToken
                : undefined,
          },
        });
        if (error)
          throw new AppError(
            "We couldn’t create your account. Check your details, or try logging in if you already signed up.",
            422,
          );
        return Response.json({ ok: true, redirect: "/verify-email" });
      }
      if (path === "auth/login") {
        const p = z
          .object({
            email: z.string().email(),
            password: z.string().min(1).max(128),
          })
          .parse(input);
        await limit(req, "login:email", p.email.toLowerCase(), 12, 900);
        const { data, error } = await client.auth.signInWithPassword({
          ...p,
          options: {
            captchaToken:
              typeof input.captchaToken === "string"
                ? input.captchaToken
                : undefined,
          },
        });
        if (error || !data.session)
          throw new AppError(
            "Your email or password was not recognized, or your email still needs verification.",
            401,
          );
        await saveSession(data.session);
        return Response.json({
          ok: true,
          redirect: data.user.email_confirmed_at ? "/app" : "/verify-email",
        });
      }
      if (path === "auth/forgot") {
        const email = z.string().email().parse(input.email);
        await limit(req, "recovery:email", email.toLowerCase(), 3, 3600);
        await client.auth.resetPasswordForEmail(email, {
          redirectTo: `${origin}/reset-password`,
          captchaToken:
            typeof input.captchaToken === "string"
              ? input.captchaToken
              : undefined,
        });
        return Response.json({ ok: true });
      }
      if (path === "auth/resend") {
        const email = z.string().email().parse(input.email);
        await limit(req, "resend:email", email.toLowerCase(), 3, 3600);
        await client.auth.resend({
          type: "signup",
          email,
          options: {
            emailRedirectTo: `${origin}/verify-email`,
            captchaToken:
              typeof input.captchaToken === "string"
                ? input.captchaToken
                : undefined,
          },
        });
        return Response.json({ ok: true });
      }
      if (path === "auth/verify-email") {
        const token_hash = z.string().min(10).max(500).parse(input.token_hash),
          type = z.enum(["email", "recovery"]).parse(input.type);
        const { data, error } = await client.auth.verifyOtp({
          token_hash,
          type,
        });
        if (error || !data.session || !data.user)
          throw new AppError(
            "This link has expired or has already been used. Request a new one.",
            401,
          );
        await saveSession(data.session);
        if (type === "recovery") await recoveryGrant(data.user.id);
        return Response.json({
          ok: true,
          redirect: type === "recovery" ? "/reset-password" : "/app",
        });
      }
      const s = await session();
      await rpc(s.client, "app_session");
      await limit(req, "account:" + path, s.user.id, 10, 600);
      if (path === "auth/reset") {
        await assertRecovery(s.user.id);
        const newPassword = passwordSchema.parse(input.password);
        const { error } = await s.client.auth.updateUser({
          password: newPassword,
        });
        if (error)
          throw new AppError("Your password could not be changed.", 422);
        const revoked = await adminClient().auth.admin.signOut(
          s.session.access_token,
          "global",
        );
        if (revoked.error)
          throw new AppError(
            "Password changed, but sessions could not be revoked. Log in again and use Log out all sessions.",
            502,
          );
        await clearSession();
        return Response.json({ ok: true, redirect: "/login" });
      }
      if (path === "auth/password") {
        const next = passwordSchema.parse(input.newPassword),
          fresh = await reauthenticate(
            s.user,
            String(input.password || ""),
            typeof input.captchaToken === "string"
              ? input.captchaToken
              : undefined,
          );
        const { error } = await fresh.client.auth.updateUser({
          password: next,
        });
        if (error)
          throw new AppError("Your password could not be changed.", 422);
        const revoked = await adminClient().auth.admin.signOut(
          fresh.session.access_token,
          "others",
        );
        if (revoked.error)
          throw new AppError(
            "Password changed, but other sessions could not be revoked. Use Log out all sessions.",
            502,
          );
        return Response.json({ ok: true });
      }
      if (path === "auth/logout" || path === "auth/logout-all") {
        const fresh =
          path === "auth/logout-all"
            ? await reauthenticate(
                s.user,
                String(input.password || ""),
                typeof input.captchaToken === "string"
                  ? input.captchaToken
                  : undefined,
              )
            : s;
        const { error } = await adminClient().auth.admin.signOut(
          fresh.session.access_token,
          path === "auth/logout" ? "local" : "global",
        );
        if (error)
          throw new AppError(
            "We couldn’t revoke your session. Please try again.",
            502,
          );
        await clearSession();
        return Response.json({ ok: true });
      }
      throw new AppError("Unknown account action.", 404);
    }
    const s = await session();
    await rpc(s.client, "app_session");
    await limit(req, "app", s.user.id, 120, 60);
    if (path === "workspace" && req.method === "GET") {
      if (!s.user.email_confirmed_at)
        return Response.json({ redirect: "/verify-email" });
      const data = await rpc(s.client, "app_snapshot");
      if (data.access?.policy !== ACCESS_MODE)
        throw new AppError(
          "The free beta update is not installed yet. Please contact the platform owner.",
          503,
        );
      return Response.json(data, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    if (path === "posts" && req.method === "GET") {
      const q = new URL(req.url).searchParams;
      return Response.json(
        await rpc(s.client, "app_posts", {
          post_filter: z
            .enum(["all", "active", "archived"])
            .parse(q.get("filter") || "all"),
          page_offset: z.coerce
            .number()
            .int()
            .min(0)
            .max(2147483647)
            .parse(q.get("offset") || 0),
        }),
      );
    }
    if (path === "history" && req.method === "GET") {
      const q = new URL(req.url).searchParams;
      return Response.json(
        await rpc(s.client, "app_history", {
          period: z
            .enum(["today", "yesterday", "7", "30"])
            .parse(q.get("period") || "7"),
          search_query: z
            .string()
            .max(80)
            .parse(q.get("q") || ""),
          page_offset: z.coerce
            .number()
            .int()
            .min(0)
            .max(100000)
            .parse(q.get("offset") || 0),
        }),
      );
    }
    if (path === "account" && req.method === "GET")
      return Response.json({
        email: s.user.email,
        verified: !!s.user.email_confirmed_at,
      });
    if (path === "command" && req.method === "POST") {
      const op = z
        .enum([
          "profile",
          "trial",
          "add_mutual",
          "accept_mutual",
          "remove_mutual",
          "add_post",
          "remove_post",
          "complete",
          "skip",
          "open",
          "billing_check",
        ])
        .parse(input.op);
      if (op === "trial" || op === "billing_check")
        throw new AppError(FREE_BETA_MESSAGE, 410);
      const payload = z.record(z.unknown()).parse(input.payload || {});
      if (op === "add_post") {
        await limit(req, "post-submissions", s.user.id, 10, 60);
        const parsed = parsePostUrl(z.string().max(500).parse(payload.url));
        Object.assign(payload, {
          url: parsed.url,
          x_id: parsed.id,
          handle: parsed.handle,
        });
        payload.note = z
          .string()
          .max(280)
          .parse(payload.note || "");
      }
      if (op === "add_mutual") {
        payload.handle = normalizeHandle(String(payload.handle || ""));
        await limit(req, "mutual-requests", s.user.id, 10, 60);
      }
      if (op === "profile") {
        for (const k of Object.keys(payload))
          if (
            ![
              "name",
              "username",
              "x_handle",
              "timezone",
              "notifications",
              "onboarded",
            ].includes(k)
          )
            delete payload[k];
      }
      return Response.json(
        await rpc(s.client, "app_command", { operation: op, payload }),
      );
    }
    if (path.startsWith("billing/") && req.method === "POST") {
      await limit(req, "billing", s.user.id, 10, 600);
      if (
        !BILLING_ENABLED &&
        ["billing/checkout", "billing/manage"].includes(path)
      )
        throw new AppError(FREE_BETA_MESSAGE, 410);
      if (path === "billing/verify")
        return Response.json(
          await verifyPayment(String(input.reference || ""), s.user.id),
        );
      if (path === "billing/cancel")
        return Response.json(await cancel(s.user.id));
    }
    if (path === "admin") {
      return Response.json(
        await rpc(
          s.client,
          "app_admin",
          req.method === "POST"
            ? {
                target: z.string().uuid().parse(input.id),
                new_status: z.enum(["active", "suspended"]).parse(input.status),
              }
            : {},
        ),
      );
    }
    if (path === "account/delete" && req.method === "POST") {
      await reauthenticate(
        s.user,
        String(input.password || ""),
        typeof input.captchaToken === "string" ? input.captchaToken : undefined,
      );
      await cancel(s.user.id);
      await billing("deleting", { user_id: s.user.id });
      const { error } = await adminClient().auth.admin.deleteUser(s.user.id);
      if (error)
        throw new AppError(
          "Billing renewal is cancelled. Account deletion is pending; please retry or contact support.",
          502,
        );
      await clearSession();
      return Response.json({ ok: true });
    }
    throw new AppError("This page could not be found.", 404);
  } catch (e) {
    if (e instanceof z.ZodError)
      return Response.json(
        { error: e.issues[0]?.message || "Please check your details." },
        { status: 422 },
      );
    return respondError(e);
  }
}
async function route(
  req: Request,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const response = await handle(req, ctx);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export { route as GET, route as POST };
