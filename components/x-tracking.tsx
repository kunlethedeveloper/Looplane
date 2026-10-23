"use client";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  Clock3,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmAction } from "@/components/workspace-dialogs";
import { api, useWorkspace } from "@/components/workspace-provider";
import {
  ago,
  dateLabel,
  initials,
  remaining,
  type Post,
  type TrackedAccount,
  type TrackingStatus,
} from "@/lib/domain";
import styles from "./x-tracking.module.css";
import { TrackingSync } from "@/components/tracking-sync";

function useResource<T>(path: string, enabled = true) {
  const [value, setValue] = useState<T | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const sequence = useRef(0);
  const reload = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const request = ++sequence.current;
    setLoading(true);
    try {
      const result = await api<T>(path);
      if (sequence.current === request) {
        setValue(result);
        setError("");
      }
    } catch (e) {
      if (sequence.current === request) {
        setError((e as Error).message);
        setValue(null);
      }
    } finally {
      if (sequence.current === request) setLoading(false);
    }
  }, [path, enabled]);
  useEffect(() => {
    const delay = setTimeout(() => void reload(), 200);
    const visibleReload = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const timer = setInterval(visibleReload, 60000);
    window.addEventListener("focus", visibleReload);
    return () => {
      ++sequence.current;
      clearTimeout(delay);
      clearInterval(timer);
      window.removeEventListener("focus", visibleReload);
    };
  }, [reload]);
  return { value, loading, error, reload };
}
function Problem({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className={styles.notice} role="alert">
      <p>{message}</p>
      <Button variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
function Blank({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <CheckCheck />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
}
function PauseNotice({ status }: { status?: TrackingStatus | null }) {
  if (!status) return null;
  const reason = !status.configured
    ? "Automatic updates are being configured. Your saved progress is safe."
    : !status.enabled
      ? "Automatic updates are paused. You can still finish the posts already in your queue."
      : status.paused_reason === "budget"
        ? "The beta’s monthly API allowance has been reached. New imports are paused until the next UTC calendar month."
        : status.paused_reason
          ? "Updates are delayed. The Looplane team is checking the importer. Your saved progress is safe."
          : "";
  return reason ? (
    <p className={styles.notice} role="status">
      {reason}
    </p>
  ) : null;
}

export function TrackedAccountsPage() {
  const { demo, data, now, refresh } = useWorkspace();
  const status = useResource<TrackingStatus>("tracking/status", !demo);
  const enrolled = !!status.value?.enrolled && !!status.value?.configured;
  const list = useResource<{ accounts: TrackedAccount[] }>(
    "tracking/accounts",
    !demo && enrolled,
  );
  const [handle, setHandle] = useState(""),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const field = useRef<HTMLInputElement>(null),
    saving = useRef(false);
  async function add(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await api("tracking/add", { handle });
      setHandle("");
      toast.success(
        "Account added. Its public posts will appear after the next update.",
      );
      await Promise.all([list.reload(), status.reload(), refresh()]);
      field.current?.focus();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Your tracked accounts.</h1>
          <p>
            Keep up with public X posts, even when the creator isn’t on
            Looplane.
          </p>
        </div>
        <span className={styles.pill}>10-person API beta</span>
      </div>
      {demo ? (
        <Blank
          title="Automatic tracking needs a live account."
          text="This sample workspace never calls a paid API. The private beta supports 100 tracked accounts per approved tester."
        />
      ) : status.error ? (
        <Problem message={status.error} retry={() => void status.reload()} />
      ) : !status.value ? (
        <Skeleton className="h-44 w-full" />
      ) : !status.value.enrolled ? (
        <Blank
          title="A small beta. A closer circle."
          text="Automatic X tracking is open to ten approved testers. Create and verify your account, then send the Looplane team your Looplane username to request a place."
        >
          <p className={styles.username}>
            Your Looplane username: <strong>@{data?.profile.username}</strong>
          </p>
          <Button asChild>
            <a
              href="https://x.com/trylooplane"
              target="_blank"
              rel="noopener noreferrer"
            >
              Contact Looplane
              <ArrowUpRight />
            </a>
          </Button>
        </Blank>
      ) : (
        <>
          <PauseNotice status={status.value} />
          <div className={styles.summary}>
            <div>
              <Users size={20} />
              <strong>{status.value.count} / 100</strong>
              <span>accounts tracked</span>
            </div>
            <p>
              Automatically checked when you open your queue.
              <br />
              Public original posts and quote posts; replies and reposts are
              excluded.
            </p>
          </div>
          <form className={styles.addForm} onSubmit={add}>
            <div className="field">
              <label htmlFor="tracked-handle">Add an X username</label>
              <Input
                ref={field}
                id="tracked-handle"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                required
                maxLength={16}
                placeholder="@creatorname"
                autoComplete="off"
                spellCheck={false}
                disabled={!status.value.configured}
              />
              <small>
                They don’t need to sign up. Adding an account doesn’t verify a
                mutual follow.
              </small>
            </div>
            <Button
              type="submit"
              disabled={
                busy ||
                status.value.count >= 100 ||
                !status.value.enabled ||
                !status.value.configured
              }
            >
              {busy ? <LoaderCircle className="animate-spin" /> : <Plus />}Track
              account
            </Button>
          </form>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="section-bar">
            <h2>Your list</h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void Promise.all([list.reload(), status.reload()])}
              disabled={list.loading}
            >
              <RefreshCw />
              Refresh list
            </Button>
          </div>
          <div className={styles.search}>
            <Search size={16} />
            <Input
              aria-label="Search tracked accounts"
              placeholder="Find an account…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {list.error ? (
            <Problem message={list.error} retry={() => void list.reload()} />
          ) : !list.value && list.loading ? (
            <Skeleton className="h-44 w-full" />
          ) : list.value?.accounts.length ? (
            <div className={styles.accounts}>
              {list.value.accounts
                .filter((a) =>
                  `${a.handle} ${a.name}`
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((a) => (
                  <article className={styles.account} key={a.id}>
                    <span className="avatar">
                      {initials(a.name || a.handle)}
                    </span>
                    <div className={styles.accountText}>
                      <b>{a.name || `@${a.handle}`}</b>
                      <a
                        href={`https://x.com/${a.handle}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        @{a.handle}
                        <ArrowUpRight size={12} />
                      </a>
                      <small>
                        {a.status === "pending"
                          ? "Waiting for the first check"
                          : a.status === "unavailable"
                            ? "Unavailable or no longer public"
                            : a.last_checked_at
                              ? `Checked ${ago(a.last_checked_at, now)}`
                              : "Ready for the next update"}
                      </small>
                    </div>
                    <ConfirmAction
                      label="Remove"
                      title={`Stop tracking @${a.handle}?`}
                      description="Their active posts will leave your queue. Your private completion history is kept for up to 30 days."
                      action={async () => {
                        await api("tracking/remove", { id: a.id });
                        await Promise.all([
                          list.reload(),
                          status.reload(),
                          refresh(),
                        ]);
                      }}
                    >
                      <Trash2 size={16} />
                    </ConfirmAction>
                  </article>
                ))}
            </div>
          ) : (
            <Blank
              title="Make room for your people."
              text="Add your first public X username above. New posts will appear in your queue after the first check."
            />
          )}
          <p className={styles.footnote}>
            Add your accounts here, then open your queue to check for posts. The
            beta includes five checks per UTC day; recent results are shared for
            an hour. Refreshing this list only reads saved data.
          </p>
        </>
      )}
    </>
  );
}

type QueuePage = {
  posts: Post[];
  has_more: boolean;
  server_now: string;
  stats: {
    remaining: number;
    completed: number;
    skipped: number;
    expiring: number;
  };
};
export function ImportedQueue() {
  const { data, now } = useWorkspace();
  const [view, setView] = useState("pending"),
    [page, setPage] = useState(0),
    [busy, setBusy] = useState(false);
  const queue = useResource<QueuePage>(
    `tracking/queue?filter=${view}&offset=${page * 25}`,
  );
  const status = useResource<TrackingStatus>("tracking/status");
  const focus = useRef<HTMLElement>(null),
    saving = useRef(false);
  const item = queue.value?.posts[0];
  async function change(op: string, id: string) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await api(`tracking/${op}`, { id });
      await queue.reload();
      toast.success(
        op === "complete"
          ? "Engagement recorded. On to the next post."
          : "Progress saved.",
      );
      setTimeout(() => focus.current?.focus(), 50);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Stay in the loop, {data?.profile.name.split(" ")[0]}.</h1>
          <p>Your people’s public posts. One thoughtful moment at a time.</p>
        </div>
        <Button asChild variant="outline">
          <Link href="/app/tracking">
            <Users />
            Manage accounts
          </Link>
        </Button>
      </div>
      <PauseNotice status={status.value || data?.tracking} />
      <TrackingSync
        status={status.value || data?.tracking}
        onUpdated={() => {
          void queue.reload();
          void status.reload();
        }}
      />
      <div className="stats-strip">
        {[
          ["In your queue", queue.value?.stats.remaining ?? "—", "posts"],
          ["Completed", queue.value?.stats.completed ?? "—", "last 24h"],
          [
            "Tracked accounts",
            status.value?.count ?? data?.tracking?.count ?? 0,
            "of 100",
          ],
          ["Expiring soon", queue.value?.stats.expiring ?? "—", "within 2h"],
        ].map(([label, value, note]) => (
          <div className="stat-item" key={label}>
            <span className="stat-label">{label}</span>
            <strong>
              {value}
              <small>{note}</small>
            </strong>
          </div>
        ))}
      </div>
      <div className="section-bar">
        <h2>Your X queue</h2>
        <span>
          <Clock3 size={13} className="inline" /> Updates while you’re here
        </span>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Queue view">
          <Button
            variant={view === "pending" ? "default" : "ghost"}
            size="sm"
            aria-pressed={view === "pending"}
            onClick={() => {
              setView("pending");
              setPage(0);
            }}
          >
            To read
          </Button>
          <Button
            variant={view === "skipped" ? "default" : "ghost"}
            size="sm"
            aria-pressed={view === "skipped"}
            onClick={() => {
              setView("skipped");
              setPage(0);
            }}
          >
            Skipped
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/app/history">Completed</Link>
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={queue.loading}
          onClick={() => void queue.reload()}
          aria-label="Refresh saved queue"
        >
          <RefreshCw size={16} />
        </Button>
      </div>
      {queue.error ? (
        <Problem message={queue.error} retry={() => void queue.reload()} />
      ) : !queue.value ? (
        <Skeleton className="h-80 w-full" />
      ) : view === "pending" ? (
        item ? (
          <div className="queue-grid">
            <div>
              <article
                className="queue-card outline-none"
                ref={focus}
                tabIndex={-1}
                aria-label={`Next post by ${item.name}`}
              >
                <div className="queue-card-label">
                  <span>UP NEXT FOR YOU</span>
                  <span>Closest to expiry first</span>
                </div>
                <div className="queue-card-body">
                  <div className={styles.author}>
                    <span className="avatar">
                      {initials(item.name || item.handle)}
                    </span>
                    <div>
                      <b>{item.name || item.handle}</b>
                      <p>@{item.handle}</p>
                    </div>
                    <span className={styles.pill}>
                      {remaining(item.expires_at, now)}
                    </span>
                  </div>
                  <p className={`queue-post-text ${styles.postText}`}>
                    {item.note ||
                      `A new public post from @${item.handle}. Open it on X to read it.`}
                  </p>
                  <div className="post-source">
                    Public X post · posted {ago(item.created_at, now)}
                  </div>
                </div>
                <div className="queue-card-footer">
                  <Button asChild variant="outline">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void api("tracking/open", { id: item.id }).catch(
                          () => {},
                        )
                      }
                    >
                      Open on X<ArrowUpRight />
                    </a>
                  </Button>
                  <Button
                    disabled={busy || queue.loading}
                    onClick={() => void change("complete", item.id)}
                  >
                    {busy ? (
                      <LoaderCircle className="animate-spin" />
                    ) : (
                      <Check />
                    )}
                    Mark as Engaged
                  </Button>
                  <Button
                    variant="ghost"
                    className="skip-button"
                    disabled={busy || queue.loading}
                    onClick={() => void change("skip", item.id)}
                  >
                    Skip
                    <ArrowRight size={14} />
                  </Button>
                </div>
              </article>
              <p className="queue-private-note">
                <ShieldCheck size={13} />
                Engage manually on X. Only you can see your progress.
              </p>
            </div>
            <aside className="up-next">
              <div className="up-next-header">
                Coming up
                <span>{Math.max(0, queue.value.stats.remaining - 1)} more</span>
              </div>
              {queue.value.posts.slice(1, 5).map((p) => (
                <div className="up-next-row" key={p.id}>
                  <span className="avatar">{initials(p.name || p.handle)}</span>
                  <div>
                    <b>{p.name || p.handle}</b>
                    <p>@{p.handle}</p>
                    <small>{remaining(p.expires_at, now)}</small>
                  </div>
                </div>
              ))}
              {queue.value.posts.length < 2 && (
                <p className="p-5 text-sm text-slate-500">
                  You’re on the last one.
                </p>
              )}
            </aside>
          </div>
        ) : (
          <Blank
            title="Your queue is clear."
            text="Your accounts are checked automatically while you’re here. Add the people you want to keep up with, then leave this queue open while the first check finishes."
          >
            <Button asChild variant="outline">
              <Link href="/app/tracking">
                <Plus />
                Add an account
              </Link>
            </Button>
          </Blank>
        )
      ) : (
        <>
          <div className="list-panel">
            {queue.value.posts.map((p) => (
              <div className="list-row" key={p.id}>
                <div className="list-row-main">
                  <h3>@{p.handle}</h3>
                  <p>{remaining(p.expires_at, now)}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void change("restore", p.id)}
                >
                  Return to queue
                </Button>
              </div>
            ))}
          </div>
          {!queue.value.posts.length && (
            <Blank
              title="Nothing skipped."
              text="Posts you skip stay here until their 24-hour window ends."
            />
          )}
          <Pagination
            page={page}
            next={queue.value.has_more}
            busy={queue.loading}
            setPage={setPage}
          />
        </>
      )}
      <p className={styles.footnote}>
        Five checks per UTC day. Recent checks are shared for an hour, and
        unfinished checks continue when you return. Updates depend on provider
        availability and the shared beta allowance; this is not an instant
        notification feed.
      </p>
    </>
  );
}
function Pagination({
  page,
  next,
  busy,
  setPage,
}: {
  page: number;
  next: boolean;
  busy: boolean;
  setPage: (page: number) => void;
}) {
  return page > 0 || next ? (
    <div className={styles.pagination}>
      <Button
        variant="outline"
        size="sm"
        disabled={!page || busy}
        onClick={() => setPage(page - 1)}
      >
        Previous
      </Button>
      <span>Page {page + 1}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={!next || busy}
        onClick={() => setPage(page + 1)}
      >
        Next
        <ArrowRight />
      </Button>
    </div>
  ) : null;
}
export function TrackingHistory() {
  const { data } = useWorkspace();
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(0);
  const history = useResource<{ posts: Post[]; has_more: boolean }>(
    `tracking/history?q=${encodeURIComponent(search)}&offset=${page * 25}`,
  );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>The moments you made time for.</h1>
          <p>Your private X tracking history, kept for 30 days.</p>
        </div>
      </div>
      <Input
        aria-label="Search tracked post history"
        className="mb-5"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setPage(0);
        }}
        placeholder="Search by X username…"
        maxLength={80}
      />
      {history.error ? (
        <Problem message={history.error} retry={() => void history.reload()} />
      ) : !history.value ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          {history.value.posts.length ? (
            <div className="list-panel">
              {history.value.posts.map((p) => (
                <div className="list-row" key={p.id}>
                  <Check className="text-emerald-600" size={18} />
                  <div className="list-row-main">
                    <h3>@{p.handle}</h3>
                    <p>
                      Engaged{" "}
                      {dateLabel(p.completed_at!, data?.profile.timezone)}
                    </p>
                  </div>
                  <Button asChild variant="ghost" size="sm">
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      View on X<ArrowUpRight />
                    </a>
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Blank
              title="A fresh start."
              text="Posts you mark as engaged will appear here. Your completion history is visible only to you."
            />
          )}
          <Pagination
            page={page}
            next={history.value.has_more}
            busy={history.loading}
            setPage={setPage}
          />
        </>
      )}
    </>
  );
}

type TrackingReport = {
  configured: boolean;
  enabled: boolean;
  seat_limit: number;
  account_limit: number;
  monthly_cap_usd: number;
  used_usd: number;
  last_run_at: string | null;
  last_error: string | null;
  members: {
    id: string;
    name: string;
    username: string;
    active: boolean;
    tracked: number;
  }[];
};
export function TrackingAdmin() {
  const { demo } = useWorkspace();
  const report = useResource<TrackingReport>("tracking/admin", !demo);
  const [username, setUsername] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [postId, setPostId] = useState("");
  async function act(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setError("");
    try {
      await api("tracking/admin", { action, ...payload });
      setUsername("");
      await report.reload();
      toast.success("Tracking beta updated.");
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  if (demo) return null;
  return (
    <section className={`${styles.admin} settings-card`}>
      <div className="section-bar">
        <h2>X tracking beta</h2>
        <span className={styles.pill}>10 seats · 100 accounts each</span>
      </div>
      {report.error ? (
        <Problem message={report.error} retry={() => void report.reload()} />
      ) : !report.value ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <>
          <div className={styles.summary}>
            <div>
              <strong>
                {report.value.members.filter((m) => m.active).length} / 10
              </strong>
              <span>approved testers</span>
            </div>
            <div>
              <strong>
                ${Number(report.value.used_usd).toFixed(3)} / $
                {Number(report.value.monthly_cap_usd).toFixed(0)}
              </strong>
              <span>UTC month · estimated API usage</span>
            </div>
          </div>
          <p className={styles.footnote}>
            {report.value.configured
              ? "Server configuration is ready."
              : "Automatic tracking is not configured yet. Complete the server setup before enabling imports."}{" "}
            {report.value.last_run_at
              ? `Last importer run: ${new Date(report.value.last_run_at).toLocaleString()}.`
              : "The importer has not run yet."}
            {report.value.last_error
              ? ` Status: ${report.value.last_error.replaceAll("_", " ")}.`
              : ""}
          </p>
          <p className={styles.footnote}>
            TwittrAPI · updates during queue use · five checks per tester per
            UTC day. The shared $5 monthly cap is a conservative estimate at the
            current request tariff; it does not include hosting or other uses of
            your provider key.
          </p>
          <div className={styles.toolbar}>
            <b>{report.value.enabled ? "Imports enabled" : "Imports paused"}</b>
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void act("toggle", { enabled: !report.value!.enabled }).catch(
                  () => {},
                )
              }
            >
              {report.value.enabled ? "Pause imports" : "Enable imports"}
            </Button>
          </div>
          {report.value.last_error === "volume_limit" && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void act("retry_imports").catch(() => {})}
            >
              Retry blocked imports
            </Button>
          )}
          <form
            className={styles.adminForm}
            onSubmit={(e) => {
              e.preventDefault();
              void act("enroll", { username }).catch(() => {});
            }}
          >
            <label htmlFor="beta-username">
              Approve a tester by Looplane username
            </label>
            <div>
              <Input
                id="beta-username"
                required
                minLength={3}
                maxLength={25}
                pattern="[a-zA-Z0-9_]{3,25}"
                placeholder="Looplane username, without @"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <Button type="submit" disabled={busy}>
                <Plus />
                Approve tester
              </Button>
            </div>
            <small>
              They must have signed up and verified their email first. Your
              account counts as a seat if you approve yourself.
            </small>
          </form>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="list-panel">
            {report.value.members
              .filter((m) => m.active)
              .map((m) => (
                <div className="list-row" key={m.id}>
                  <div className="list-row-main">
                    <h3>{m.name}</h3>
                    <p>
                      @{m.username} · {m.tracked} tracked
                    </p>
                  </div>
                  <ConfirmAction
                    label="Remove tester"
                    title={`Remove @${m.username} from the API beta?`}
                    description="Their automatic queue will be locked. Their ordinary Looplane account and saved private history remain."
                    action={() => act("revoke", { id: m.id })}
                  />
                </div>
              ))}
          </div>
          <details className={styles.removal}>
            <summary>Remove an unavailable or deleted X post</summary>
            <form
              className={styles.adminForm}
              onSubmit={(e) => {
                e.preventDefault();
                void act("remove_post", { id: postId })
                  .then(() => setPostId(""))
                  .catch(() => {});
              }}
            >
              <label htmlFor="remove-x-id">X post ID</label>
              <div>
                <Input
                  id="remove-x-id"
                  required
                  pattern="[1-9][0-9]{0,19}"
                  placeholder="Numeric ID from its X URL"
                  value={postId}
                  onChange={(e) => setPostId(e.target.value)}
                />
                <Button variant="outline" disabled={busy} type="submit">
                  Remove cached post
                </Button>
              </div>
              <small>
                Erases its cached text and hides it from every active queue. The
                action is audited.
              </small>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
