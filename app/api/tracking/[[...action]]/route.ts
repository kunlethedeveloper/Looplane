import { z } from "zod";
import {
  AppError,
  session,
  rpc,
  limit,
  body,
  guardOrigin,
  respondError,
} from "@/server/core";
import {
  trackingConfigured,
  trackingRpc,
  TRACKING_DISABLED,
  requireTrackingVersion,
  trackingService,
} from "@/server/tracking";
import { runTrackingSync } from "@/server/twittrapi.mjs";
import { normalizeHandle } from "@/lib/domain";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
async function handle(
  req: Request,
  ctx: { params: Promise<{ action?: string[] }> },
) {
  try {
    const action = (await ctx.params).action?.join("/") || "status";
    if (req.method !== "GET") guardOrigin(req);
    const s = await session();
    await rpc(s.client, "app_session");
    if (!s.user.email_confirmed_at)
      throw new AppError("Verify your email address first.", 403);
    await limit(req, "x-tracking", s.user.id, 60, 60);
    const input = req.method === "GET" ? {} : await body(req);
    if (action === "sync") {
      if (req.method !== "POST")
        return Response.json(
          { error: "Use POST to refresh your posts." },
          { status: 405, headers: { Allow: "POST" } },
        );
      if (!trackingConfigured()) throw new AppError(TRACKING_DISABLED, 503);
      const id = z.string().uuid().optional().parse(input.id);
      const job = await trackingRpc(s.client, "app_tracking_refresh", {
        action: id ? "resume" : "begin",
        payload: id ? { id } : {},
      });
      if (job.status !== "pending")
        return Response.json({ ...job, requests: 0 });
      const result = await runTrackingSync({
        service: trackingService,
        apiKey: process.env.TWITTRAPI_API_KEY!,
        refreshId: job.id,
        fetcher: fetch,
      });
      const state = await trackingRpc(s.client, "app_tracking_refresh", {
        action: "resume",
        payload: { id: job.id },
      });
      return Response.json({
        ...state,
        status: [
          "provider_error",
          "provider_schema",
          "sync_error",
          "budget",
          "busy",
          "cancelled",
        ].includes(result.status)
          ? result.status
          : state.status,
        requests: result.requests,
        imported: result.imported,
      });
    }
    if (action === "admin") {
      const report = await trackingRpc(s.client, "app_tracking_admin", {
        action: "report",
        payload: {},
      });
      requireTrackingVersion(report);
      const operation =
        req.method === "GET"
          ? "report"
          : z
              .enum([
                "enroll",
                "revoke",
                "toggle",
                "remove_post",
                "retry_imports",
              ])
              .parse(input.action);
      const payload: Record<string, unknown> = {};
      if (operation === "enroll")
        payload.username = z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9_]{3,25}$/)
          .parse(input.username);
      if (operation === "revoke")
        payload.id = z.string().uuid().parse(input.id);
      if (operation === "toggle")
        payload.enabled = z.boolean().parse(input.enabled);
      if (operation === "remove_post")
        payload.id = z
          .string()
          .regex(/^[1-9][0-9]{0,19}$/)
          .parse(input.id);
      if (operation === "toggle" && payload.enabled && !trackingConfigured())
        throw new AppError(TRACKING_DISABLED, 503);
      return Response.json({
        ...(operation === "report"
          ? report
          : await trackingRpc(s.client, "app_tracking_admin", {
              action: operation,
              payload,
            })),
        configured: trackingConfigured(),
      });
    }
    if (req.method === "GET") {
      const operation = z
        .enum(["status", "accounts", "queue", "history"])
        .parse(action);
      const q = new URL(req.url).searchParams;
      const payload = {
        offset: z.coerce
          .number()
          .int()
          .min(0)
          .max(100000)
          .parse(q.get("offset") || 0),
        filter: z
          .enum(["pending", "skipped"])
          .parse(q.get("filter") || "pending"),
        q: z
          .string()
          .max(80)
          .parse(q.get("q") || ""),
      };
      const value = await trackingRpc(s.client, "app_tracking", {
        action: operation,
        payload,
      });
      if (operation === "status") requireTrackingVersion(value);
      return Response.json(
        operation === "status"
          ? { ...value, configured: trackingConfigured() }
          : value,
      );
    }
    const operation = z
      .enum(["add", "remove", "open", "complete", "skip", "restore"])
      .parse(action);
    const payload: Record<string, unknown> = {};
    if (operation === "add" && !trackingConfigured())
      throw new AppError(TRACKING_DISABLED, 503);
    if (operation === "add")
      payload.handle = normalizeHandle(z.string().max(16).parse(input.handle));
    else
      payload.id =
        operation === "remove"
          ? z.string().uuid().parse(input.id)
          : z
              .string()
              .regex(/^[1-9][0-9]{0,19}$/)
              .parse(input.id);
    return Response.json(
      await trackingRpc(s.client, "app_tracking", {
        action: operation,
        payload,
      }),
    );
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json(
        { error: "Check your username or request details and try again." },
        { status: 422 },
      );
    return respondError(error);
  }
}
async function route(
  req: Request,
  ctx: { params: Promise<{ action?: string[] }> },
) {
  const response = await handle(req, ctx);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export { route as GET, route as POST };
