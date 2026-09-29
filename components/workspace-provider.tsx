"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  demoWorkspace,
  parsePostUrl,
  normalizeHandle,
  rollingAllowance,
  DAY,
  type Workspace,
} from "@/lib/domain";
type Store = {
  data: Workspace | null;
  demo: boolean;
  loading: boolean;
  error: string;
  now: number;
  refresh: () => Promise<void>;
  command: (op: string, payload?: Record<string, unknown>) => Promise<void>;
  busy: boolean;
};
const Context = createContext<Store | null>(null);
let sampleSequence = 0;
const sampleId = () => `sample-${Date.now()}-${++sampleSequence}`;
export type ClientConfig = {
  configured: boolean;
  signupsEnabled: boolean;
  captchaSiteKey?: string;
};
export type AccountDetails = {
  email: string;
  phone: string;
  verified: boolean;
};
export type AdminReport = {
  metrics: Record<string, number>;
  users: { id: string; name: string; username: string; status: string }[];
};
type ActionResult = { ok?: boolean; url?: string; redirect?: string };
export async function api<T = ActionResult>(
  path: string,
  body?: unknown,
  method?: string,
): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
  });
  let value: unknown;
  try {
    value = await res.json();
  } catch {
    throw new Error("The server could not respond. Please try again.");
  }
  if (!res.ok)
    throw new Error(
      typeof value === "object" && value && "error" in value
        ? String(value.error)
        : "Something went wrong. Please try again.",
    );
  return value as T;
}
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Workspace | null>(null),
    [demo, setDemo] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [now, setNow] = useState(() => Date.now());
  const offset = useRef(0),
    demoRef = useRef(false),
    working = useRef(false),
    router = useRouter();
  const refresh = useCallback(async () => {
    try {
      const config = await api<ClientConfig>("config");
      const isDemo =
        new URLSearchParams(location.search).get("demo") === "1" ||
        !config.configured;
      demoRef.current = isDemo;
      setDemo(isDemo);
      if (isDemo) {
        setData((v) => v ?? demoWorkspace());
        setError("");
        return;
      }
      const result = await api<Workspace & { redirect?: string }>("workspace");
      if (result.redirect) {
        router.replace(result.redirect);
        return;
      }
      if (result.profile?.onboarded === false && location.pathname === "/app") {
        router.replace("/onboarding");
        return;
      }
      setData(result);
      offset.current = Date.parse(result.server_now) - Date.now();
      setNow(Date.parse(result.server_now));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => {
    queueMicrotask(() => void refresh());
    const timer = setInterval(() => setNow(Date.now() + offset.current), 30000);
    const focus = () => {
      if (!demoRef.current) void refresh();
    };
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  async function command(op: string, payload: Record<string, unknown> = {}) {
    if (working.current)
      throw new Error("Please wait for the previous action.");
    working.current = true;
    setBusy(true);
    try {
      if (!demo) {
        await api("command", { op, payload });
        await refresh();
        return;
      }
      if (!data) return;
      const copy = structuredClone(data),
        current = Date.now();
      if (op === "complete" || op === "skip") {
        const p = copy.queue.find((p) => p.id === payload.id);
        if (!p || Date.parse(p.expires_at) <= current)
          throw new Error("This post has expired. Move on to the next one.");
        if (op === "complete") {
          p.completed_at = new Date(current).toISOString();
          copy.history = [p, ...copy.history.filter((x) => x.id !== p.id)];
        } else p.skipped_at = new Date(current).toISOString();
      } else if (op === "add_post") {
        const parsed = parsePostUrl(String(payload.url));
        if (rollingAllowance(copy.posts, current).used >= 2)
          throw new Error(
            "You've reached your 2-post limit. A slot opens 24 hours after your oldest submission.",
          );
        if (parsed.handle !== copy.profile.x_handle.toLowerCase())
          throw new Error(
            `Use a post from @${copy.profile.x_handle}. You can change your handle in Settings.`,
          );
        if (copy.posts.some((p) => p.url === parsed.url))
          throw new Error("You already added this post.");
        copy.posts.unshift({
          id: sampleId(),
          creator_id: "demo",
          name: copy.profile.name,
          handle: parsed.handle,
          url: parsed.url,
          note: String(payload.note || ""),
          created_at: new Date(current).toISOString(),
          expires_at: new Date(current + DAY).toISOString(),
        });
      } else if (op === "add_mutual") {
        const handle = normalizeHandle(String(payload.handle));
        if (copy.mutuals.some((m) => m.handle === handle))
          throw new Error("This creator is already in your list.");
        if (handle === copy.profile.x_handle)
          throw new Error("You cannot add yourself.");
        if (copy.mutuals.length >= 100)
          throw new Error("Your mutual limit is 100.");
        copy.mutuals.push({
          id: sampleId(),
          user_id: sampleId(),
          handle,
          name: handle,
          status: "pending",
        });
      } else if (op === "accept_mutual") {
        const m = copy.mutuals.find((m) => m.id === payload.id);
        if (m) m.status = "accepted";
      } else if (op === "remove_mutual") {
        const m = copy.mutuals.find((m) => m.id === payload.id);
        copy.mutuals = copy.mutuals.filter((x) => x.id !== payload.id);
        copy.queue = copy.queue.filter((p) => p.creator_id !== m?.user_id);
      } else if (op === "remove_post") {
        const p = copy.posts.find((p) => p.id === payload.id);
        if (p) p.removed_at = new Date(current).toISOString();
      } else if (op === "profile") {
        copy.profile = {
          ...copy.profile,
          ...payload,
          x_handle: normalizeHandle(
            String(payload.x_handle || copy.profile.x_handle),
          ),
        };
      } else if (op === "open") return;
      else
        throw new Error(
          "This action needs a live account. The demo never changes billing or account security.",
        );
      setData(copy);
      setNow(current);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <Context.Provider
      value={{ data, demo, loading, error, now, refresh, command, busy }}
    >
      {children}
    </Context.Provider>
  );
}
export function useWorkspace() {
  const v = useContext(Context);
  if (!v) throw new Error("Workspace provider missing");
  return v;
}
export async function reportAction(
  action: () => Promise<void>,
  message: string,
) {
  try {
    await action();
    toast.success(message);
  } catch (e) {
    toast.error((e as Error).message);
  }
}
