"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LoaderCircle,
  ShieldCheck,
  Users,
  ListChecks,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type ClientConfig } from "@/components/workspace-provider";
import { Captcha } from "./captcha";
const titles: Record<string, [string, string]> = {
  signup: [
    "Find your daily rhythm.",
    "Create an account and start your seven-day free trial.",
  ],
  login: ["Welcome back.", "Your circle is right where you left it."],
  "verify-email": [
    "Check your inbox.",
    "Verify your email to start your seven-day trial.",
  ],
  "forgot-password": [
    "Let’s get you back in.",
    "We’ll send a secure link to reset your password.",
  ],
  "reset-password": [
    "A fresh start.",
    "Choose a strong password you haven’t used elsewhere.",
  ],
};
export function AuthScreen({ mode }: { mode: string }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [configured, setConfigured] = useState<boolean | null>(null),
    [siteKey, setSiteKey] = useState(""),
    [captchaToken, setCaptchaToken] = useState(""),
    [captchaReset, setCaptchaReset] = useState(0);
  const attempted = useRef(false);
  useEffect(() => {
    api<ClientConfig>("config")
      .then((v) => {
        setConfigured(v.configured && (mode !== "signup" || v.signupsEnabled));
        setSiteKey(v.captchaSiteKey || "");
      })
      .catch(() => setConfigured(false));
    const q = new URLSearchParams(location.search);
    if (q.get("token_hash") && !attempted.current) {
      attempted.current = true;
      setBusy(true);
      api("auth/verify-email", {
        token_hash: q.get("token_hash"),
        type: mode === "reset-password" ? "recovery" : "email",
      })
        .then((v) => {
          history.replaceState({}, "", location.pathname);
          if (mode !== "reset-password") location.assign(v.redirect || "/app");
          else setMessage("Link verified. You can set your new password.");
        })
        .catch((e) => setError(e.message))
        .finally(() => setBusy(false));
    }
  }, [mode]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const endpoint =
        mode === "signup"
          ? "signup"
          : mode === "login"
            ? "login"
            : mode === "forgot-password"
              ? "forgot"
              : mode === "verify-email"
                ? "resend"
                : "reset";
      const v = await api(`auth/${endpoint}`, { ...values, captchaToken });
      if (v.redirect) {
        location.assign(v.redirect);
        return;
      }
      setMessage(
        mode === "forgot-password"
          ? "If an account exists for this email, a reset link is on its way."
          : "If this email needs verification, a fresh link is on its way.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setCaptchaReset((n) => n + 1);
    }
  }
  const [title, subtitle] = titles[mode];
  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <Brand dark />
        <div>
          <h2>
            A little less scrolling.
            <br />
            <span>A lot more connection.</span>
          </h2>
          <p>
            Your creator circle deserves more than a fleeting spot in a busy
            timeline.
          </p>
          <div className="flex gap-3 mt-9">
            {["AO", "TA", "ZB", "JE"].map((x, i) => (
              <span key={x} className={`avatar tone-${i}`}>
                {x}
              </span>
            ))}
          </div>
        </div>
        <span className="aside-note">Your people. Your pace. Your loop.</span>
      </aside>
      <main className="auth-main">
        <div className="auth-form">
          <div className="md:hidden">
            <Brand />
          </div>
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {configured === false && (
            <div className="info-box mb-6">
              <ShieldCheck size={18} />
              <div>
                Live accounts aren’t open yet.{" "}
                <Link className="underline" href="/app?demo=1">
                  Explore the sample workspace
                </Link>{" "}
                while we finish connecting account services.
              </div>
            </div>
          )}
          {error && (
            <p className="form-error mb-5" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="info-box mb-5" role="status">
              <Check size={18} />
              {message}
            </p>
          )}
          <form className="form-stack" onSubmit={submit}>
            {mode === "signup" && (
              <>
                <div className="field">
                  <label htmlFor="auth-name">Full name</label>
                  <Input
                    id="auth-name"
                    name="name"
                    placeholder="Your full name"
                    autoComplete="name"
                    required
                    maxLength={80}
                  />
                </div>
                <div className="field">
                  <label htmlFor="auth-username">Username</label>
                  <Input
                    id="auth-username"
                    name="username"
                    placeholder="yourname"
                    autoComplete="username"
                    required
                    minLength={3}
                    maxLength={25}
                    pattern="[a-zA-Z0-9_]+"
                  />
                </div>
              </>
            )}
            {["signup", "login", "forgot-password", "verify-email"].includes(
              mode,
            ) && (
              <div className="field">
                <label htmlFor="auth-email">Email address</label>
                <Input
                  id="auth-email"
                  name="email"
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
              </div>
            )}
            {["signup", "login", "reset-password"].includes(mode) && (
              <div className="field">
                <label htmlFor="auth-password">
                  {mode === "reset-password" ? "New password" : "Password"}
                </label>
                <Input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  placeholder={
                    mode === "login"
                      ? "Your password"
                      : "At least 12 characters"
                  }
                  required
                  minLength={mode === "login" ? 1 : 12}
                  maxLength={128}
                />
                {mode === "login" && (
                  <Link
                    className="text-right text-xs text-blue-600"
                    href="/forgot-password"
                  >
                    Forgot password?
                  </Link>
                )}
              </div>
            )}
            {siteKey &&
              ["signup", "login", "forgot-password", "verify-email"].includes(
                mode,
              ) && (
                <Captcha
                  siteKey={siteKey}
                  onToken={setCaptchaToken}
                  resetKey={captchaReset}
                />
              )}{" "}
            <Button
              type="submit"
              disabled={
                busy ||
                configured === false ||
                (!!siteKey &&
                  [
                    "signup",
                    "login",
                    "forgot-password",
                    "verify-email",
                  ].includes(mode) &&
                  !captchaToken)
              }
            >
              {busy ? <LoaderCircle className="animate-spin" /> : null}
              {
                {
                  signup: "Create your account",
                  login: "Log in",
                  "forgot-password": "Send reset link",
                  "reset-password": "Save new password",
                  "verify-email": "Resend verification email",
                }[mode]
              }
              <ArrowRight />
            </Button>
            {mode === "signup" && (
              <p className="text-xs text-slate-500 leading-relaxed">
                By creating an account, you agree to our{" "}
                <Link href="/terms" className="underline">
                  Terms
                </Link>{" "}
                and acknowledge our{" "}
                <Link href="/privacy" className="underline">
                  Privacy notice
                </Link>
                .
              </p>
            )}
          </form>
          {mode === "signup" ? (
            <p className="auth-switch">
              Already in the loop? <Link href="/login">Log in</Link>
            </p>
          ) : (
            <p className="auth-switch">
              {mode === "login" ? (
                <>
                  New here? <Link href="/signup">Create an account</Link>
                </>
              ) : (
                <Link href="/login">Back to login</Link>
              )}
            </p>
          )}
          <Link className="auth-back" href="/">
            <ArrowLeft size={13} />
            Back to Looplane
          </Link>
        </div>
      </main>
    </div>
  );
}
export function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0),
    [handle, setHandle] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const steps = [
    {
      title: "Welcome to your loop.",
      text: "Keep up with your X mutuals, without losing your place. A few small steps, and you’re ready.",
    },
    {
      title: "Where can your circle find you?",
      text: "Add your X username so people you know can recognize you. This is a self-reported handle.",
    },
    {
      title: "Connection starts with consent.",
      text: "Add mutuals after setup. They accept your request before new posts appear in either queue. You can start with one person.",
    },
    {
      title: "One post at a time.",
      text: "Open a post on X. Interact if you want to. Come back and mark your private queue done, or skip it. Posts leave the queue 24 hours after submission.",
    },
    {
      title: "You’re ready to find your rhythm.",
      text: "Your seven-day trial starts automatically when you verify your email. No card, no automatic charge. Add mutuals and share posts without daily plan limits.",
    },
  ];
  async function next() {
    setBusy(true);
    setError("");
    try {
      if (step === 1)
        await api("command", { op: "profile", payload: { x_handle: handle } });
      if (step === 4) {
        await api("command", { op: "profile", payload: { onboarded: true } });
        router.push("/app");
        return;
      }
      setStep((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const S = [ShieldCheck, Users, Users, ListChecks, Check][step];
  return (
    <main className="min-h-screen py-6">
      <div className="onboarding-card">
        <Brand />
        <div className="onboarding-steps">
          {steps.map((_, i) => (
            <span key={i} className={i <= step ? "active" : ""} />
          ))}
        </div>
        <span className="empty-icon !ml-0 !mt-9">
          <S />
        </span>
        <h1>{steps[step].title}</h1>
        <p>{steps[step].text}</p>
        {error && (
          <p className="form-error !mb-5" role="alert">
            {error}
          </p>
        )}
        {step === 1 && (
          <div className="field mb-6">
            <label htmlFor="onboard-handle">X username</label>
            <Input
              id="onboard-handle"
              placeholder="@yourname"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              maxLength={16}
            />
          </div>
        )}
        <Button
          className="w-full"
          disabled={busy || (step === 1 && !handle)}
          onClick={() => void next()}
        >
          {busy ? <LoaderCircle className="animate-spin" /> : null}
          {step === 4 ? "Go to dashboard" : "Continue"}
          <ArrowRight />
        </Button>
        {step > 0 && (
          <Button
            variant="ghost"
            className="w-full mt-3"
            disabled={busy}
            onClick={() => setStep((n) => n - 1)}
          >
            Back
          </Button>
        )}
        {step === 4 && (
          <p className="text-xs text-center mt-4">
            Already used your trial?{" "}
            <Link className="text-blue-600" href="/app/subscription">
              Subscribe instead
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
