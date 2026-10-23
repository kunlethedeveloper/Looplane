// Retired: an old scheduled invocation must never start on-demand paid work.
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    {
      error:
        "Scheduled X imports are retired. Posts refresh while approved testers use Looplane.",
    },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
export function HEAD() {
  return new Response(null, {
    status: 410,
    headers: { "Cache-Control": "no-store" },
  });
}
