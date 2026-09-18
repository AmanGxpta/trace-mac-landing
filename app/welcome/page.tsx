import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import Reveal from "../components/Reveal";
import { site } from "@/lib/site";

/**
 * Where the onboarding tour lands you.
 *
 * The tour files one real link into the new project's library and the last
 * coach mark asks you to open it — so the first thing anyone opens from a
 * Trace library is this page. That makes it the one moment we have someone's
 * attention right after they've understood the loop, which is why it is a
 * short "what's worth knowing next" rather than a marketing page: they have
 * already downloaded the thing.
 *
 * Deliberately out of `sitemap.ts`, like `/download-beta-access` and
 * `/full-access-request`: nobody searches for it, and it only means anything
 * arriving from inside the app.
 */
export const metadata: Metadata = {
  title: "You're set up",
  description: `You finished the ${site.name} tour. Here's what the rest of it does.`,
  alternates: { canonical: "/welcome" },
  openGraph: {
    title: `You're set up — ${site.name}`,
    description: `You finished the ${site.name} tour. Here's what the rest of it does.`,
    url: "/welcome",
  },
};

/** The four things the tour actually taught, in the order it taught them. */
const loop = [
  { cmd: "/task", did: "filed something you meant to do" },
  { cmd: "P0 · P1 · P2", did: "said how urgent it was" },
  { cmd: "✓", did: "closed it when it was done" },
  { cmd: "/log", did: "wrote down what actually happened" },
];

/** What to reach for next — each one a thing the tour pointed at but didn't explain. */
const next = [
  {
    title: "The library you just opened",
    body: "Every project keeps its own documents and links. Drop a PRD or a diagram straight in, add a link with +, or let an agent file one there for you — the icon picks up a dot when something new lands.",
  },
  {
    title: "The heatmap",
    body: "One square per day, per project, built from work you actually finished. Filing a task counts for nothing; closing it counts. Click any lit square and Trace replays that day.",
  },
  {
    title: "Everything else is a slash command",
    body: "Type / in the bar and Trace lists them. /done captures work that was never on the board, /recap tells you where a project stands, and holding the space bar lets you say any of it out loud instead.",
  },
];

export default function WelcomePage() {
  return (
    <>
      <div className="glow" />

      <main className="min-h-dvh max-w-[1140px] mx-auto px-7 pt-[92px] pb-[110px]">
        <Reveal className="max-w-[62ch]">
          <span className="font-mono text-[12.5px] tracking-[.16em] uppercase text-ink-faint inline-flex items-center gap-[9px] whitespace-nowrap before:content-[''] before:w-[6px] before:h-[6px] before:rounded-full before:bg-accent before:shadow-[0_0_10px_var(--accent)]">
            You&rsquo;re set up
          </span>

          <h1 className="font-sans font-bold text-[clamp(34px,5.4vw,56px)] tracking-[-0.025em] leading-[1.05] mt-[18px] [text-wrap:balance]">
            That&rsquo;s the whole loop.
          </h1>

          <p className="text-ink-dim text-[17px] leading-[1.65] mt-6 [text-wrap:pretty]">
            You opened this from a library inside your own project, which means
            the tour worked. Four things happened on the way here, and they are
            all of Trace — everything else is a shortcut for doing them faster.
          </p>
        </Reveal>

        {/* The loop, as the tour taught it. Mono on the left so it reads as
            the thing you type, prose on the right as what it meant. */}
        <Reveal className="mt-11 max-w-[62ch]">
          <ol className="flex flex-col">
            {loop.map((step, i) => (
              <li
                key={step.cmd}
                className="grid grid-cols-[28px_minmax(0,148px)_1fr] items-baseline gap-x-4 border-t border-line py-[15px] first:border-t-0"
              >
                <span className="font-mono text-[12.5px] text-ink-faint tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="font-mono text-[13.5px] text-ink whitespace-nowrap">
                  {step.cmd}
                </span>
                <span className="text-ink-dim text-[15px] leading-[1.6]">
                  {step.did}
                </span>
              </li>
            ))}
          </ol>
        </Reveal>

        <Reveal className="mt-[54px]">
          <h2 className="font-sans font-semibold text-[19px] tracking-[-0.015em]">
            Worth knowing next
          </h2>

          <div className="grid gap-4 mt-[18px] md:grid-cols-3">
            {next.map((item) => (
              <div
                key={item.title}
                className="rounded-[13px] border border-line bg-panel/60 p-[22px] flex flex-col gap-[9px]"
              >
                <h3 className="font-sans font-semibold text-[15.5px] tracking-[-0.01em]">
                  {item.title}
                </h3>
                <p className="text-ink-dim text-[14.5px] leading-[1.62] [text-wrap:pretty]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal className="mt-[54px] max-w-[62ch]">
          <div className="border-t border-line pt-[26px] flex flex-col gap-[13px] text-ink-dim text-[15px] leading-[1.68]">
            <p>
              Nothing you just did left this Mac. Trace keeps everything in one
              local SQLite file — there is no account to make and nothing to
              sync.
            </p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
              <Link
                href="/changelog"
                className="font-mono text-[13.5px] text-ink underline decoration-line2 underline-offset-[3px] hover:decoration-accent transition-colors"
              >
                What&rsquo;s new
              </Link>
              <Link
                href="/support"
                className="font-mono text-[13.5px] text-ink underline decoration-line2 underline-offset-[3px] hover:decoration-accent transition-colors"
              >
                Something not behaving?
              </Link>
              <Link
                href="/"
                className="font-mono text-[13.5px] text-ink-dim hover:text-ink transition-colors inline-flex items-center gap-[9px]"
              >
                <Image
                  src="/trace-icon.png"
                  alt=""
                  width={18}
                  height={18}
                  className="rounded-[5px]"
                />
                trace
              </Link>
            </p>
          </div>
        </Reveal>
      </main>
    </>
  );
}
