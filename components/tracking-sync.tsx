"use client";
import { useEffect, useRef, useState } from "react";
import { Clock3, LoaderCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, useWorkspace } from "@/components/workspace-provider";
import { createTrackingRefresher } from "@/lib/tracking-refresher.mjs";
import type { TrackingRefresh, TrackingStatus } from "@/lib/domain";
import styles from "./x-tracking.module.css";

export function TrackingSync({
  status,
  onUpdated,
}: {
  status?: TrackingStatus | null;
  onUpdated: () => void;
}) {
  const { now, data, demo } = useWorkspace();
  const [result, setResult] = useState<TrackingRefresh | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const controller = useRef<ReturnType<typeof createTrackingRefresher> | null>(
      null,
    ),
    updated = useRef(onUpdated);
  useEffect(() => {
    updated.current = onUpdated;
  }, [onUpdated]);
  const enabled =
    !demo && !!status?.configured && !!status?.enabled && !!status?.enrolled;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const worker = createTrackingRefresher({
      isVisible: () => document.visibilityState === "visible",
      request: async (payload: { id?: string }) => {
        if (active) setBusy(true);
        try {
          return await api<TrackingRefresh>("tracking/sync", payload);
        } finally {
          if (active) setBusy(false);
        }
      },
      onUpdate: (value: TrackingRefresh) => {
        setResult(value);
        setError("");
        updated.current();
      },
      onError: (value: Error) => {
        setError(value.message);
        updated.current();
      },
    });
    controller.current = worker;
    const visible = () => {
      if (document.visibilityState === "visible") void worker.check();
    };
    worker.start();
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      worker.stop();
      controller.current = null;
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [enabled]);
  const state = result?.status;
  const used = status?.refreshes_used ?? result?.refreshes_used ?? 0;
  let message = !status?.configured
    ? "Automatic updates are being configured. Your saved posts are available below."
    : !status.enabled
      ? "Automatic updates are paused. Your saved posts are available below."
      : busy || state === "pending"
        ? "Checking your accounts for new posts…"
        : state === "done"
          ? "Your latest check is complete. New posts are ready below."
          : state === "fresh"
            ? "Your saved posts are up to date. Recent checks are shared to save the beta allowance."
            : state === "daily_limit"
              ? "You’ve used today’s five checks. Saved posts are still available."
              : state === "budget"
                ? "This month’s shared allowance is used. Saved posts are still available."
                : state === "busy"
                  ? "Another check is finishing. Yours will continue shortly."
                  : [
                        "provider_error",
                        "provider_schema",
                        "sync_error",
                        "retry_later",
                      ].includes(state || "")
                    ? "The post provider is delayed. Your check is saved and will retry while you’re here."
                    : state === "volume_limit"
                      ? "This check needs attention from the Looplane team. Your saved posts are available."
                      : "Your public X posts are checked automatically while this queue is open.";
  const resets = result?.resets_at || status?.refresh_resets_at;
  if (state === "daily_limit" && resets)
    message += ` Checks reset ${new Date(resets).toLocaleString(undefined, { timeZone: data?.profile.timezone, weekday: "short", hour: "numeric", minute: "2-digit" })}.`;
  // The browser clock is for display only. Every permission and deadline is server-checked.
  const delayed =
    state === "retry_later" &&
    !!result?.retry_at &&
    Date.parse(result.retry_at) > now;
  return (
    <div className={styles.syncPanel}>
      <div>
        <span className={styles.syncTitle}>
          {busy ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <Clock3 size={16} />
          )}{" "}
          Automatic updates <small>{used} / 5 checks today</small>
        </span>
        <p role="status" aria-live="polite">
          {error || message}
        </p>
        <small>
          Recent posts from up to 100 accounts. Each post stays in your queue
          for 24 hours from its X publication.
        </small>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={
          !enabled ||
          busy ||
          state === "pending" ||
          delayed ||
          state === "daily_limit" ||
          state === "budget" ||
          state === "volume_limit"
        }
        onClick={() => void controller.current?.check()}
      >
        <RefreshCw size={15} /> Check for posts
      </Button>
    </div>
  );
}
