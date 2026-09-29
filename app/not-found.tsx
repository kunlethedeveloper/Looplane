import Link from "next/link";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
export default function NotFound() {
  return (
    <main className="legal-page text-center">
      <Brand />
      <h1>A little out of the loop.</h1>
      <p>We couldn’t find that page. Let’s get you back to your workspace.</p>
      <Button asChild>
        <Link href="/app">Back to your queue</Link>
      </Button>
    </main>
  );
}
