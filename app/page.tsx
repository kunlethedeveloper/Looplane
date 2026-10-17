import Link from "next/link";
import {
  ArrowUpRight,
  ArrowRight,
  Check,
  Users,
  Link2,
  ListChecks,
  Clock3,
  ShieldCheck,
  Waypoints,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
export default function Landing() {
  return (
    <div className="marketing">
      <header className="marketing-nav">
        <Brand />
        <nav aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#free-beta">Free beta</a>
          <a href="#faq">FAQs</a>
        </nav>
        <div className="nav-actions">
          <Link href="/login" className="login-link">
            Log in
          </Link>
          <Button asChild>
            <Link href="/signup">
              Get started <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="eyebrow">
            <span className="tiny-line" /> A LITTLE STRUCTURE. MORE CONNECTION.
          </div>
          <h1>
            Your people.
            <br />
            Your posts.
            <br />
            <span>All in the loop.</span>
          </h1>
          <p>
            You found your circle on X. Keep up with them in one calm, organized
            queue — one post at a time.
          </p>
          <div className="hero-actions">
            <Button asChild size="lg">
              <Link href="/signup">
                Join the free beta <ArrowUpRight />
              </Link>
            </Button>
            <Button variant="outline" size="lg" asChild>
              <Link href="/app?demo=1">
                Explore the demo <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="hero-note">
            <Check size={15} /> Free during beta <span>·</span> No card needed
          </div>
          <div className="product-preview">
            <div className="preview-sidebar">
              <Brand />
              <span className="micro-label">YOUR WORKSPACE</span>
              <div className="preview-nav active">
                <ListChecks size={17} />
                My queue <b>6</b>
              </div>
              <div className="preview-nav">
                <Users size={17} />
                Mutuals
              </div>
              <div className="preview-nav">
                <Link2 size={17} />
                My posts
              </div>
              <div className="preview-nav">
                <Clock3 size={17} />
                History
              </div>
              <div className="preview-foot">
                A little less scrolling.
                <br />A lot more connection.
              </div>
            </div>
            <div className="preview-main">
              <div className="preview-top">
                <span>Your daily catch-up</span>
                <span className="preview-avatar">KO</span>
              </div>
              <h2>A good day to reconnect.</h2>
              <p className="muted">
                Your circle has been sharing. Pick up where you left off.
              </p>
              <div className="preview-metrics">
                <div>
                  <span>In your queue</span>
                  <strong>
                    6 <small>posts</small>
                  </strong>
                </div>
                <div>
                  <span>Completed</span>
                  <strong>
                    2 <small>today</small>
                  </strong>
                </div>
                <div>
                  <span>Your circle</span>
                  <strong>
                    6 <small>mutuals</small>
                  </strong>
                </div>
              </div>
              <div className="preview-card">
                <div className="person-line">
                  <span className="avatar tone-0">AO</span>
                  <div>
                    <b>Amaka Okafor</b>
                    <span>@amaka_design</span>
                  </div>
                  <span className="status warning">
                    <Clock3 size={12} />
                    1h 30m left
                  </span>
                </div>
                <p>
                  Design is a conversation. The best interfaces make people feel
                  understood, before they even click a button.
                </p>
                <div className="preview-card-actions">
                  <span>
                    Open on X <ArrowUpRight size={15} />
                  </span>
                  <span>
                    <Check size={15} /> Mark done
                  </span>
                </div>
              </div>
              <div className="preview-bottom">
                <ShieldCheck size={14} /> Your progress stays private. Interact
                on your terms.
              </div>
            </div>
          </div>
        </section>
        <section id="how-it-works" className="marketing-section">
          <div className="section-intro">
            <div className="eyebrow">A SIMPLER WAY TO KEEP UP</div>
            <h2>
              Less lost in the feed.
              <br />
              More connected to your circle.
            </h2>
            <p>
              Good posts disappear in a busy timeline. Give the people you care
              about a place in your day.
            </p>
          </div>
          <div className="steps">
            {[
              {
                icon: Users,
                title: "Find your people",
                text: "Connect with creators you know. They accept your request, and your circle starts taking shape.",
              },
              {
                icon: Link2,
                title: "Drop in your latest post",
                text: "Paste your X link. Share with your connected mutuals, without a daily post cap.",
              },
              {
                icon: ListChecks,
                title: "Catch up, at your pace",
                text: "Open posts on X, interact if you want to, and mark your private queue done.",
              },
            ].map((s, i) => (
              <article key={s.title}>
                <div className="step-top">
                  <s.icon size={26} />
                  <span>0{i + 1}</span>
                </div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="feature-band">
          <div>
            <Clock3 />
            <h3>A fresh queue, every day</h3>
            <p>
              Posts leave the queue after 24 hours. Closest to expiry comes
              first.
            </p>
          </div>
          <div>
            <ShieldCheck />
            <h3>Your progress is personal</h3>
            <p>
              No public scores. No engagement obligations. Just your own rhythm.
            </p>
          </div>
          <div>
            <Waypoints />
            <h3>A circle that feels like yours</h3>
            <p>
              Grow your circle without a mutual limit. Every connection is by
              consent.
            </p>
          </div>
        </section>
        <section id="free-beta" className="marketing-section pricing-section">
          <div className="section-intro">
            <div className="eyebrow">BUILT WITH YOUR COMMUNITY.</div>
            <h2>
              Get into the loop.
              <br />
              For free.
            </h2>
            <p>
              We’re opening Looplane for creators to use, test and help shape.
              Build your daily habit at your own pace.
            </p>
          </div>
          <div className="pricing-card">
            <div className="pricing-heading">
              <span>Looplane</span>
              <span className="status">Free beta</span>
            </div>
            <div className="price">
              Free<span> during beta</span>
            </div>
            <p>Your creator circle, organized. No trial countdown.</p>
            <ul>
              {[
                "Unlimited mutuals",
                "Unlimited daily posts",
                "Your personal 24-hour queue",
                "Private completion tracking and history",
                "A workspace that works on every screen",
              ].map((t) => (
                <li key={t}>
                  <Check size={17} />
                  {t}
                </li>
              ))}
            </ul>
            <Button asChild size="lg">
              <Link href="/signup">
                Create your free account <ArrowUpRight />
              </Link>
            </Button>
            <small>
              No subscription or payment required. Fair-use rate limits apply.
              Any future paid option will be announced before you choose it.
            </small>
          </div>
        </section>
        <section id="faq" className="marketing-section faq-section">
          <h2>
            A few things
            <br />
            you might be wondering.
          </h2>
          <div>
            {[
              [
                "Does Looplane interact with X for me?",
                "No. You open a post on X and decide what to do. Looplane never likes, replies, reposts, or follows on your behalf.",
              ],
              [
                "Can other people see my progress?",
                "Your completion history is private. A checkmark records your own progress; it does not verify an action on X.",
              ],
              [
                "Is Looplane free?",
                "Yes. Looplane is free during beta, with no trial countdown, subscription or payment required. Create an account and verify your email to get started.",
              ],
              [
                "When does a post expire?",
                "Twenty-four hours after it is added to Looplane. Your completed items remain in your personal history.",
              ],
              [
                "Will I be charged later?",
                "Joining the free beta does not authorize any payment. We’ll announce any future paid options in advance, and charging would require your explicit agreement.",
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span>+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="closing-cta">
          <span className="eyebrow">YOUR CIRCLE IS WORTH KEEPING UP WITH.</span>
          <h2>Get back in the loop.</h2>
          <Button asChild size="lg">
            <Link href="/signup">
              Join the free beta <ArrowUpRight />
            </Link>
          </Button>
        </section>
      </main>
      <footer className="marketing-footer">
        <Brand />
        <p>Keep up. Stay connected.</p>
        <div>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/help">Help</Link>
        </div>
        <small>Independent of X Corp.</small>
      </footer>
    </div>
  );
}
