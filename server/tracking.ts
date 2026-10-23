import { AppError, adminClient, rpc, dbError } from "./core";
export const TRACKING_DISABLED =
  "Automatic X tracking is being configured. Your Looplane circle is still available.";
export function trackingConfigured() {
  return (
    process.env.X_TRACKING_ENABLED === "true" && !!process.env.TWITTRAPI_API_KEY
  );
}
export function requireTrackingVersion(value: { version?: number } | null) {
  if (value?.version !== 2)
    throw new AppError(
      "The automatic tracking database update is not installed yet. Please contact the platform owner.",
      503,
    );
}
export async function trackingRpc(
  client: Parameters<typeof rpc>[0],
  name: string,
  args: Record<string, unknown>,
) {
  const { data, error } = await client.rpc(name, args);
  if (error?.code === "PGRST202" || error?.code === "42883")
    throw new AppError(
      "The X tracking database update is not installed yet. Please contact the platform owner.",
      503,
    );
  // Keep the same authorization and error handling as the rest of the app.
  if (error) {
    dbError(error);
  }
  return data;
}
export const trackingService = (
  action: string,
  payload: Record<string, unknown> = {},
) => trackingRpc(adminClient(), "tracking_service", { action, payload });
