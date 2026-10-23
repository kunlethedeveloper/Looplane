"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowDownWideNarrow,
  Check,
  CheckCheck,
  Clock3,
  Users,
  Plus,
  Search,
  Trash2,
  CalendarDays,
  ShieldCheck,
  Link2,
  Sparkles,
  Leaf,
  Bell,
  LogOut,
  LockKeyhole,
  LoaderCircle,
  Inbox,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  useWorkspace,
  api,
  reportAction,
  type AdminReport,
  type AccountDetails,
  type ClientConfig,
} from "@/components/workspace-provider";
import { Captcha } from "./captcha";
import { AddDialog, ConfirmAction } from "@/components/workspace-dialogs";
import {
  ImportedQueue,
  TrackedAccountsPage,
  TrackingHistory,
  TrackingAdmin,
} from "@/components/x-tracking";
import {
  activeQueue,
  ago,
  remaining,
  initials,
  dateLabel,
  DAY,
  type Post,
} from "@/lib/domain";
function Heading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {action}
    </div>
  );
}
function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <CheckCheck />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}
function Face({ name, index = 0 }: { name: string; index?: number }) {
  return <span className={`avatar tone-${index % 6}`}>{initials(name)}</span>;
}
export function WorkspaceScreen({ section }: { section: string }) {
  const { data } = useWorkspace();
  if (!data) return null;
  const views: Record<string, React.ReactNode> = {
    queue: <Queue />,
    mutuals: <Mutuals />,
    posts: <Posts />,
    history: <HistoryPage />,
    settings: <SettingsPage />,
    subscription: <FreeBetaAccess />,
    notifications: <Notifications />,
    admin: <Admin />,
    tracking: <TrackedAccountsPage />,
  };
  if (
    !data.access.allowed &&
    ["queue", "mutuals", "tracking"].includes(section)
  )
    return (
      <>
        <Heading
          title="Your queue is on pause."
          subtitle="Your account, history, and settings are still here."
        />
        <Empty
          title={
            data.access.state === "suspended"
              ? "This account is suspended."
              : data.access.state === "unverified"
                ? "Finish verifying your account."
                : "This account is currently restricted."
          }
          text={
            data.access.state === "suspended"
              ? "Please contact support to review your account."
              : data.access.state === "unverified"
                ? "Check your inbox for your verification link."
                : "Please contact support to review your account. Looplane is free during beta."
          }
          action={
            <Button asChild>
              <Link
                href={
                  data.access.state === "unverified" ? "/verify-email" : "/help"
                }
              >
                {data.access.state === "unverified"
                  ? "Verify email"
                  : "Get help"}
                <ArrowRight />
              </Link>
            </Button>
          }
        />
      </>
    );
  return views[section];
}
function Queue() {
  const { data, demo } = useWorkspace();
  const [circle, setCircle] = useState(false);
  if (demo || !data?.tracking?.enrolled) return <CircleQueue />;
  return (
    <>
      <div
        className="mb-6 flex flex-wrap gap-2"
        role="group"
        aria-label="Post source"
      >
        <Button
          size="sm"
          variant={circle ? "ghost" : "default"}
          aria-pressed={!circle}
          onClick={() => setCircle(false)}
        >
          Tracked X accounts
        </Button>
        <Button
          size="sm"
          variant={circle ? "default" : "ghost"}
          aria-pressed={circle}
          onClick={() => setCircle(true)}
        >
          Looplane circle
        </Button>
      </div>
      {circle ? <CircleQueue /> : <ImportedQueue />}
    </>
  );
}
function CircleQueue() {
  const { data, demo, now, command, busy } = useWorkspace();
  const [tab, setTab] = useState("pending"),
    [dialog, setDialog] = useState<"mutual" | null>(null);
  const focus = useRef<HTMLDivElement>(null);
  if (!data) return null;
  const pending = activeQueue(data.queue, now),
    item = pending[0],
    done = data.history.filter(
      (p) => Date.parse(p.completed_at || "") > now - DAY,
    ),
    skipped = data.queue.filter(
      (p) => p.skipped_at && Date.parse(p.expires_at) > now,
    ),
    expiring = pending.filter((p) => Date.parse(p.expires_at) < now + 7200000);
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: data.profile.timezone,
    }).format(now),
  );
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  async function complete(op: string, id: string) {
    try {
      await command(op, { id });
      toast.success(
        op === "complete"
          ? "Progress saved. On to the next one."
          : "Skipped. Your queue, your pace.",
      );
      setTimeout(() => focus.current?.focus(), 50);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <>
      <Heading
        title={`${greeting}, ${data.profile.name.split(" ")[0]}.`}
        subtitle="A little catching up. A little more connection."
        action={
          <div className="day-stamp">
            <CalendarDays size={14} />
            {new Intl.DateTimeFormat("en-NG", {
              weekday: "short",
              month: "short",
              day: "numeric",
              timeZone: data.profile.timezone,
            }).format(now)}
          </div>
        }
      />
      <div className="stats-strip">
        {[
          {
            label: "In your queue",
            value: pending.length,
            note: "posts",
            icon: Inbox,
          },
          {
            label: "Completed",
            value: done.length,
            note: "last 24h",
            icon: CheckCheck,
          },
          {
            label: "Your circle",
            value: data.mutuals.filter((m) => m.status === "accepted").length,
            note: "mutuals in your circle",
            icon: Users,
          },
          {
            label: "Expiring soon",
            value: expiring.length,
            note: "within 2 hours",
            icon: Clock3,
          },
        ].map((s) => (
          <div className="stat-item" key={s.label}>
            <span className="stat-label">
              <s.icon size={14} />
              {s.label}
            </span>
            <strong
              className={
                s.label === "Expiring soon" && s.value ? "warning-text" : ""
              }
            >
              {s.value}
              <small>{s.note}</small>
            </strong>
          </div>
        ))}
      </div>
      <div className="section-bar">
        <h2>Your daily queue</h2>
        <span className="flex items-center gap-1">
          <ArrowDownWideNarrow size={14} />
          Closest to expiry first
        </span>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList variant="line" className="queue-tabs">
          <TabsTrigger value="pending">
            To read{" "}
            <span className="ml-1 text-xs opacity-60">{pending.length}</span>
          </TabsTrigger>
          <TabsTrigger value="done">
            Done <span className="ml-1 text-xs opacity-60">{done.length}</span>
          </TabsTrigger>
          <TabsTrigger value="skipped">Skipped</TabsTrigger>
        </TabsList>
        <TabsContent value="pending">
          <div className="queue-grid">
            <div>
              {item ? (
                <div
                  ref={focus}
                  tabIndex={-1}
                  className="outline-none"
                  aria-label={`Next post by ${item.name}`}
                >
                  <article className="queue-card" key={item.id}>
                    <div className="queue-card-label">
                      <span>
                        <Sparkles size={13} />
                        UP NEXT FOR YOU
                      </span>
                      <span>
                        {pending.length}{" "}
                        {pending.length === 1 ? "post" : "posts"} to catch up on
                      </span>
                    </div>
                    <div className="queue-card-body">
                      <div className="person-line">
                        <Face name={item.name} />
                        <div>
                          <b>{item.name}</b>
                          <span>@{item.handle}</span>
                        </div>
                        <span
                          className={`status ${Date.parse(item.expires_at) - now < 7200000 ? "warning" : ""}`}
                        >
                          <Clock3 size={12} />
                          {remaining(item.expires_at, now)}
                        </span>
                      </div>
                      <p className="queue-post-text">
                        {item.note ||
                          `A new post from @${item.handle}. Open it on X to take a look.`}
                      </p>
                      <div className="post-source">
                        <Link2 size={13} />
                        {demo
                          ? "Illustrative sample · opens X home"
                          : `Creator’s note · added ${ago(item.created_at, now)}`}
                      </div>
                    </div>
                    <div className="queue-card-footer">
                      <Button variant="outline" asChild>
                        <a
                          href={demo ? "https://x.com" : item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            void command("open", { id: item.id }).catch(
                              () => {},
                            )
                          }
                        >
                          Open on X<ArrowUpRight />
                        </a>
                      </Button>
                      <Button
                        onClick={() => void complete("complete", item.id)}
                        disabled={busy}
                      >
                        {busy ? (
                          <LoaderCircle className="animate-spin" />
                        ) : (
                          <Check />
                        )}
                        Mark done
                      </Button>
                      <Button
                        className="skip-button"
                        variant="ghost"
                        onClick={() => void complete("skip", item.id)}
                        disabled={busy}
                      >
                        Skip
                        <ArrowRight size={13} />
                      </Button>
                    </div>
                  </article>
                  <p className="queue-private-note">
                    <ShieldCheck size={13} />
                    Your progress is private. Interact on your own terms.
                  </p>
                </div>
              ) : (
                <Empty
                  title={
                    data.mutuals.length
                      ? "You’re all caught up."
                      : "Your circle starts here."
                  }
                  text={
                    data.mutuals.length
                      ? "A clear queue. A little room to breathe. New posts from your mutuals will appear here."
                      : "Add a creator you know. Once they accept, their new posts will appear in your queue."
                  }
                  action={
                    <Button
                      variant="outline"
                      onClick={() => setDialog("mutual")}
                    >
                      <Users />
                      Add a mutual
                    </Button>
                  }
                />
              )}
            </div>
            <aside>
              <div className="up-next">
                <div className="up-next-header">
                  On the horizon
                  <span>{Math.max(0, pending.length - 1)} more</span>
                </div>
                {pending.slice(1, 5).map((p, i) => (
                  <div className="up-next-row" key={p.id}>
                    <Face name={p.name} index={i + 1} />
                    <div>
                      <b>{p.name}</b>
                      <p>@{p.handle}</p>
                      <small>{remaining(p.expires_at, now)}</small>
                    </div>
                  </div>
                ))}
                {pending.length <= 1 && (
                  <p className="p-5 text-sm text-slate-500">
                    You’ve reached the last one.
                  </p>
                )}
              </div>
              <div className="gentle-note">
                <Leaf size={22} />
                <h3>Connection, without the pressure.</h3>
                <p>
                  You don’t have to get through every post. A thoughtful moment
                  is worth more than a rushed one.
                </p>
              </div>
            </aside>
          </div>
        </TabsContent>
        <TabsContent value="done">
          {done.length ? (
            <PostList posts={done} />
          ) : (
            <Empty
              title="A fresh start."
              text="Your completed posts will appear here. Pick one from your queue when you’re ready."
            />
          )}
        </TabsContent>
        <TabsContent value="skipped">
          {skipped.length ? (
            <PostList posts={skipped} />
          ) : (
            <Empty
              title="Nothing skipped."
              text="Not every post needs your time. You can skip anything in your queue."
            />
          )}
        </TabsContent>
      </Tabs>
      <AddDialog type={dialog} close={() => setDialog(null)} />
    </>
  );
}
function PostList({ posts, own = false }: { posts: Post[]; own?: boolean }) {
  const { data, now, demo, command } = useWorkspace();
  return (
    <div className="list-panel">
      {posts.map((p, i) => (
        <article className="list-row" key={p.id}>
          <Face name={p.name} index={i} />
          <div className="list-row-main">
            <h3>
              {own ? "Your post" : p.name}{" "}
              <span className="muted font-normal text-xs">@{p.handle}</span>
            </h3>
            <p>
              {p.completed_at
                ? `Completed ${dateLabel(p.completed_at, data?.profile.timezone)}`
                : `Added ${dateLabel(p.created_at, data?.profile.timezone)}`}
            </p>
            {p.note && <p className="row-note">{p.note}</p>}
          </div>
          <div className="row-actions">
            <span className={`status ${p.completed_at ? "success" : ""}`}>
              {p.completed_at ? (
                <>
                  <Check size={12} />
                  Done
                </>
              ) : p.removed_at ? (
                "Removed"
              ) : p.skipped_at ? (
                "Skipped"
              ) : (
                remaining(p.expires_at, now)
              )}
            </span>
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label={`Open post by ${p.handle} on X`}
            >
              <a
                href={demo && !own ? "https://x.com" : p.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ArrowUpRight />
              </a>
            </Button>
            {own && !p.removed_at && (
              <ConfirmAction
                label="Remove post"
                title="Remove this post?"
                description="It will leave your mutuals’ queues. It still counts toward your rolling 24-hour allowance."
                action={async () => {
                  await command("remove_post", { id: p.id });
                  toast.success("Post removed.");
                }}
              >
                <Trash2 size={16} />
              </ConfirmAction>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
function Mutuals() {
  const { data, command, busy } = useWorkspace();
  const [search, setSearch] = useState(""),
    [dialog, setDialog] = useState<"mutual" | null>(null);
  if (!data) return null;
  const list = data.mutuals.filter((m) =>
    `${m.name} ${m.handle}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <Heading
        title="Good people. Your people."
        subtitle={`${data.mutuals.filter((m) => m.status === "accepted").length} mutuals · a circle built one connection at a time.`}
        action={
          <Button onClick={() => setDialog("mutual")}>
            <Plus />
            Add mutual
          </Button>
        }
      />
      <div className="search-bar">
        <div className="search-input">
          <Search size={17} />
          <Input
            aria-label="Search mutuals"
            placeholder="Find someone in your circle…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      {list.length ? (
        <div className="mutual-grid">
          {list.map((m, i) => (
            <article key={m.id} className="mutual-card">
              <div className="mutual-card-top">
                <Face name={m.name} index={i} />
                <ConfirmAction
                  label="Remove mutual"
                  title={`Remove @${m.handle}?`}
                  description="Outstanding posts will leave both queues. You can send a new request later."
                  action={async () => {
                    await command("remove_mutual", { id: m.id });
                    toast.success("Connection removed.");
                  }}
                >
                  <Trash2 size={15} />
                </ConfirmAction>
              </div>
              <h3>{m.name}</h3>
              <p>@{m.handle}</p>
              <div className="mutual-card-bottom">
                <a
                  href={`https://x.com/${m.handle}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  X profile
                  <ArrowUpRight size={13} />
                </a>
                {m.status === "pending" && m.incoming ? (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void reportAction(
                        () => command("accept_mutual", { id: m.id }),
                        "Connection accepted.",
                      )
                    }
                  >
                    <Check />
                    Accept
                  </Button>
                ) : (
                  <span
                    className={`status ${m.status === "accepted" ? "success" : ""}`}
                  >
                    {m.status === "accepted" ? "Connected" : "Request sent"}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          title={
            search
              ? "No one by that name."
              : "Your circle starts with one person."
          }
          text={
            search
              ? "Try another name or X handle."
              : "Add a creator you know and invite them into your daily loop."
          }
          action={
            !search ? (
              <Button onClick={() => setDialog("mutual")}>
                <Plus />
                Add your first mutual
              </Button>
            ) : undefined
          }
        />
      )}
      <p className="queue-private-note !mt-7">
        <ShieldCheck size={13} />X handles are self-reported. Connections are
        confirmed here in Looplane.
      </p>
      <AddDialog type={dialog} close={() => setDialog(null)} />
    </>
  );
}
function Posts() {
  const { data, now, demo } = useWorkspace();
  const [dialog, setDialog] = useState<"post" | null>(null),
    [filter, setFilter] = useState("all"),
    [page, setPage] = useState(0),
    [remote, setRemote] = useState<{ posts: Post[]; has_more: boolean }>({
      posts: [],
      has_more: false,
    }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    if (demo || !data) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await api<{ posts: Post[]; has_more: boolean }>(
          `posts?filter=${filter}&offset=${page * 100}`,
        );
        if (active) setRemote(result);
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [demo, data, filter, page, retry]);
  if (!data) return null;
  const posts = demo
    ? data.posts.filter(
        (p) =>
          filter === "all" ||
          (filter === "active"
            ? !p.removed_at && Date.parse(p.expires_at) > now
            : !!p.removed_at || Date.parse(p.expires_at) <= now),
      )
    : remote.posts;
  return (
    <>
      <Heading
        title="What you’re sharing."
        subtitle="Your thoughts, out in the world. Keep track of the links you’ve added."
        action={
          <Button
            disabled={!data.access.allowed}
            onClick={() => setDialog("post")}
          >
            <Plus />
            Add post
          </Button>
        }
      />
      <div className="info-box mb-7">
        <Clock3 size={18} />
        <div>
          <b>No daily post limit.</b>
          <br />
          Share something when you have something to say. Each post stays in the
          queue for 24 hours.
        </div>
      </div>
      <Tabs
        value={filter}
        onValueChange={(value) => {
          setFilter(value);
          setPage(0);
        }}
      >
        <TabsList variant="line" className="mb-5">
          <TabsTrigger value="all">All posts</TabsTrigger>
          <TabsTrigger value="active">Active</TabsTrigger>
          <TabsTrigger value="archived">Archived</TabsTrigger>
        </TabsList>
        <TabsContent value={filter}>
          {!demo && loading ? (
            <p className="muted py-8" role="status">
              Loading your posts…
            </p>
          ) : error ? (
            <div className="form-stack py-5">
              <p className="form-error" role="alert">
                {error}
              </p>
              <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
                Try again
              </Button>
            </div>
          ) : posts.length ? (
            <PostList posts={posts} own />
          ) : (
            <Empty
              title={
                filter === "all" && page === 0
                  ? "Got something to share?"
                  : "No posts here yet."
              }
              text={
                filter === "all" && page === 0
                  ? "Paste your latest X post and give your circle a chance to catch up."
                  : "Try another filter or go back to the previous page."
              }
              action={
                <Button
                  disabled={!data.access.allowed}
                  onClick={() => setDialog("post")}
                >
                  <Plus />
                  Add your first post
                </Button>
              }
            />
          )}
        </TabsContent>
      </Tabs>
      {!demo && (page > 0 || remote.has_more) && (
        <div className="flex justify-between mt-5 items-center">
          <Button
            variant="outline"
            disabled={page === 0 || loading}
            onClick={() => setPage((n) => n - 1)}
          >
            Previous
          </Button>
          <span className="muted">Page {page + 1}</span>
          <Button
            variant="outline"
            disabled={!remote.has_more || loading || !!error}
            onClick={() => setPage((n) => n + 1)}
          >
            Next
          </Button>
        </div>
      )}
      <AddDialog type={dialog} close={() => setDialog(null)} />
    </>
  );
}
function HistoryPage() {
  const { data } = useWorkspace();
  const [circle, setCircle] = useState(false);
  if (!data?.tracking?.enrolled) return <CircleHistory />;
  return (
    <>
      <div
        className="mb-6 flex flex-wrap gap-2"
        role="group"
        aria-label="History source"
      >
        <Button
          size="sm"
          variant={circle ? "ghost" : "default"}
          aria-pressed={!circle}
          onClick={() => setCircle(false)}
        >
          Tracked X posts
        </Button>
        <Button
          size="sm"
          variant={circle ? "default" : "ghost"}
          aria-pressed={circle}
          onClick={() => setCircle(true)}
        >
          Looplane circle
        </Button>
      </div>
      {circle ? <CircleHistory /> : <TrackingHistory />}
    </>
  );
}
function CircleHistory() {
  const { data, now, demo } = useWorkspace();
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("7");
  const [page, setPage] = useState(0),
    [remote, setRemote] = useState<{ posts: Post[]; has_more: boolean }>({
      posts: [],
      has_more: false,
    }),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (demo) return;
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      api<{ posts: Post[]; has_more: boolean }>(
        `history?period=${filter}&q=${encodeURIComponent(search)}&offset=${page * 100}`,
      )
        .then((v) => {
          if (active) setRemote(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [demo, filter, search, page]);
  if (!data) return null;
  const day = (n: number) =>
    new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: data.profile.timezone,
    }).format(n);
  const sampleList = data.history.filter((p) => {
    const date = Date.parse(p.completed_at || "");
    return (
      `${p.name} ${p.handle}`.toLowerCase().includes(search.toLowerCase()) &&
      (filter === "today"
        ? day(date) === day(now)
        : filter === "yesterday"
          ? day(date) === day(now - DAY)
          : date >= now - Number(filter) * DAY)
    );
  });
  const list = demo ? sampleList : remote.posts;
  return (
    <>
      <Heading
        title="The moments you made time for."
        subtitle="Your completed posts, saved just for you."
      />
      <div className="search-bar">
        <div className="search-input">
          <Search size={17} />
          <Input
            placeholder="Search by creator…"
            aria-label="Search history"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            maxLength={80}
          />
        </div>
        <Select
          value={filter}
          onValueChange={(v) => {
            setFilter(v);
            setPage(0);
          }}
        >
          <SelectTrigger aria-label="History period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="7">Last 7 days</SelectItem>
            <SelectItem value="30">Last 30 days</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="muted py-8" role="status">
          Loading your history…
        </p>
      ) : list.length ? (
        <PostList posts={list} />
      ) : (
        <Empty
          title="No completed posts here yet."
          text="Try a different filter, or spend a moment with your daily queue."
          action={
            <Button asChild variant="outline">
              <Link href="/app">
                Back to your queue
                <ArrowRight />
              </Link>
            </Button>
          }
        />
      )}
      {!demo && (page > 0 || remote.has_more) && (
        <div className="flex justify-between mt-5">
          <Button
            variant="outline"
            disabled={page === 0 || loading}
            onClick={() => setPage((n) => n - 1)}
          >
            Previous
          </Button>
          <span className="muted">Page {page + 1}</span>
          <Button
            variant="outline"
            disabled={!remote.has_more || loading}
            onClick={() => setPage((n) => n + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </>
  );
}
function SettingsPage() {
  const { data, command, demo, busy } = useWorkspace();
  const [error, setError] = useState(""),
    [password, setPassword] = useState(""),
    [newPassword, setNewPassword] = useState("");
  const [account, setAccount] = useState<AccountDetails | null>(null);
  const [captchaKey, setCaptchaKey] = useState(""),
    [captchaToken, setCaptchaToken] = useState(""),
    [captchaReset, setCaptchaReset] = useState(0);
  useEffect(() => {
    if (!demo)
      api<ClientConfig>("config")
        .then((c) => setCaptchaKey(c.captchaSiteKey || ""))
        .catch(() =>
          setError("Account security could not load. Please refresh."),
        );
  }, [demo]);
  useEffect(() => {
    if (!demo)
      api<AccountDetails>("account")
        .then(setAccount)
        .catch(() => {});
  }, [demo]);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const v = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await command("profile", v);
      toast.success("Profile updated.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function security(op: string) {
    if (demo) {
      toast.info(
        "Account security is available after you create a live account.",
      );
      return;
    }
    try {
      await api(`auth/${op}`, { password, newPassword, captchaToken });
    } finally {
      setCaptchaReset((n) => n + 1);
    }
    toast.success(
      op === "password" ? "Password changed." : "You’ve been signed out.",
    );
    // A full navigation clears all sensitive workspace state after session revocation.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (op !== "password") location.href = "/login";
  }
  return (
    <>
      <Heading
        title="Make yourself at home."
        subtitle="Your details, preferences, and account controls."
      />
      <section className="settings-card mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>Your access</h2>
          <span className="status">Free beta</span>
        </div>
        <p>
          No trial countdown, subscription or payment required. Unlimited
          mutuals and daily posts, with fair-use rate limits.
        </p>
        <LegacyRenewalNotice />
      </section>
      <div className="settings-grid">
        <section className="settings-card">
          <h2>Your profile</h2>
          {account && (
            <div className="text-sm text-slate-500 mb-5">
              <p>{account.email}</p>
              <p>
                {account.verified
                  ? "Email verified"
                  : "Email verification pending"}
              </p>
            </div>
          )}
          <p>How you show up in your creator circle.</p>
          <form onSubmit={save} className="form-stack">
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="field">
              <label htmlFor="profile-name">Full name</label>
              <Input
                id="profile-name"
                name="name"
                defaultValue={data.profile.name}
                required
                maxLength={80}
              />
            </div>
            <div className="two-fields">
              <div className="field">
                <label htmlFor="username">App username</label>
                <Input
                  id="username"
                  name="username"
                  defaultValue={data.profile.username}
                  minLength={3}
                  maxLength={25}
                  pattern="[a-zA-Z0-9_]+"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="x-handle">X username</label>
                <Input
                  id="x-handle"
                  name="x_handle"
                  defaultValue={data.profile.x_handle}
                  maxLength={16}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>Time zone</label>
              <Select name="timezone" defaultValue={data.profile.timezone}>
                <SelectTrigger className="w-full" aria-label="Time zone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "Africa/Lagos",
                    "Africa/Accra",
                    "Africa/Nairobi",
                    "Europe/London",
                    "America/New_York",
                    "America/Los_Angeles",
                    "Asia/Kolkata",
                    "UTC",
                  ].map((z) => (
                    <SelectItem key={z} value={z}>
                      {z.replaceAll("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button disabled={busy} type="submit" className="w-fit">
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </form>
        </section>
        <div>
          <section className="settings-card">
            <h2>The little preferences</h2>
            <div className="settings-row">
              <div>
                <b>In-app notifications</b>
                <p>Connection requests and account updates.</p>
              </div>
              <Switch
                checked={data.profile.notifications}
                aria-label="In-app notifications"
                disabled={busy}
                onCheckedChange={(notifications) =>
                  void reportAction(
                    () => command("profile", { notifications }),
                    "Preference saved.",
                  )
                }
              />
            </div>
            <div className="settings-row">
              <div>
                <b>Help shape Looplane</b>
                <p>Tell us how the free beta is working for you.</p>
              </div>
              <Button asChild variant="ghost">
                <a
                  href="https://x.com/trylooplane"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Feedback
                  <ArrowUpRight />
                </a>
              </Button>
            </div>
          </section>
          <section className="settings-card">
            <h2>Security</h2>
            {captchaKey && (
              <Captcha
                siteKey={captchaKey}
                onToken={setCaptchaToken}
                resetKey={captchaReset}
              />
            )}
            <p>Use your current password for sensitive changes.</p>
            <div className="form-stack">
              <div className="field">
                <label htmlFor="current-password">Current password</label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="new-password">New password</label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <Button
                variant="outline"
                onClick={() =>
                  void reportAction(
                    () => security("password"),
                    "Security updated.",
                  )
                }
              >
                <LockKeyhole />
                Change password
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  void reportAction(
                    () => security("logout-all"),
                    "Sessions revoked.",
                  )
                }
              >
                <LogOut />
                Log out all sessions
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  if (demo) {
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Clear deleted account state.
                    location.href = "/";
                    return;
                  }
                  void reportAction(() => security("logout"), "Signed out.");
                }}
              >
                Log out
              </Button>
              <ConfirmAction
                label="Delete account"
                title="Delete your Looplane account?"
                description="This removes your profile, connections and posts. Any previous card renewal is stopped first. Limited historical payment and security records may remain. Enter your current password in Security first."
                action={async () => {
                  if (demo)
                    throw new Error(
                      "There is no live account to delete in this sample workspace.",
                    );
                  try {
                    await api("account/delete", { password, captchaToken });
                  } finally {
                    setCaptchaReset((n) => n + 1);
                  }
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Clear deleted account state.
                  location.href = "/";
                }}
              />
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
function LegacyRenewalNotice() {
  const { data, demo, refresh } = useWorkspace();
  const [pending, setPending] = useState(false);
  if (!data?.billing.auto_renews || demo) return null;
  return (
    <div
      className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"
      role="status"
    >
      <h3 className="font-medium">
        A previous card renewal needs to be stopped.
      </h3>
      <p className="mt-1 text-sm text-slate-600">
        You already have free beta access. Stop the old renewal to prevent
        future charges from your previous plan.
      </p>
      <Button
        className="mt-3"
        variant="outline"
        disabled={pending}
        onClick={() =>
          void reportAction(async () => {
            setPending(true);
            try {
              await api("billing/cancel", {});
              await refresh();
            } finally {
              setPending(false);
            }
          }, "Previous renewal stopped. Your free beta access continues.")
        }
      >
        {pending && <LoaderCircle size={16} className="animate-spin" />}
        Stop previous renewal
      </Button>
    </div>
  );
}
// Keep old billing bookmarks and Paystack callbacks useful, without checkout links.
function FreeBetaAccess() {
  const { data, demo, refresh } = useWorkspace();
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [reference, setReference] = useState("");
  const verificationRef = useRef<string | null>(null);
  useEffect(() => {
    const ref = new URLSearchParams(location.search).get("reference");
    if (!ref || demo || verificationRef.current === ref) return;
    verificationRef.current = ref;
    queueMicrotask(() => {
      setReference(ref);
      setPending(true);
    });
    api("billing/verify", { reference: ref })
      .then(() => refresh())
      .catch((e) => setError(e.message))
      .finally(() => setPending(false));
  }, [demo, refresh]);
  if (!data) return null;
  return (
    <>
      <Heading
        title="You’re in the free beta."
        subtitle="Keep up with your circle, at your own pace."
      />
      <section className="settings-card">
        <span className="status">Free during beta</span>
        <h2 className="mt-5">Your workspace. No countdown.</h2>
        <p>
          No trial, subscription or payment is required. Your queue, mutuals,
          posts and history are ready when you are.
        </p>
        <ul className="my-6 space-y-3">
          {[
            "Unlimited mutuals",
            "No daily post cap",
            "A personal 24-hour queue",
            "Private completion tracking and history",
          ].map((text) => (
            <li className="flex items-center gap-2" key={text}>
              <Check size={17} />
              {text}
            </li>
          ))}
        </ul>
        <p>
          Fair-use rate limits keep the platform usable for everyone. We’ll
          announce any future paid options in advance; joining this beta does
          not authorize a payment.
        </p>
        <Button asChild className="mt-5">
          <Link href={demo ? "/app?demo=1" : "/app"}>
            Go to your queue <ArrowRight />
          </Link>
        </Button>
        <LegacyRenewalNotice />
      </section>
      {!demo && (
        <details className="settings-card mt-6">
          <summary className="cursor-pointer font-medium">
            Made a payment before the free beta?
          </summary>
          <p className="mt-4">
            Previous payments can still be checked. You don’t need to pay again
            to use Looplane.
          </p>
          <form
            className="form-stack mt-4"
            onSubmit={async (event) => {
              event.preventDefault();
              setPending(true);
              setError("");
              try {
                await api("billing/verify", { reference });
                await refresh();
                toast.success(
                  "Previous payment checked. Free beta access continues.",
                );
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setPending(false);
              }
            }}
          >
            <label htmlFor="previous-payment-reference">
              Previous payment reference
            </label>
            <Input
              id="previous-payment-reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={150}
              required
            />
            <Button variant="outline" disabled={pending}>
              {pending && <LoaderCircle className="animate-spin" />}Check
              previous payment
            </Button>
          </form>
        </details>
      )}
      {error && (
        <p className="form-error mt-4" role="alert">
          {error}
        </p>
      )}
      <div className="gentle-note mt-6">
        <Leaf />
        <h3>Help shape Looplane.</h3>
        <p>Tell us what makes keeping up easier, and what could work better.</p>
        <a
          className="text-blue-600"
          href="https://x.com/trylooplane"
          target="_blank"
          rel="noopener noreferrer"
        >
          Share feedback on X ↗
        </a>
      </div>
    </>
  );
}
function Notifications() {
  const { data } = useWorkspace();
  if (!data) return null;
  return (
    <>
      <Heading
        title="A little heads-up."
        subtitle="Updates from your circle and your account."
      />
      {data.notices.length ? (
        <div className="list-panel">
          {data.notices.map((n) => (
            <div className="notice-row" key={n.id}>
              <Bell size={18} />
              <div>
                <p>{n.title}</p>
                <small>{dateLabel(n.created_at, data.profile.timezone)}</small>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          title="All quiet here."
          text="You’ll see new connection requests and important account updates here."
        />
      )}
    </>
  );
}
function Admin() {
  const { data } = useWorkspace();
  const [report, setReport] = useState<{
      metrics: Record<string, number>;
      users: { id: string; name: string; username: string; status: string }[];
    } | null>(null),
    [error, setError] = useState(""),
    [search, setSearch] = useState("");
  useEffect(() => {
    if (data?.profile.role === "admin")
      api<AdminReport>("admin")
        .then(setReport)
        .catch((e) => setError(e.message));
  }, [data?.profile.role]);
  if (data?.profile.role !== "admin")
    return (
      <Empty
        title="This area is restricted."
        text="Only authorized administrators can access account and system information."
      />
    );
  return (
    <>
      <Heading
        title="Workspace overview."
        subtitle="Essential account and system activity."
      />
      <TrackingAdmin />
      {error && <p className="form-error">{error}</p>}
      <div className="admin-metrics">
        {Object.entries(report?.metrics || {}).map(([k, v]) => (
          <div key={k} className="admin-metric">
            <p>{k.replaceAll("_", " ")}</p>
            <strong>
              {k.endsWith("revenue_minor")
                ? `₦${(v / 100).toLocaleString()}`
                : v}
            </strong>
          </div>
        ))}
      </div>
      <Input
        aria-label="Search users"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search users…"
        className="mb-5"
      />
      <div className="list-panel">
        {report?.users
          .filter((u) =>
            `${u.name} ${u.username}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map((u) => (
            <div className="list-row" key={u.id}>
              <div className="list-row-main">
                <h3>{u.name}</h3>
                <p>
                  @{u.username} · {u.status}
                </p>
              </div>
              <ConfirmAction
                label={u.status === "suspended" ? "Reinstate" : "Suspend"}
                title="Update this account’s access?"
                description="This action is recorded in the audit log. Suspension immediately prevents core app access."
                action={async () => {
                  await api("admin", {
                    id: u.id,
                    status: u.status === "suspended" ? "active" : "suspended",
                  });
                  setReport(await api<AdminReport>("admin"));
                }}
              />
            </div>
          ))}
      </div>
    </>
  );
}
