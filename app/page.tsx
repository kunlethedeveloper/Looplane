import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronDown,
  Clock3,
  History,
  Link2,
  ListChecks,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Brand } from "@/components/brand";

const questions = [
  [
    "How does Looplane get my mutuals’ posts?",
    "In the shared-post queue, you connect with mutuals who also use Looplane. Once they accept your request, the X post links they submit appear in your queue. You can share your own links with them, too.",
  ],
  [
    "Does Looplane like, reply, or repost for me?",
    "No. Open a post on X and choose how you want to interact. When you return, mark it as engaged to update your own queue. Looplane never performs engagement actions on your behalf.",
  ],
  [
    "Can other people see my completion history?",
    "Your completion history is private. A checkmark records your own progress; it does not verify a like, reply, or repost on X.",
  ],
  [
    "What happens after 24 hours?",
    "A shared post leaves the active queue 24 hours after it is added to Looplane. Posts you already marked as engaged remain in your history.",
  ],
  [
    "Is there a payment or a trial countdown?",
    "No. Looplane is free during beta. Create an account, verify your email, and get started without a card or subscription. Fair-use rate limits apply. We’ll announce any future paid options in advance, and you would need to choose them before being charged.",
  ],
];

export default function Landing() {
  return (
    <div className="ll-page">
      <style>{landingStyles}</style>
      <a className="ll-skip" href="#main-content">
        Skip to content
      </a>
      <header className="ll-header">
        <div className="ll-container ll-nav">
          <Brand />
          <nav className="ll-nav-links" aria-label="Main navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#features">Why Looplane</a>
            <a href="#free-beta">Free beta</a>
          </nav>
          <div className="ll-nav-actions">
            <Link href="/login" className="ll-login">
              Log in
            </Link>
            <Link href="/signup" className="ll-button ll-button-small">
              Get started <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className="ll-hero ll-container" aria-labelledby="hero-title">
          <a href="#free-beta" className="ll-beta-pill">
            <span className="ll-dot" /> Free during beta
            <span className="ll-pill-divider" /> Built for creators{" "}
            <ArrowRight size={14} aria-hidden="true" />
          </a>
          <h1 id="hero-title">
            Your mutuals’ posts.
            <br />
            <span>Finally, organized.</span>
          </h1>
          <p className="ll-hero-copy">
            Give your circle on X a place of its own. Catch up on shared posts,
            track what you’ve engaged with, and pick up right where you left
            off.
          </p>
          <div className="ll-hero-actions">
            <Link href="/signup" className="ll-button">
              Join the free beta <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
            <Link href="/app?demo=1" className="ll-button ll-button-secondary">
              Explore the demo <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <p className="ll-hero-note">
            <Check size={15} aria-hidden="true" /> No card needed <span>·</span>{" "}
            No trial countdown
          </p>

          <figure className="ll-showcase">
            <div className="ll-showcase-top">
              <span>
                <span className="ll-dot" /> A little structure. More connection.
              </span>
              <span className="ll-showcase-label">EXAMPLE WORKSPACE</span>
            </div>
            <Link
              href="/app?demo=1"
              className="ll-preview-link"
              aria-label="Explore the interactive Looplane demo. The workspace shown here uses example content."
            >
              <div className="ll-product" aria-hidden="true">
                <aside className="ll-sidebar">
                  <span className="ll-preview-brand">
                    Looplane<span>.</span>
                  </span>
                  <span className="ll-sidebar-label">YOUR WORKSPACE</span>
                  <span className="ll-sidebar-item ll-sidebar-active">
                    <ListChecks size={16} /> My queue <b>8</b>
                  </span>
                  <span className="ll-sidebar-item">
                    <Users size={16} /> Mutuals
                  </span>
                  <span className="ll-sidebar-item">
                    <Link2 size={16} /> My posts
                  </span>
                  <span className="ll-sidebar-item">
                    <History size={16} /> History
                  </span>
                  <div className="ll-sidebar-note">
                    <ShieldCheck size={18} />
                    <p>
                      Your circle.
                      <br />
                      Your own pace.
                    </p>
                  </div>
                  <span className="ll-preview-user">
                    <span className="ll-avatar ll-avatar-blue">YO</span>
                    <span>
                      You<span>Free beta</span>
                    </span>
                  </span>
                </aside>
                <div className="ll-workspace">
                  <div className="ll-workspace-top">
                    <span>Your daily catch-up</span>
                    <span className="ll-preview-add">
                      <Plus size={13} /> Add X post
                    </span>
                  </div>
                  <div className="ll-workspace-heading">
                    <div>
                      <h2>A good day to reconnect.</h2>
                      <p>Your circle has been sharing. Let’s catch up.</p>
                    </div>
                    <span className="ll-today">YOUR QUEUE</span>
                  </div>
                  <div className="ll-metrics">
                    <div>
                      <span>In your queue</span>
                      <strong>
                        8 <small>posts</small>
                      </strong>
                    </div>
                    <div>
                      <span>Completed today</span>
                      <strong>
                        4 <CheckCheck size={19} />
                      </strong>
                    </div>
                    <div>
                      <span>Expiring soon</span>
                      <strong>
                        2 <small>posts</small>
                      </strong>
                    </div>
                  </div>
                  <div className="ll-queue-layout">
                    <div className="ll-focus-post">
                      <div className="ll-card-heading">
                        <span>
                          <span className="ll-dot" /> UP FIRST
                        </span>
                        <span>
                          <Clock3 size={12} /> 1h 42m left
                        </span>
                      </div>
                      <div className="ll-post-content">
                        <div className="ll-person">
                          <span className="ll-avatar ll-avatar-lilac">AO</span>
                          <div>
                            <b>Amaka Okafor</b>
                            <span>@amaka_design</span>
                          </div>
                          <span className="ll-post-time">22h ago</span>
                        </div>
                        <p>
                          Small progress is still progress.
                          <br />
                          <br />
                          Finally shipped the project I kept putting off. Here’s
                          your reminder to put your work out there.
                        </p>
                        <div className="ll-post-tags">
                          <span>From your circle</span>
                          <span>Shared on X</span>
                        </div>
                      </div>
                      <div className="ll-post-actions">
                        <span className="ll-mock-outline">
                          Open on X <ArrowUpRight size={14} />
                        </span>
                        <span className="ll-mock-primary">
                          <Check size={14} /> Mark as Engaged
                        </span>
                      </div>
                    </div>
                    <div className="ll-next-posts">
                      <div className="ll-next-heading">
                        Up next <span>Closest to expiry first</span>
                      </div>
                      {[
                        [
                          "TB",
                          "Tunde Builds",
                          "@tunde_builds",
                          "A few things I learned building in public this week.",
                          "3h 20m left",
                        ],
                        [
                          "AN",
                          "Ada Nwosu",
                          "@ada_writes",
                          "Your first draft doesn’t need to be your final answer.",
                          "6h 10m left",
                        ],
                      ].map(([initials, name, handle, text, time]) => (
                        <div className="ll-next-card" key={handle}>
                          <div className="ll-person">
                            <span className="ll-avatar ll-avatar-blue">
                              {initials}
                            </span>
                            <div>
                              <b>{name}</b>
                              <span>{handle}</span>
                            </div>
                          </div>
                          <p>{text}</p>
                          <span className="ll-next-time">
                            <Clock3 size={11} /> {time}
                          </span>
                        </div>
                      ))}
                      <div className="ll-preview-progress">
                        <span>
                          Making room for your people.<b>4 / 12</b>
                        </span>
                        <div>
                          <span />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="ll-workspace-bottom">
                    <ShieldCheck size={13} /> Your progress is private. Every
                    interaction happens on X.
                  </div>
                </div>
              </div>
            </Link>
            <figcaption>
              <span>Example content. A preview of a calmer catch-up.</span>
              <Link href="/app?demo=1">
                Try it yourself <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </figcaption>
          </figure>
        </section>

        <section
          className="ll-audience ll-container"
          aria-label="Who Looplane is for"
        >
          <p>For the people building something on X.</p>
          <div>
            <span>Creators</span>
            <span>Builders</span>
            <span>Writers</span>
            <span>Entrepreneurs</span>
            <span>Communities</span>
          </div>
        </section>

        <section
          id="how-it-works"
          className="ll-section ll-container"
          aria-labelledby="how-title"
        >
          <div className="ll-section-heading">
            <span className="ll-eyebrow">A SIMPLER DAILY ROUTINE</span>
            <h2 id="how-title">
              Less keeping tabs.
              <br />
              More keeping up.
            </h2>
            <p>One place for your circle. One clear next step.</p>
          </div>
          <div className="ll-steps">
            <article>
              <div className="ll-step-heading">
                <span className="ll-icon">
                  <Users size={22} aria-hidden="true" />
                </span>
                <span>01</span>
              </div>
              <div
                className="ll-step-visual ll-people-visual"
                aria-hidden="true"
              >
                <span className="ll-avatar ll-avatar-lilac">AO</span>
                <span className="ll-avatar ll-avatar-blue">TB</span>
                <span className="ll-avatar ll-avatar-green">AN</span>
                <span className="ll-connection">
                  <Check size={13} /> Connected
                </span>
              </div>
              <h3>Bring your circle together.</h3>
              <p>
                Find your mutuals on Looplane and connect by request. Build a
                circle of people you want to keep up with.
              </p>
            </article>
            <article>
              <div className="ll-step-heading">
                <span className="ll-icon">
                  <Link2 size={22} aria-hidden="true" />
                </span>
                <span>02</span>
              </div>
              <div className="ll-step-visual" aria-hidden="true">
                <div className="ll-link-visual">
                  <Link2 size={16} />
                  <span>x.com/you/status/…</span>
                  <span className="ll-link-check">
                    <Check size={14} />
                  </span>
                </div>
              </div>
              <h3>Share what you’re posting.</h3>
              <p>
                Paste your X post link. Your connected mutuals can find it in
                their queue, and you can find theirs in yours.
              </p>
            </article>
            <article>
              <div className="ll-step-heading">
                <span className="ll-icon">
                  <ListChecks size={22} aria-hidden="true" />
                </span>
                <span>03</span>
              </div>
              <div className="ll-step-visual" aria-hidden="true">
                <span className="ll-visual-action">
                  Open on X <ArrowUpRight size={14} />
                </span>
                <ArrowRight size={16} />
                <span className="ll-connection">
                  <Check size={13} /> Engaged
                </span>
              </div>
              <h3>Catch up, one post at a time.</h3>
              <p>
                Open a post on X. Engage in your own way. Return to mark it
                done, then move on with a clear queue.
              </p>
            </article>
          </div>
        </section>

        <section
          id="features"
          className="ll-feature-section"
          aria-labelledby="features-title"
        >
          <div className="ll-container ll-features">
            <div className="ll-feature-intro">
              <span className="ll-eyebrow">MADE FOR YOUR EVERYDAY</span>
              <h2 id="features-title">
                A calmer way to
                <br />
                show up for your circle.
              </h2>
              <p>
                A busy timeline makes it hard to know where you left off.
                Looplane gives your shared posts a little structure, so you can
                focus on the people behind them.
              </p>
              <Link href="/app?demo=1" className="ll-text-link">
                Take a look inside <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
            <div className="ll-feature-list">
              {[
                {
                  icon: Clock3,
                  title: "Fresh posts. A clear priority.",
                  text: "A 24-hour queue puts posts closest to expiry first, so you know where to start.",
                },
                {
                  icon: CheckCheck,
                  title: "Pick up where you left off.",
                  text: "Mark posts as engaged and revisit your history. No more guessing what you’ve already seen.",
                },
                {
                  icon: ShieldCheck,
                  title: "Your progress stays yours.",
                  text: "Private completion tracking, with no public scores or pressure to engage.",
                },
              ].map(({ icon: Icon, title, text }) => (
                <article key={title}>
                  <span className="ll-icon">
                    <Icon size={21} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          id="free-beta"
          className="ll-section ll-container"
          aria-labelledby="beta-title"
        >
          <div className="ll-beta-section">
            <div className="ll-beta-copy">
              <span className="ll-eyebrow">YOUR CIRCLE HAS ROOM TO GROW</span>
              <h2 id="beta-title">
                Get into the loop.
                <br />
                Help shape what’s next.
              </h2>
              <p>
                We’re building Looplane with creators like you. Use it, make it
                part of your routine, and tell us what would make it better.
              </p>
              <a
                href="https://x.com/trylooplane"
                target="_blank"
                rel="noopener noreferrer"
              >
                Talk to us on X <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <div className="ll-beta-footnote">
                <ShieldCheck size={17} aria-hidden="true" /> You choose how you
                engage. Always.
              </div>
            </div>
            <div className="ll-free-card">
              <div className="ll-free-heading">
                <span>Looplane</span>
                <span className="ll-free-label">FREE BETA</span>
              </div>
              <div className="ll-price">
                Free<span>during beta</span>
              </div>
              <p>Everything you need to keep your circle organized.</p>
              <ul>
                {[
                  "Unlimited mutuals",
                  "Unlimited daily posts",
                  "Your personal 24-hour queue",
                  "Private completion tracking and history",
                  "A workspace for mobile and desktop",
                ].map((item) => (
                  <li key={item}>
                    <Check size={16} aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
              <Link href="/signup" className="ll-button">
                Create your free account{" "}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
              <small>
                No payment required. Fair-use rate limits apply. Future paid
                options will be announced in advance.
              </small>
            </div>
          </div>
        </section>

        <section
          id="faq"
          className="ll-faq ll-container"
          aria-labelledby="faq-title"
        >
          <div>
            <span className="ll-eyebrow">GOOD QUESTIONS</span>
            <h2 id="faq-title">
              A little clarity,
              <br />
              before you join.
            </h2>
            <p>
              Still curious?{" "}
              <Link href="/help">
                Visit our help page{" "}
                <ArrowUpRight size={14} aria-hidden="true" />
              </Link>
            </p>
          </div>
          <div className="ll-questions">
            {questions.map(([question, answer]) => (
              <details key={question}>
                <summary>
                  {question}
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section
          className="ll-closing ll-container"
          aria-labelledby="closing-title"
        >
          <span className="ll-closing-icon">
            <Link2 size={28} aria-hidden="true" />
          </span>
          <h2 id="closing-title">
            Good connections deserve
            <br />a place in your day.
          </h2>
          <p>Your people are posting. Get back in the loop.</p>
          <Link href="/signup" className="ll-button">
            Join the free beta <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <a href="#how-it-works" className="ll-closing-secondary">
            See how it works <ArrowDown size={14} aria-hidden="true" />
          </a>
        </section>
      </main>

      <footer className="ll-footer">
        <div className="ll-container">
          <div className="ll-footer-top">
            <div>
              <Brand />
              <p>Keep up. Stay connected.</p>
            </div>
            <nav aria-label="Footer navigation">
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
              <Link href="/help">Help</Link>
              <a
                href="https://x.com/trylooplane"
                target="_blank"
                rel="noopener noreferrer"
              >
                @trylooplane <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </nav>
          </div>
          <div className="ll-footer-bottom">
            <span>© {new Date().getUTCFullYear()} Looplane.</span>
            <span>Independent of X Corp.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

// All styles are scoped to this landing page.
const landingStyles = `
.ll-page { --ll-blue:#335cff; --ll-ink:#101b30; --ll-muted:#637086; --ll-line:#e5eaf2; color:var(--ll-ink); background:#fff; overflow-x:clip; color-scheme:light; }
.ll-page * { box-sizing:border-box; }
.ll-page h1,.ll-page h2,.ll-page h3,.ll-page p { margin:0; }
.ll-page h1,.ll-page h2,.ll-page h3 { text-wrap:balance; }
.ll-page a { text-decoration:none; }
.ll-page a:focus-visible,.ll-page summary:focus-visible { outline:3px solid #335cff; outline-offset:5px; border-radius:6px; }
.ll-container { width:min(1120px,calc(100% - 64px)); margin-inline:auto; }
.ll-skip { position:absolute; z-index:60; left:16px; top:-90px; padding:12px 18px; background:var(--ll-ink); color:#fff; border-radius:8px; }
.ll-skip:focus { top:12px; }
.ll-header { border-bottom:1px solid #edf0f6; background:#fff; }
.ll-nav { min-height:84px; display:flex; align-items:center; justify-content:space-between; gap:24px; }
.ll-nav-links { display:flex; gap:28px; font-size:14px; font-weight:500; color:#526078; }
.ll-nav-links a,.ll-login,.ll-footer nav a { transition:color 160ms; }
.ll-nav-links a:hover,.ll-login:hover,.ll-footer nav a:hover { color:var(--ll-blue); }
.ll-nav-actions { display:flex; align-items:center; gap:24px; }
.ll-login { font-size:14px; font-weight:550; color:var(--ll-ink); white-space:nowrap; }
.ll-button { display:inline-flex; align-items:center; justify-content:center; gap:12px; min-height:52px; padding:14px 23px; border:1px solid var(--ll-blue); border-radius:10px; background:var(--ll-blue); color:#fff; font-size:14px; font-weight:600; line-height:1.4; transition:background 160ms,transform 160ms,box-shadow 160ms; }
.ll-button svg { flex-shrink:0; }
.ll-button:hover { background:#284de6; transform:translateY(-2px); box-shadow:0 6px 16px #335cff1a; }
.ll-button-small { min-height:42px; padding:10px 16px; border-radius:8px; gap:7px; font-size:13px; }
.ll-button-secondary { background:#fff; color:var(--ll-ink); border-color:#dbe2ee; }
.ll-button-secondary:hover { background:#f7f9ff; box-shadow:none; }
.ll-hero { padding-top:66px; text-align:center; }
.ll-beta-pill { display:inline-flex; align-items:center; justify-content:center; gap:9px; border:1px solid #e0e6f3; background:#f9faff; border-radius:100px; padding:8px 13px; color:#4c5c76; font-size:12px; font-weight:550; }
.ll-dot { display:inline-block; flex-shrink:0; width:6px; height:6px; border-radius:50%; background:var(--ll-blue); }
.ll-pill-divider { width:1px; height:12px; margin-inline:2px; background:#d7deeb; }
.ll-hero h1 { font-size:clamp(44px,5.4vw,74px); font-weight:750; line-height:1.08; letter-spacing:-.058em; margin:24px auto 20px; }
.ll-hero h1>span { color:var(--ll-blue); }
.ll-hero-copy { max-width:590px; margin-inline:auto!important; color:var(--ll-muted); font-size:17px; line-height:1.8; }
.ll-hero-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:12px; margin:27px 0 15px; }
.ll-hero-note { display:flex; justify-content:center; align-items:center; flex-wrap:wrap; gap:8px; font-size:12px; color:#68758b; }
.ll-hero-note svg { color:#25755b; }
.ll-hero-note>span { margin-inline:3px; color:#8491a6; }
.ll-showcase { margin:48px 0 0; padding:18px 18px 0; background:#edf2ff; border:1px solid #dfe7fc; border-radius:20px; text-align:left; }
.ll-showcase-top { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:1px 5px 15px; font-size:12px; color:#50638a; }
.ll-showcase-top>span:first-child { display:flex; align-items:center; gap:8px; }
.ll-showcase-label { font-size:10px; letter-spacing:.1em; font-weight:650; }
.ll-preview-link { display:block; border-radius:12px; color:inherit; }
.ll-product { display:grid; grid-template-columns:170px minmax(0,1fr); overflow:hidden; background:#f8fafd; border:1px solid #dce3f0; border-radius:12px; box-shadow:0 16px 35px -25px #1e39684d; pointer-events:none; }
.ll-sidebar { display:flex; flex-direction:column; align-items:stretch; background:white; border-right:1px solid #e6ebf4; padding:24px 15px 16px; }
.ll-preview-brand { font-size:21px; font-weight:750; letter-spacing:-.9px; padding-inline:9px; }
.ll-preview-brand>span { color:var(--ll-blue); }
.ll-sidebar-label { font-size:9px; letter-spacing:.12em; font-weight:600; color:#78869c; padding:32px 10px 13px; }
.ll-sidebar-item { display:flex; align-items:center; gap:10px; border-radius:7px; padding:11px 10px; color:#64728a; font-size:11px; margin-bottom:3px; }
.ll-sidebar-item b { margin-left:auto; font-size:10px; }
.ll-sidebar-active { background:#edf2ff; color:var(--ll-blue); font-weight:600; }
.ll-sidebar-note { margin-top:auto; padding:36px 10px 25px; color:#6b7b93; }
.ll-sidebar-note svg { color:#637cb8; margin-bottom:10px; }
.ll-sidebar-note p { font-size:11px; line-height:1.7; }
.ll-preview-user { display:flex; align-items:center; gap:9px; border-top:1px solid #edf0f5; padding:15px 6px 0; font-size:11px; font-weight:600; }
.ll-preview-user>span:last-child>span { display:block; font-size:10px; color:#718097; font-weight:400; }
.ll-workspace { padding:19px 25px 16px; min-width:0; }
.ll-workspace-top { display:flex; align-items:center; justify-content:space-between; padding-bottom:21px; color:#6b7890; font-size:10px; }
.ll-preview-add { display:inline-flex; align-items:center; gap:5px; color:#fff; background:var(--ll-blue); padding:7px 10px; border-radius:6px; font-weight:550; }
.ll-workspace-heading { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.ll-page .ll-workspace-heading h2 { font-size:23px; font-weight:650; letter-spacing:-.7px; line-height:1.25; }
.ll-workspace-heading p { margin-top:6px; color:#718097; font-size:11px; }
.ll-today { font-size:8px; letter-spacing:.1em; color:#8290a6; }
.ll-metrics { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); margin:25px 0 22px; }
.ll-metrics>div { border-right:1px solid #e3e8f0; padding-left:21px; }
.ll-metrics>div:first-child { padding-left:0; }
.ll-metrics>div:last-child { border:0; }
.ll-metrics>div>span { color:#6d7b91; font-size:10px; }
.ll-metrics strong { display:flex; align-items:center; gap:7px; font-size:30px; font-weight:650; line-height:1.4; letter-spacing:-1px; }
.ll-metrics small { font-size:10px; font-weight:400; color:#7b889b; letter-spacing:0; align-self:flex-end; margin-bottom:7px; }
.ll-metrics strong svg { color:#288463; margin-left:2px; }
.ll-queue-layout { display:grid; grid-template-columns:minmax(0,1.45fr) minmax(0,1fr); gap:17px; align-items:start; }
.ll-focus-post { border:1px solid #dfe6f1; border-radius:10px; overflow:hidden; background:#fff; }
.ll-card-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:11px 17px; border-bottom:1px solid #e9edf5; background:#fcfdff; font-size:9px; }
.ll-card-heading>span { display:flex; align-items:center; gap:5px; }
.ll-card-heading>span:first-child { letter-spacing:.08em; font-weight:600; color:#65799a; }
.ll-card-heading>span:last-child { color:#986225; }
.ll-post-content { padding:19px 18px 17px; }
.ll-avatar { width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; border-radius:50%; font-size:10px; font-weight:650; }
.ll-avatar-lilac { color:#76579b; background:#eee6f8; }
.ll-avatar-blue { color:#4b69b7; background:#e7edff; }
.ll-avatar-green { color:#397d68; background:#e4f2eb; }
.ll-person { display:flex; align-items:center; gap:9px; }
.ll-person>div { min-width:0; }
.ll-person b { display:block; font-size:11px; font-weight:600; }
.ll-person>div>span { display:block; font-size:9px; color:#79869b; margin-top:1px; }
.ll-post-time { margin-left:auto; color:#7e8a9c; font-size:9px; white-space:nowrap; }
.ll-post-content>p { font-size:14px; line-height:1.7; margin:21px 0; color:#33445d; }
.ll-post-tags { display:flex; gap:6px; }
.ll-post-tags>span { background:#f4f6fa; color:#79869b; border-radius:4px; font-size:8px; padding:3px 6px; }
.ll-post-actions { display:flex; gap:8px; padding:13px 16px; border-top:1px solid #edf0f6; }
.ll-post-actions>span { display:flex; align-items:center; justify-content:center; gap:6px; font-size:10px; font-weight:550; border-radius:6px; padding:9px 11px; }
.ll-mock-outline { background:#fff; border:1px solid #dfe5ef; flex:1; }
.ll-mock-primary { color:#fff; background:var(--ll-blue); flex:1.2; }
.ll-next-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:11px; font-weight:600; margin:1px 0 11px; }
.ll-next-heading>span { font-size:8px; color:#7d8ba1; font-weight:400; }
.ll-next-card { border:1px solid #e3e9f2; border-radius:8px; background:#fff; padding:14px; margin-bottom:10px; }
.ll-next-card .ll-avatar { width:28px; height:28px; font-size:8px; }
.ll-next-card .ll-person b { font-size:10px; }
.ll-next-card .ll-person>div>span { font-size:8px; }
.ll-next-card>p { font-size:10px; line-height:1.7; margin:10px 0 8px; color:#64728a; }
.ll-next-time { display:flex; align-items:center; gap:4px; color:#7b88a0; font-size:8px; }
.ll-preview-progress { margin:14px 2px 0; font-size:8px; color:#78879e; }
.ll-preview-progress>span { display:flex; justify-content:space-between; gap:8px; }
.ll-preview-progress b { font-weight:500; }
.ll-preview-progress>div { height:4px; background:#e7ecf5; border-radius:10px; margin-top:7px; }
.ll-preview-progress>div>span { display:block; height:100%; width:33.333%; border-radius:inherit; background:#7c96f9; }
.ll-workspace-bottom { display:flex; align-items:center; justify-content:center; gap:6px; margin-top:17px; font-size:9px; color:#7b8aa1; }
.ll-showcase figcaption { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:14px 6px; font-size:11px; color:#667ba1; }
.ll-showcase figcaption a { display:flex; align-items:center; gap:7px; color:#375ab0; font-weight:600; white-space:nowrap; }
.ll-audience { text-align:center; padding-block:40px 43px; border-bottom:1px solid var(--ll-line); }
.ll-audience p { font-size:12px; color:#7c889a; margin-bottom:17px; }
.ll-audience>div { display:flex; flex-wrap:wrap; justify-content:center; column-gap:46px; row-gap:13px; color:#6b768a; font-size:17px; font-weight:600; letter-spacing:-.4px; }
.ll-section { padding-block:91px; scroll-margin-top:25px; }
.ll-section-heading { text-align:center; }
.ll-eyebrow { display:block; color:#526fa9; font-weight:650; font-size:10px; letter-spacing:.14em; margin-bottom:17px; }
.ll-page h2 { font-size:clamp(29px,3.1vw,43px); line-height:1.15; letter-spacing:-.045em; font-weight:650; }
.ll-section-heading>p { color:var(--ll-muted); font-size:15px; margin-top:18px; }
.ll-steps { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:34px; margin-top:46px; }
.ll-step-heading { display:flex; align-items:center; justify-content:space-between; }
.ll-icon { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; flex-shrink:0; border:1px solid #e0e7f6; border-radius:12px; background:#f7f9ff; color:var(--ll-blue); }
.ll-step-heading>span:last-child { font-size:12px; font-weight:500; color:#8a97ac; }
.ll-step-visual { display:flex; justify-content:center; align-items:center; gap:8px; min-height:94px; background:#f8faff; border:1px solid #edf0f7; border-radius:10px; margin:20px 0 23px; }
.ll-step-visual>.ll-avatar { border:3px solid #fff; width:39px; height:39px; margin-right:-17px; font-size:10px; }
.ll-people-visual>.ll-avatar:nth-child(3) { margin-right:6px; }
.ll-connection { display:inline-flex; align-items:center; gap:5px; padding:6px 9px; border-radius:6px; background:#eaf5ef; color:#317052; font-size:10px; font-weight:550; }
.ll-link-visual { display:flex; align-items:center; gap:9px; border:1px solid #dfe6f4; border-radius:7px; background:#fff; padding:11px 12px; font-size:11px; color:#7b87a0; }
.ll-link-visual>svg { color:#6882c4; }
.ll-link-check { display:grid; place-items:center; background:#edf2ff; color:var(--ll-blue); width:22px; height:22px; border-radius:4px; margin-left:8px; }
.ll-visual-action { display:flex; align-items:center; gap:5px; border:1px solid #dfe6f3; background:#fff; padding:7px 9px; border-radius:6px; font-size:10px; }
.ll-step-visual>svg { color:#8b9bb5; }
.ll-steps h3 { font-size:18px; letter-spacing:-.4px; margin-bottom:11px; font-weight:600; }
.ll-steps article>p { font-size:14px; line-height:1.85; color:var(--ll-muted); }
.ll-feature-section { background:#f8faff; border-block:1px solid #ecf0f8; scroll-margin-top:25px; }
.ll-features { display:grid; grid-template-columns:1fr 1fr; gap:100px; padding-block:77px; align-items:center; }
.ll-feature-intro>p { color:var(--ll-muted); font-size:15px; line-height:1.85; margin-top:22px; max-width:390px; }
.ll-text-link { display:inline-flex; align-items:center; gap:8px; color:var(--ll-blue); font-size:14px; font-weight:600; margin-top:27px; }
.ll-feature-list { display:grid; gap:27px; }
.ll-feature-list article { display:flex; gap:18px; align-items:flex-start; }
.ll-feature-list .ll-icon { background:#fff; }
.ll-feature-list h3 { font-size:16px; letter-spacing:-.3px; margin:1px 0 7px; }
.ll-feature-list p { font-size:13px; line-height:1.8; color:var(--ll-muted); }
.ll-beta-section { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,.85fr); gap:80px; padding:52px; border-radius:22px; background:#111e37; color:#fff; align-items:center; }
.ll-beta-section .ll-eyebrow { color:#a3b8ee; font-size:9px; }
.ll-beta-copy>p { color:#acb9d0; font-size:14px; line-height:1.9; margin:21px 0; max-width:360px; }
.ll-beta-copy>a { display:inline-flex; align-items:center; gap:7px; color:#d5e0ff; font-size:13px; font-weight:500; }
.ll-beta-footnote { display:flex; align-items:center; gap:8px; border-top:1px solid #2a3852; color:#a5b5d0; padding-top:25px; margin-top:42px; font-size:11px; }
.ll-free-card { background:white; color:var(--ll-ink); border-radius:14px; padding:28px; }
.ll-free-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:15px; font-weight:650; letter-spacing:-.3px; }
.ll-free-label { font-size:8px; letter-spacing:.09em; border:1px solid #dce5ff; background:#f0f4ff; color:#4662b7; padding:4px 7px; border-radius:5px; }
.ll-price { display:flex; align-items:baseline; gap:10px; font-size:50px; font-weight:650; letter-spacing:-2px; line-height:1.2; margin-top:22px; }
.ll-price>span { font-size:12px; color:#6e7c93; font-weight:400; letter-spacing:0; }
.ll-free-card>p { font-size:12px; color:#6d7b92; margin-top:9px; line-height:1.8; }
.ll-free-card ul { list-style:none; padding:22px 0; margin:0; display:grid; gap:12px; }
.ll-free-card li { display:flex; align-items:center; gap:9px; font-size:12px; color:#44536b; }
.ll-free-card li svg { color:var(--ll-blue); flex-shrink:0; }
.ll-free-card .ll-button { width:100%; min-height:48px; font-size:12px; padding-inline:12px; gap:9px; }
.ll-free-card small { display:block; margin-top:13px; font-size:10px; color:#6f7f95; line-height:1.8; text-align:center; }
.ll-faq { display:grid; grid-template-columns:.8fr 1.2fr; gap:90px; padding-block:4px 85px; scroll-margin-top:30px; }
.ll-faq>div>p { color:var(--ll-muted); font-size:13px; margin-top:20px; }
.ll-faq>div>p a { display:inline-flex; align-items:center; gap:4px; color:var(--ll-blue); }
.ll-questions details { border-bottom:1px solid var(--ll-line); }
.ll-questions details:first-child { border-top:1px solid var(--ll-line); }
.ll-questions summary { display:flex; align-items:center; justify-content:space-between; gap:18px; min-height:72px; padding:20px 0; list-style:none; cursor:pointer; font-size:14px; font-weight:550; }
.ll-questions summary::-webkit-details-marker { display:none; }
.ll-questions summary svg { color:#8795ab; flex-shrink:0; transition:transform 180ms; }
.ll-questions details[open] summary svg { transform:rotate(180deg); color:var(--ll-blue); }
.ll-questions details p { font-size:13px; line-height:1.9; color:var(--ll-muted); padding:0 28px 23px 0; }
.ll-closing { text-align:center; padding:53px 25px 65px; border:1px solid #e1e8fb; border-radius:20px; background:#f4f7ff; margin-bottom:70px; }
.ll-closing-icon { display:inline-flex; align-items:center; justify-content:center; width:58px; height:58px; border:1px solid #dce5ff; border-radius:50%; background:#fff; color:var(--ll-blue); margin-bottom:24px; }
.ll-closing p { font-size:14px; color:#6d7d97; margin:18px 0 26px; }
.ll-closing-secondary { display:flex; align-items:center; justify-content:center; gap:7px; width:fit-content; margin:16px auto 0; color:#637697; font-size:12px; min-height:30px; }
.ll-footer { border-top:1px solid var(--ll-line); padding:37px 0 21px; }
.ll-footer-top { display:flex; justify-content:space-between; align-items:center; gap:24px; padding-bottom:30px; }
.ll-footer-top>div>p { font-size:12px; color:#7b899c; margin-top:10px; }
.ll-footer nav { display:flex; align-items:center; flex-wrap:wrap; gap:26px; font-size:12px; color:#65758d; }
.ll-footer nav a { display:inline-flex; align-items:center; gap:4px; min-height:44px; }
.ll-footer-bottom { display:flex; justify-content:space-between; gap:15px; padding-top:20px; border-top:1px solid #eef1f6; color:#7c8aa1; font-size:10px; }
@media (max-width:1050px) {
  .ll-nav-links { gap:18px; font-size:13px; }
  .ll-nav-actions { gap:18px; }
  .ll-product { grid-template-columns:145px minmax(0,1fr); }
  .ll-sidebar { padding-inline:10px; }
  .ll-workspace { padding-inline:20px; }
  .ll-queue-layout { grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); gap:12px; }
  .ll-post-actions { padding-inline:10px; gap:6px; }
  .ll-post-actions>span { padding-inline:7px; font-size:9px; }
  .ll-next-heading>span { display:none; }
  .ll-features { gap:55px; }
  .ll-beta-section { padding:38px; gap:40px; }
  .ll-faq { gap:55px; }
  .ll-steps { gap:24px; }
}
@media (max-width:800px) {
  .ll-nav-links { display:none; }
  .ll-hero { padding-top:49px; }
  .ll-hero h1 { font-size:58px; }
  .ll-sidebar { display:none; }
  .ll-product { grid-template-columns:minmax(0,1fr); }
  .ll-audience>div { column-gap:27px; font-size:15px; }
  .ll-steps { gap:22px; }
  .ll-steps h3 { font-size:16px; }
  .ll-steps article>p { font-size:13px; }
  .ll-step-visual { gap:5px; }
  .ll-connection,.ll-visual-action { font-size:9px; padding-inline:7px; }
  .ll-step-visual>.ll-avatar { width:31px; height:31px; margin-right:-14px; font-size:8px; }
  .ll-link-visual { font-size:9px; padding:9px 7px; gap:5px; }
  .ll-link-check { margin-left:0; }
  .ll-features { gap:35px; }
  .ll-beta-section { grid-template-columns:minmax(0,1fr); padding:36px; gap:32px; }
  .ll-beta-copy>p { max-width:480px; }
  .ll-beta-footnote { margin-top:24px; padding-top:20px; }
  .ll-free-card { max-width:none; }
  .ll-free-card ul { grid-template-columns:1fr 1fr; gap:15px; }
  .ll-faq { grid-template-columns:minmax(0,1fr); gap:30px; }
}
@media (max-width:600px) {
  .ll-container { width:calc(100% - 36px); }
  .ll-nav { min-height:73px; gap:10px; }
  .ll-nav .brand { font-size:22px; gap:7px; letter-spacing:-1px; }
  .ll-nav .brand-icon { width:30px; height:30px; }
  .ll-nav-actions { gap:14px; }
  .ll-nav .ll-button-small { min-height:40px; font-size:12px; padding:9px 12px; }
  .ll-nav .ll-button-small svg { display:none; }
  .ll-login { font-size:12px; min-height:44px; display:flex; align-items:center; }
  .ll-hero { padding-top:40px; }
  .ll-beta-pill { font-size:10px; gap:7px; padding:7px 10px; }
  .ll-hero h1 { font-size:clamp(38px,9.3vw,54px); letter-spacing:-.055em; margin-top:23px; }
  .ll-hero-copy { font-size:15px; line-height:1.8; max-width:440px; }
  .ll-hero-actions { gap:10px; margin-top:25px; }
  .ll-hero-actions .ll-button { min-height:49px; padding:13px 16px; font-size:12px; gap:8px; }
  .ll-hero-actions .ll-button svg { width:15px; height:15px; }
  .ll-hero-note { font-size:10px; gap:6px; }
  .ll-showcase { padding:10px 10px 0; margin-top:32px; border-radius:14px; }
  .ll-showcase-top { padding:2px 3px 10px; font-size:9px; }
  .ll-showcase-label { display:none; }
  .ll-workspace { padding:15px 16px 13px; }
  .ll-workspace-top { padding-bottom:21px; font-size:9px; }
  .ll-preview-add { font-size:8px; padding:6px 8px; }
  .ll-page .ll-workspace-heading h2 { font-size:21px; letter-spacing:-.7px; }
  .ll-workspace-heading p { font-size:10px; }
  .ll-today { display:none; }
  .ll-metrics { margin:20px 0; }
  .ll-metrics>div { padding-left:12px; }
  .ll-metrics>div>span { font-size:9px; }
  .ll-metrics strong { font-size:28px; }
  .ll-queue-layout { grid-template-columns:minmax(0,1fr); }
  .ll-next-posts { display:none; }
  .ll-card-heading { font-size:8px; padding:11px 13px; }
  .ll-post-content { padding:17px 14px; }
  .ll-post-content>p { font-size:14px; margin:19px 0; }
  .ll-post-actions { padding:12px; gap:8px; }
  .ll-post-actions>span { padding:10px 6px; font-size:10px; }
  .ll-workspace-bottom { font-size:8px; align-items:flex-start; margin-top:13px; gap:5px; }
  .ll-workspace-bottom svg { flex-shrink:0; margin-top:1px; }
  .ll-showcase figcaption { padding:12px 2px; justify-content:center; }
  .ll-showcase figcaption>span { display:none; }
  .ll-showcase figcaption a { font-size:10px; }
  .ll-audience { padding-block:29px 32px; }
  .ll-audience p { font-size:11px; }
  .ll-audience>div { font-size:13px; column-gap:22px; row-gap:9px; }
  .ll-section { padding-block:60px; }
  .ll-eyebrow { font-size:9px; margin-bottom:14px; }
  .ll-page h2 { font-size:32px; }
  .ll-section-heading>p { font-size:13px; margin-top:15px; }
  .ll-steps { grid-template-columns:minmax(0,1fr); gap:31px; margin-top:33px; }
  .ll-steps article { border-bottom:1px solid var(--ll-line); padding-bottom:29px; }
  .ll-steps article:last-child { border:0; padding-bottom:0; }
  .ll-step-visual { min-height:90px; margin-block:16px 21px; gap:9px; }
  .ll-steps h3 { font-size:19px; }
  .ll-steps article>p { font-size:14px; }
  .ll-step-visual>.ll-avatar { width:39px; height:39px; font-size:10px; }
  .ll-connection,.ll-visual-action { font-size:11px; padding:7px 11px; }
  .ll-link-visual { font-size:12px; padding:10px 13px; gap:11px; }
  .ll-features { grid-template-columns:minmax(0,1fr); gap:35px; padding-block:52px; }
  .ll-feature-intro>p { font-size:14px; margin-top:18px; max-width:none; }
  .ll-feature-list { gap:24px; }
  .ll-feature-list h3 { font-size:15px; }
  .ll-feature-list p { font-size:13px; }
  .ll-feature-list article { gap:15px; }
  .ll-beta-section { padding:29px 20px 20px; border-radius:16px; gap:25px; }
  .ll-beta-section h2 { font-size:31px; }
  .ll-beta-copy>p { font-size:13px; line-height:1.9; }
  .ll-beta-footnote { font-size:10px; }
  .ll-free-card { padding:24px 20px; border-radius:11px; }
  .ll-free-card ul { grid-template-columns:minmax(0,1fr); gap:14px; }
  .ll-free-card li { font-size:12px; }
  .ll-free-card .ll-button { font-size:12px; gap:7px; }
  .ll-faq { padding-block:0 58px; gap:27px; }
  .ll-questions summary { font-size:13px; min-height:70px; gap:16px; padding-block:19px; }
  .ll-questions details p { font-size:13px; padding-right:10px; }
  .ll-closing { padding:38px 18px 42px; margin-bottom:48px; border-radius:16px; }
  .ll-closing h2 { font-size:30px; }
  .ll-closing p { font-size:13px; max-width:235px; margin:16px auto 24px; }
  .ll-footer { padding-top:29px; }
  .ll-footer-top { align-items:flex-start; flex-direction:column; gap:20px; padding-bottom:22px; }
  .ll-footer nav { gap:23px; font-size:11px; }
  .ll-footer-bottom { font-size:9px; padding-top:18px; }
}
@media (max-width:370px) {
  .ll-container { width:calc(100% - 30px); }
  .ll-nav .brand { font-size:20px; gap:6px; }
  .ll-nav .brand-icon { width:27px; height:27px; }
  .ll-nav-actions { gap:10px; }
  .ll-nav .ll-button-small { padding-inline:10px; font-size:11px; }
  .ll-login { font-size:11px; }
  .ll-hero-actions { flex-direction:column; }
  .ll-hero-actions .ll-button { width:100%; font-size:13px; }
  .ll-workspace { padding-inline:12px; }
  .ll-metrics>div { padding-left:8px; }
  .ll-metrics>div>span { font-size:8px; }
  .ll-metrics small { font-size:8px; }
  .ll-post-actions>span { font-size:9px; gap:4px; }
  .ll-post-time { display:none; }
  .ll-beta-section { padding:25px 15px 15px; }
  .ll-free-card { padding:22px 16px; }
  .ll-free-card .ll-button { font-size:11px; padding-inline:8px; }
  .ll-footer nav { gap:18px; }
}
@media (prefers-reduced-motion:reduce) {
  .ll-page * { scroll-behavior:auto!important; transition:none!important; }
  .ll-button:hover { transform:none; }
}
`;
