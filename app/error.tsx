"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="page-error">
      <h1>Something didn’t load.</h1>
      <p>Your last saved changes are safe. Give it another try.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
