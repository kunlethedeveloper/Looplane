"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ListChecks,
  Users,
  Link2,
  History,
  Settings,
  Bell,
  Plus,
  ChevronRight,
  ArrowUpRight,
  HelpCircle,
  FlaskConical,
  ShieldCheck,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { useWorkspace } from "@/components/workspace-provider";
import { QueueTools } from "./queue-tools";
import { initials } from "@/lib/domain";
import { AddDialog } from "@/components/workspace-dialogs";
export const nav = [
  { href: "/app", label: "My queue", short: "Queue", icon: ListChecks },
  { href: "/app/mutuals", label: "Mutuals", short: "Mutuals", icon: Users },
  { href: "/app/posts", label: "My posts", short: "Posts", icon: Link2 },
  { href: "/app/history", label: "History", short: "History", icon: History },
  {
    href: "/app/settings",
    label: "Settings",
    short: "Settings",
    icon: Settings,
  },
];
export function AppShell({ children }: { children: React.ReactNode }) {
  const { data, demo, loading, error, refresh } = useWorkspace(),
    path = usePathname(),
    [dialog, setDialog] = useState<"post" | "mutual" | null>(null);
  const href = (s: string) => s + (demo ? "?demo=1" : "");
  const menu = nav.map((n) =>
    n.href === "/app/mutuals" && data?.tracking?.enrolled
      ? {
          ...n,
          href: "/app/tracking",
          label: "Tracked accounts",
          short: "Tracking",
        }
      : n,
  );
  const active = (s: string) => path === s;
  const title =
    menu.find((n) => active(n.href))?.label ||
    {
      subscription: "Free beta access",
      notifications: "Notifications",
      admin: "Administration",
      tracking: "Tracked accounts",
    }[path.split("/").pop() || ""] ||
    "Workspace";
  return (
    <SidebarProvider
      style={{ "--sidebar-width": "230px" } as React.CSSProperties}
    >
      <Sidebar className="app-sidebar" collapsible="offcanvas">
        <SidebarHeader>
          <Brand />
        </SidebarHeader>
        <SidebarContent>
          <div className="sidebar-caption">YOUR WORKSPACE</div>
          <SidebarMenu>
            {menu.slice(0, 4).map((n) => (
              <SidebarMenuItem key={n.href}>
                <SidebarMenuButton asChild isActive={active(n.href)}>
                  <Link href={href(n.href)}>
                    <n.icon />
                    <span>{n.label}</span>
                    {n.href === "/app" && data && !data.tracking?.enrolled && (
                      <span className="ml-auto text-xs">
                        {
                          data.queue.filter(
                            (p) => !p.completed_at && !p.skipped_at,
                          ).length
                        }
                      </span>
                    )}
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
          <div className="sidebar-caption mt-8">ACCOUNT</div>
          <SidebarMenu>
            {menu.slice(4).map((n) => (
              <SidebarMenuItem key={n.href}>
                <SidebarMenuButton asChild isActive={active(n.href)}>
                  <Link href={href(n.href)}>
                    <n.icon />
                    <span>{n.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
            {data?.profile.role === "admin" && (
              <SidebarMenuItem>
                <SidebarMenuButton asChild>
                  <Link href="/app/admin">
                    <ShieldCheck />
                    Administration
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </SidebarContent>
        <SidebarFooter>
          {data?.access.allowed && (
            <div className="sidebar-upgrade">
              <b>You’re in the free beta.</b>
              <p>Keep up with your circle. Help shape what comes next.</p>
              <a
                href="https://x.com/trylooplane"
                target="_blank"
                rel="noopener noreferrer"
              >
                Share feedback <ArrowUpRight size={14} />
              </a>
            </div>
          )}
          <Link
            href="/help"
            className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500"
          >
            <HelpCircle size={16} /> A little help
          </Link>
          <div className="sidebar-user">
            <span className="avatar">
              {initials(data?.profile.name || "You")}
            </span>
            <div>
              <b>{data?.profile.name || "Your workspace"}</b>
              <small>{demo ? "Sample workspace" : "Free beta account"}</small>
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>
      <div className="app-main">
        <header className="app-topbar">
          <div className="breadcrumbs">
            <span>Workspace</span>
            <ChevronRight size={12} />
            <b>{title}</b>
          </div>
          <div className="top-actions">
            <Link
              className="icon-button"
              href={href("/app/notifications")}
              aria-label="Notifications"
            >
              <Bell size={19} />
              {!!data?.notices.length && <span className="notification-dot" />}
            </Link>
            <span
              className="avatar"
              style={{ width: 32, height: 32, fontSize: 10 }}
            >
              {initials(data?.profile.name || "You")}
            </span>
            {data?.tracking?.enrolled ? (
              <Button asChild>
                <Link href="/app/tracking">
                  <Plus />
                  Track account
                </Link>
              </Button>
            ) : (
              <Button
                onClick={() => setDialog("post")}
                disabled={!data || !data.access.allowed}
              >
                <Plus />
                Add post
              </Button>
            )}
          </div>
        </header>
        {demo && (
          <div className="demo-banner">
            <FlaskConical size={12} />
            <span>Sample workspace · changes reset on refresh</span>
            <Link href="/signup">
              Create your own <ArrowUpRight className="inline" size={12} />
            </Link>
          </div>
        )}
        {loading ? (
          <div className="skeleton-layout">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        ) : error ? (
          <div className="page-error">
            <h1>Let’s try that again.</h1>
            <p>{error}</p>
            <Button onClick={() => void refresh()}>Reload workspace</Button>
            <Link className="block mt-5 text-sm text-blue-600" href="/login">
              Log in again
            </Link>
          </div>
        ) : data ? (
          <main className="workspace-content" id="main-content">
            {children}
          </main>
        ) : null}
        <nav className="mobile-nav" aria-label="Workspace navigation">
          {menu.map((n) => (
            <Link
              className={active(n.href) ? "active" : ""}
              key={n.href}
              href={href(n.href)}
            >
              <n.icon />
              <span>{n.short}</span>
            </Link>
          ))}
        </nav>
      </div>
      <QueueTools startAddPost={() => setDialog("post")} />
      <AddDialog type={dialog} close={() => setDialog(null)} />
    </SidebarProvider>
  );
}
