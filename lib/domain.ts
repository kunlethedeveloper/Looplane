export class DomainError extends Error {
  status = 422;
}
export type Profile = {
  id: string;
  name: string;
  username: string;
  x_handle: string;
  timezone: string;
  notifications: boolean;
  role?: string;
  onboarded?: boolean;
};
export type Post = {
  id: string;
  creator_id: string;
  name: string;
  handle: string;
  url: string;
  note: string;
  created_at: string;
  expires_at: string;
  completed_at?: string | null;
  skipped_at?: string | null;
  removed_at?: string | null;
};
export type Mutual = {
  id: string;
  user_id: string;
  name: string;
  handle: string;
  status: "accepted" | "pending";
  incoming?: boolean;
};
export type Workspace = {
  profile: Profile;
  queue: Post[];
  posts: Post[];
  history: Post[];
  mutuals: Mutual[];
  server_now: string;
  access: { state: string; allowed: boolean; ends_at: string | null };
  billing: {
    status: string;
    next_billing_at?: string | null;
    cancel_at_period_end?: boolean;
  };
  notices: { id: string; title: string; created_at: string }[];
};
export const DAY = 86_400_000;
export function parsePostUrl(input: string) {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    throw new DomainError("That X post link doesn't look valid.");
  }
  if (
    u.protocol !== "https:" ||
    !["x.com", "www.x.com", "twitter.com", "www.twitter.com"].includes(
      u.hostname.toLowerCase(),
    ) ||
    u.username ||
    u.password ||
    u.port
  )
    throw new DomainError("Use a direct https://x.com/username/status/… link.");
  const m = u.pathname.match(
    /^\/([A-Za-z0-9_]{1,15})\/status\/([1-9][0-9]{0,19})\/?$/,
  );
  if (!m)
    throw new DomainError("Paste a link to a specific X post, not a profile.");
  return {
    handle: m[1].toLowerCase(),
    id: m[2],
    url: `https://x.com/${m[1].toLowerCase()}/status/${m[2]}`,
  };
}
export function normalizeHandle(s: string) {
  const v = s.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,15}$/.test(v))
    throw new DomainError("Use 1–15 letters, numbers, or underscores.");
  return v;
}
export function normalizePhone(s: string) {
  let p = s.replace(/[\s()-]/g, "");
  if (/^0[789]\d{9}$/.test(p)) p = "+234" + p.slice(1);
  if (!/^\+[1-9]\d{7,14}$/.test(p))
    throw new DomainError(
      "Enter a phone number with country code, for example +234…",
    );
  return p;
}
export function remaining(expiry: string, now: number) {
  const m = Math.max(0, Math.ceil((Date.parse(expiry) - now) / 60000));
  return !m
    ? "Expired"
    : m < 60
      ? `${m}m left`
      : `${Math.floor(m / 60)}h ${m % 60}m left`;
}
export function ago(time: string, now: number) {
  const m = Math.max(0, Math.floor((now - Date.parse(time)) / 60000));
  return m < 1
    ? "just now"
    : m < 60
      ? `${m}m ago`
      : `${Math.floor(m / 60)}h ago`;
}
export function dateLabel(value: string, timezone = "Africa/Lagos") {
  return new Intl.DateTimeFormat("en-NG", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}
export function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
}
export function rollingAllowance(posts: Post[], now: number) {
  const recent = posts.filter((p) => Date.parse(p.created_at) > now - DAY);
  return {
    used: recent.length,
    next:
      recent.length >= 2
        ? new Date(
            Math.min(...recent.map((p) => Date.parse(p.created_at))) + DAY,
          ).toISOString()
        : null,
  };
}
export function activeQueue(posts: Post[], now: number) {
  return posts
    .filter(
      (p) =>
        !p.completed_at &&
        !p.skipped_at &&
        !p.removed_at &&
        Date.parse(p.expires_at) > now,
    )
    .sort(
      (a, b) =>
        Date.parse(a.expires_at) - Date.parse(b.expires_at) ||
        a.id.localeCompare(b.id),
    );
}
export function demoWorkspace(): Workspace {
  const now = Date.now(),
    at = (h: number) => new Date(now - h * 3600000).toISOString();
  const people = [
    [
      "Amaka Okafor",
      "amaka_design",
      "Design is a conversation. The best interfaces make people feel understood, before they even click a button.",
    ],
    [
      "Tunde Adebayo",
      "tunde_builds",
      "A small update from my corner of the internet: I finally shipped the side project I kept putting off. Here’s what I learned along the way.",
    ],
    [
      "Zainab Bello",
      "zainab_writes",
      "The most underrated skill as a creator? Paying attention. Your next good idea is probably hiding in an ordinary conversation.",
    ],
    [
      "Joshua Eze",
      "josh_codes",
      "Less time choosing the perfect stack. More time making something people can actually use. A reminder for myself today.",
    ],
    [
      "Dami Akin",
      "dami_creates",
      "Sharing a few things I’m learning about finding your voice online. Consistency gets easier when you stop trying to sound like everyone else.",
    ],
    [
      "Favour James",
      "favour_tech",
      "A little progress is still progress. What’s one thing you’re proud of building this week?",
    ],
  ];
  const queue: Post[] = people.map((p, i) => ({
    id: `sample-${i}`,
    creator_id: `person-${i}`,
    name: p[0],
    handle: p[1],
    note: p[2],
    url: `https://x.com/${p[1]}`,
    created_at: at([22.5, 19, 15, 10, 6, 2][i]),
    expires_at: at([22.5, 19, 15, 10, 6, 2][i] - 24),
  }));
  return {
    profile: {
      id: "demo",
      name: "Kunle Oshodi",
      username: "kunle",
      x_handle: "kunlethedev",
      timezone: "Africa/Lagos",
      notifications: true,
    },
    queue,
    history: queue
      .slice(4)
      .map((p, i) => ({ ...p, id: `done-${i}`, completed_at: at(1 + i) })),
    posts: [],
    mutuals: people.map((p, i) => ({
      id: `mutual-${i}`,
      user_id: `person-${i}`,
      name: p[0],
      handle: p[1],
      status: "accepted",
    })),
    server_now: new Date(now).toISOString(),
    access: { state: "trialing", allowed: true, ends_at: at(-120) },
    billing: { status: "trialing" },
    notices: [
      {
        id: "welcome",
        title: "Welcome to your sample workspace. Explore at your own pace.",
        created_at: at(0),
      },
    ],
  };
}
