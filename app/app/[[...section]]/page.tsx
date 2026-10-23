import { WorkspaceScreen } from "@/components/workspace-pages";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const p = await params;
  const page = p.section?.join("/") || "queue";
  if (
    ![
      "queue",
      "mutuals",
      "posts",
      "history",
      "subscription",
      "settings",
      "notifications",
      "admin",
      "tracking",
    ].includes(page)
  )
    notFound();
  return <WorkspaceScreen section={page} />;
}
