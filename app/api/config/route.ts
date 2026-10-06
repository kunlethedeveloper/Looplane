export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(
    {
      configured: !!(
        process.env.SUPABASE_URL &&
        process.env.SUPABASE_PUBLISHABLE_KEY &&
        process.env.SUPABASE_SECRET_KEY &&
        process.env.APP_URL &&
        (process.env.SECURITY_HMAC_KEY || "").length >= 32
      ),
      signupsEnabled:
        process.env.ALLOW_SIGNUPS === "true" &&
        (process.env.NODE_ENV !== "production" ||
          !!process.env.CAPTCHA_SITE_KEY),
      payments: !!(
        process.env.PAYSTACK_SECRET_KEY &&
        process.env.PAYSTACK_CREATOR_PLAN_CODE
      ),
      captchaSiteKey: process.env.CAPTCHA_SITE_KEY || null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
