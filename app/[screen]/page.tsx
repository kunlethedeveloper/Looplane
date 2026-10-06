import { notFound, redirect } from "next/navigation";
import { AuthScreen, Onboarding } from "@/components/auth-screens";
import { LegalPage } from "@/components/legal-page";
export default async function Page({
  params,
}: {
  params: Promise<{ screen: string }>;
}) {
  const { screen } = await params;
  if (screen === "verify-phone") redirect("/app");
  if (
    [
      "signup",
      "login",
      "verify-email",
      "forgot-password",
      "reset-password",
    ].includes(screen)
  )
    return <AuthScreen mode={screen} />;
  if (screen === "onboarding") return <Onboarding />;
  if (["privacy", "terms", "help"].includes(screen))
    return <LegalPage type={screen} />;
  notFound();
}
