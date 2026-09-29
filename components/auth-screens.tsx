"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Phone,
  LoaderCircle,
  ShieldCheck,
  Users,
  ListChecks,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import {
  api,
  type ClientConfig,
  type AccountDetails,
} from "@/components/workspace-provider";
import { normalizePhone } from "@/lib/domain";
import { Captcha } from "./captcha";
const titles: Record<string, [string, string]> = {
  signup: [
    "Find your daily rhythm.",
    "Create an account and start your seven-day free trial.",
  ],
  login: ["Welcome back.", "Your circle is right where you left it."],
  "verify-email": [
    "Check your inbox.",
    "Verify your email to take the next step.",
  ],
  "verify-phone": [
    "One quick verification.",
    "Your phone stays private. One free trial per verified number.",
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
    [phone, setPhone] = useState(""),
    [otp, setOtp] = useState(""),
    [sent, setSent] = useState(false),
    [cooldown, setCooldown] = useState(0),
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
    if (mode === "verify-phone")
      api<AccountDetails>("account")
        .then((v) => setPhone(v.phone || ""))
        .catch(() => {});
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
          if (mode !== "reset-password")
            location.assign(v.redirect || "/verify-phone");
          else setMessage("Link verified. You can set your new password.");
        })
        .catch((e) => setError(e.message))
        .finally(() => setBusy(false));
    }
  }, [mode]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  async function sendPhone() {
    setError("");
    setBusy(true);
    try {
      const p = normalizePhone(phone);
      setPhone(p);
      await api("auth/phone/send", { phone: p });
      setSent(true);
      setCooldown(60);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setCaptchaReset((n) => n + 1);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (mode === "verify-phone") {
        const v = await api("auth/phone/verify", { phone, token: otp });
        if (v.redirect) location.assign(v.redirect);
        return;
      }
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
        if (v.redirect) location.assign(v.redirect);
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
            {mode === "signup" && (
              <div className="field">
                <label htmlFor="auth-phone">Phone number</label>
                <Input
                  id="auth-phone"
                  name="phone"
                  type="tel"
                  placeholder="+234 801 234 5678"
                  autoComplete="tel"
                  required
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
            {mode === "verify-phone" && (
              <>
                <div className="field">
                  <label htmlFor="verify-number">Phone number</label>
                  <Input
                    id="verify-number"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    type="tel"
                    autoComplete="tel"
                    placeholder="+234 801 234 5678"
                    disabled={sent}
                  />
                </div>
                {sent ? (
                  <>
                    <div className="field">
                      <label htmlFor="phone-otp">
                        Six-digit verification code
                      </label>
                      <InputOTP
                        id="phone-otp"
                        maxLength={6}
                        value={otp}
                        onChange={setOtp}
                        autoComplete="one-time-code"
                        pattern="^[0-9]*$"
                      >
                        <InputOTPGroup>
                          {Array.from({ length: 6 }, (_, i) => (
                            <InputOTPSlot
                              className="h-12 w-11 text-lg"
                              key={i}
                              index={i}
                            />
                          ))}
                        </InputOTPGroup>
                      </InputOTP>
                    </div>
                    <Button
                      variant="ghost"
                      type="button"
                      disabled={busy || cooldown > 0}
                      onClick={() => void sendPhone()}
                    >
                      {cooldown ? `Resend in ${cooldown}s` : "Resend code"}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void sendPhone()}
                    disabled={busy || configured === false}
                  >
                    <Phone />
                    {busy ? "Sending…" : "Send verification code"}
                  </Button>
                )}
              </>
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
            {(mode !== "verify-phone" || sent) && (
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
                    !captchaToken) ||
                  (mode === "verify-phone" && otp.length !== 6)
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
                    "verify-phone": "Verify and continue",
                  }[mode]
                }
                <ArrowRight />
              </Button>
            )}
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
      title: "Seven days to find your rhythm.",
      text: "Your trial starts now—not when you signed up. No card, no automatic charge. One trial per verified phone number.",
    },
  ];
  async function next() {
    setBusy(true);
    setError("");
    try {
      if (step === 1)
        await api("command", { op: "profile", payload: { x_handle: handle } });
      if (step === 4) {
        await api("command", { op: "trial", payload: {} });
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
          {step === 4 ? "Activate my 7-day trial" : "Continue"}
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
