"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link2, Users, ArrowUpRight, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "@/components/workspace-provider";
import { rollingAllowance, dateLabel } from "@/lib/domain";
export function AddDialog({
  type,
  close,
}: {
  type: "post" | "mutual" | null;
  close: () => void;
}) {
  const { data, command, busy, demo, now } = useWorkspace();
  const [error, setError] = useState("");
  const post = type === "post",
    quota = data ? rollingAllowance(data.posts, now) : { used: 0, next: null };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setError("");
    try {
      await command(post ? "add_post" : "add_mutual", values);
      toast.success(
        post
          ? "Post added to your circle."
          : demo
            ? "Sample request added. No one was contacted."
            : "Connection request sent.",
      );
      close();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!type) return null;
  return (
    <Dialog
      open={!!type}
      onOpenChange={(v) => {
        if (!v) {
          setError("");
          close();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <span className="empty-icon !m-0 !mb-3">
            {post ? <Link2 /> : <Users />}
          </span>
          <DialogTitle>
            {post ? "Add your latest post" : "Bring someone into the loop"}
          </DialogTitle>
          <DialogDescription>
            {post
              ? "Share a link with your connected mutuals. It stays in their queue for 24 hours."
              : "Enter the X handle of a creator already on Looplane. They choose whether to accept."}
          </DialogDescription>
        </DialogHeader>
        <form key={type} className="form-stack mt-3" onSubmit={submit}>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="field">
            <label htmlFor="add-link">
              {post ? "X post link" : "X username"}
            </label>
            <Input
              id="add-link"
              name={post ? "url" : "handle"}
              required
              maxLength={post ? 500 : 16}
              placeholder={
                post
                  ? `https://x.com/${data?.profile.x_handle || "username"}/status/…`
                  : "@creatorname"
              }
              autoFocus
              autoComplete="off"
            />
            {post && (
              <small>
                Use a post from @{data?.profile.x_handle}. Only direct X or
                Twitter post links are supported.
              </small>
            )}
          </div>
          {post && (
            <div className="field">
              <label htmlFor="post-note">
                A little context <span className="muted">(optional)</span>
              </label>
              <Textarea
                id="post-note"
                name="note"
                maxLength={280}
                rows={3}
                placeholder="What’s this post about?"
              />
              <small>
                Your note appears in the queue. We don’t fetch or scrape X post
                text.
              </small>
            </div>
          )}
          {post && (
            <p className="quota-note !mb-0">
              <b>{quota.used} / 2</b> posts in the last 24 hours.
              {quota.next && (
                <>
                  {" "}
                  Next slot: {dateLabel(quota.next, data?.profile.timezone)}.
                </>
              )}
            </p>
          )}
          <Button
            type="submit"
            disabled={busy || (post && quota.used >= 2)}
            className="w-full"
          >
            {busy ? <LoaderCircle className="animate-spin" /> : null}
            {post ? "Add post" : "Send connection request"}
            <ArrowUpRight />
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function ConfirmAction({
  label,
  title,
  description,
  action,
  children,
}: {
  label: string;
  title: string;
  description: string;
  action: () => Promise<void>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label}>
          {children || label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            variant="destructive"
            onClick={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await action();
                setOpen(false);
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Please wait…" : label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
